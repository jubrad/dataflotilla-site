// Shared by browser workers and Node. Each instance owns one database.
export function connect(instance) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let db = instance.exports;
  function run(sql, op) {
    if (!db) throw Error('Connection is closed');
    if (typeof sql !== 'string') throw TypeError('Expected a SQL string');
    const bytes = encoder.encode(sql);
    if (bytes.length > 128 * 1024) throw RangeError('SQL statement too long');
    const input = db.request(bytes.length);
    new Uint8Array(db.memory.buffer, input, bytes.length).set(bytes);
    let ptr;
    try {
      ptr = db.run(op);
    } catch (e) {
      db = null; // A trap may have left an incomplete operation.
      throw e;
    }
    const text = decoder.decode(new Uint8Array(db.memory.buffer, ptr, db.response_len()));
    const reply = JSON.parse(text, (_, value, context) => {
      if (typeof value === 'number' && !Number.isSafeInteger(value)) {
        if (!context?.source) throw RangeError('This Node version cannot decode large integers exactly');
        return BigInt(context.source);
      }
      return value;
    });
    if (reply?.error) throw Error(reply.error);
    return reply;
  }
  return {
    installFlow: request => run(JSON.stringify(request), 6),
    advanceFlow: changes => run(JSON.stringify(changes), 7),
    execute: sql => run(sql, 1),
    query: sql => run(sql, 0),
    statement: sql => run(sql, 5),
    statementProfiled: sql => run(sql, 8),
    subscribe(name) {
      const {id,columns} = run(name,2);
      let open = true;
      return {
        columns,
        next() {
          if (!open) throw Error('Subscription is closed');
          return run(String(id),3);
        },
        close() {
          if (db && open) run(String(id),4);
          open = false;
        },
      };
    },
    close() { db = null; },
  };
}
