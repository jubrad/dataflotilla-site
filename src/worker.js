import {open} from './engine.js';
import {menu,update} from './menu.js';

let db, subscription;
async function install(query, quantities) {
  const next = await open();
  next.execute('CREATE TABLE orders (drink TEXT PRIMARY KEY, units BIGINT NOT NULL, price BIGINT NOT NULL)');
  next.execute("INSERT INTO orders VALUES "+quantities.map((n,i)=>tuple(i,n)).join(', '));
  next.execute('CREATE MATERIALIZED VIEW sales AS '+query);
  const sub = next.subscribe('sales');
  const snapshot = sub.next();
  db?.close();
  db = next;
  subscription = sub;
  return {batch:snapshot,columns:sub.columns.map(c=>c.name)};
}

function tuple(i,n) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 999) throw Error('Invalid quantity');
  return "('"+menu[i].drink+"', "+n+", "+menu[i].price+")";
}

// The SQL workspace follows one chosen view. Every successful statement
// drains its subscription so even an empty delta advances the displayed time.
function follow(name) {
  const next = db.subscribe(name);
  subscription?.close();
  subscription = next;
  return changes();
}

function changes() {
  const batch = subscription?.next();
  if (!batch) return null;
  return {...batch,rows:batch.rows.slice(0,100),total:batch.rows.length};
}

function statement(sql) {
  const start = performance.now();
  const {epoch,result,execution} = db.statementProfiled(sql);
  const elapsed = performance.now()-start;
  if (result.kind === 'query') {
    result.total = result.rows.length;
    result.rows = result.rows.slice(0,100);
  }
  const batch = result.kind==='created' && result.view ? follow(result.name) : changes();
  return {epoch,result,batch,execution,elapsed};
}

self.onmessage = async ({data}) => {
  try {
    if (data.kind === 'open') {
      subscription?.close();
      subscription = undefined;
      db?.close();
      db = await open();
      self.postMessage({ready:true});
    } else if (data.kind === 'statement') {
      self.postMessage(statement(data.sql));
    } else if (data.kind === 'follow') {
      self.postMessage({batch:follow(data.name)});
    } else if (data.kind === 'install') {
      self.postMessage(await install(data.sql,data.quantities));
    } else if (data.kind === 'query') {
      const {columns,rows} = db.query(data.sql);
      self.postMessage({columns:columns.map(c=>c.name),rows:rows.slice(0,100),total:rows.length});
    } else if (data.kind === 'update') {
      db.execute(update(data.index,data.quantity));
      const batch = subscription.next();
      if (!batch) throw Error('Missing update. Reset and retry.');
      self.postMessage({batch});
    }
  } catch (e) { self.postMessage({error:e.message}); }
};
