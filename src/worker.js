import {WASI} from '@bjorn3/browser_wasi_shim';
import {menu,update} from './menu.js';
import {connect} from '../vendor/connection.mjs';

async function load() {
  const response = await fetch('./sql.wasm.gz?v='+__WASM__);
  if (!response.ok) throw Error('Engine download failed ('+response.status+')');
  const raw = new Uint8Array(await response.arrayBuffer());
  const bytes = raw[0] === 31 && raw[1] === 139
    ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : raw;
  return WebAssembly.compile(bytes);
}

let module;
let db, subscription;
async function open() {
  module ??= load();
  const wasi = new WASI([],[],[],{debug:false});
  const instance = await WebAssembly.instantiate(await module,{wasi_snapshot_preview1:wasi.wasiImport});
  wasi.initialize(instance);
  return connect(instance);
}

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
  const {epoch,result} = db.statement(sql);
  if (result.kind === 'query') {
    result.total = result.rows.length;
    result.rows = result.rows.slice(0,100);
  }
  const batch = result.kind==='created' && result.view ? follow(result.name) : changes();
  return {epoch,result,batch};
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
