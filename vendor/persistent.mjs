// Experimental browser host. Only use with a fresh, private connection and
// deterministic SQL. A committed write and all its view batches share one
// IndexedDB transaction. A failed commit invalidates the speculative reactor.
function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function commit(store, revision, record, batches) {
  return new Promise((resolve, reject) => {
    const tx = store.transaction(['journal', 'changes'], 'readwrite', {durability:'strict'});
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error?.name === 'ConstraintError'
      ? Error('Concurrent writer. Reopen the database.') : tx.error ?? Error('Commit aborted'));
    try {
      // Two tabs replaying the same prefix compete for the same next key.
      tx.objectStore('journal').add(record, revision);
      for (const [run, batch] of batches) tx.objectStore('changes').add(batch, [run, batch.epoch]);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export async function openPersistent(name, open) {
  if (!name || typeof name !== 'string') throw TypeError('Expected a database name');
  const req = indexedDB.open('skiff-v1-' + name, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('journal');
    req.result.createObjectStore('changes');
  };
  const store = await request(req);
  const sinks = new Map();
  let db, revision = 0, epoch = 0, closed = false;
  function close() {
    closed = true;
    store.close();
    db?.close();
  }
  store.onversionchange = close;

  function install({name, view, run}) {
    if (sinks.has(name)) throw Error('Sink already exists');
    const sub = db.subscribe(view);
    const initial = sub.next();
    sinks.set(name, {run, sub, columns:sub.columns});
    return [run, initial];
  }
  function retire(name) {
    const sink = sinks.get(name);
    if (!sink?.sub) throw Error('Unknown active sink');
    sink.sub.close();
    sink.sub = null;
  }
  function drain() {
    const batches = [];
    for (const {sub, run} of sinks.values()) {
      const batch = sub?.next();
      if (batch) batches.push([run,batch]);
    }
    return batches;
  }

  try {
    db = await open();
    const entries = await request(store.transaction('journal').objectStore('journal').getAll());
    for (const record of entries) {
      if (record.create) install(record.create);
      else if (record.drop) retire(record.drop);
      else {
        epoch = db.statement(record.sql).epoch;
        if (epoch !== record.epoch) throw Error('Replay epoch changed');
        drain(); // Discard replay, the durable feed already has these batches.
      }
      revision++;
    }
  } catch (error) {
    close();
    throw error;
  }

  let busy = false;
  function check() {
    if (closed) throw Error('Database closed. Reopen to recover.');
    if (busy) throw Error('Await the previous statement first');
  }
  async function statement(sql) {
    check();
    if (typeof sql !== 'string') throw TypeError('Expected SQL');
    const create = /^\s*create\s+sink\s+([a-z]\w*)\s+from\s+([a-z]\w*)\s+into\s+persist\s*;?\s*$/i.exec(sql);
    const drop = /^\s*drop\s+sink\s+([a-z]\w*)\s*;?\s*$/i.exec(sql);
    let record, reply, batches;
    if (create) {
      const name = create[1].toLowerCase();
      record = {create:{name, view:create[2].toLowerCase(), run:crypto.randomUUID()}};
      batches = [install(record.create)];
      reply = {epoch, result:{kind:'sink', name}};
    } else if (drop) {
      const name = drop[1].toLowerCase();
      retire(name);
      record = {drop:name};
      batches = [];
      reply = {epoch, result:{kind:'retired', name}};
    } else {
      reply = db.statement(sql);
      if (reply.result.kind === 'query') return reply;
      epoch = reply.epoch;
      record = {sql, epoch};
    }
    busy = true;
    try {
      await commit(store, ++revision, record, batches ?? drain());
      return reply;
    } catch (error) {
      close();
      throw error;
    } finally {
      busy = false;
    }
  }

  // A nonblocking reader. The caller persists its cursor with its own state.
  // No cursor starts at the original snapshot, even for a retired sink.
  function subscribe(name, cursor) {
    check();
    const sink = sinks.get(name);
    if (!sink) throw Error('Unknown sink');
    const {run, columns} = sink;
    if (cursor && (cursor.run !== run || !Number.isSafeInteger(cursor.after) || cursor.after < 0))
      throw Error('Invalid sink cursor');
    let after = cursor?.after, reading = false;
    return {
      columns: structuredClone(columns),
      async next() {
        if (closed || reading) throw Error('Reader closed or busy');
        reading = true;
        try {
          const feed = store.transaction('changes').objectStore('changes');
          const range = IDBKeyRange.bound([run, after ?? 0], [run, Infinity], after !== undefined);
          const batch = await request(feed.get(range));
          if (!batch) return null;
          after = batch.epoch;
          return {...batch, cursor:{run, after}};
        } finally {
          reading = false;
        }
      },
    };
  }
  return {statement, subscribe, close, get revision() { return revision; }};
}
