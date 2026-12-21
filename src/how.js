import {open} from './engine.js';
import {openPersistent} from '../vendor/persistent.mjs';

const $ = id => document.getElementById(id);
const name = 'order-demo', key = 'skiff-reader-v1';
let db, reader, current, client;
function paint() {
  $('total').textContent = db ? '$'+current : '—';
  $('read').textContent = client ? '$'+client.total : '—';
  $('start').hidden = !!db;
  $('add').disabled = !db || current >= 500;
  $('pull').disabled = !db || current === client?.total;
}
function action(id, fn) {
  $(id).onclick = async () => {
    for (const b of document.querySelectorAll('#replay button')) b.disabled=true;
    try { await fn(); }
    catch (e) {
      db?.close();
      db = client = null;
      $('message').textContent = e.message+' Reopen or clear the example to try again.';
    } finally {
      $('start').disabled = $('clear').disabled = false;
      paint();
    }
  };
}
async function read() {
  const batch = await reader.next();
  if (!batch) throw Error('Reader is already caught up.');
  const total = batch.rows.reduce((n, row) => n + row.diff * row.values[1], client?.total ?? 0);
  client = {total, cursor:batch.cursor};
  localStorage.setItem(key, JSON.stringify(client));
  const rows = batch.rows.slice().sort((a,b)=>a.diff-b.diff)
    .map(r => (r.diff===-1?'−1':' +1')+' × $'+r.values[1]).join('   ');
  $('message').textContent = (batch.snapshot?'Snapshot':'Changes')+' · '+rows+' · Progress '+batch.epoch;
}
action('start', async () => {
  $('message').textContent = 'Opening Skiff…';
  db = await openPersistent(name, open);
  // Each statement commits separately. Resume setup after a partial first open.
  const setup = [
    'CREATE TABLE orders (id BIGINT PRIMARY KEY, units BIGINT, price BIGINT)',
    'INSERT INTO orders VALUES (1, 2, 5)',
    'CREATE MATERIALIZED VIEW totals AS SELECT id, units * price AS total FROM orders',
    'CREATE SINK receipts FROM totals INTO PERSIST',
  ];
  for (const sql of setup.slice(db.revision)) await db.statement(sql);
  current = (await db.statement('SELECT total FROM totals')).result.rows[0].values[0];
  client = JSON.parse(localStorage.getItem(key));
  try { reader = db.subscribe('receipts', client?.cursor); }
  catch { client = null; reader = db.subscribe('receipts'); }
  if (!client) await read();
  else $('message').textContent = 'Resumed at epoch '+client.cursor.after+' · '+(current-client.total)/5+' unread batches';
});
action('add', async () => {
  await db.statement('UPDATE orders SET units = units + 1 WHERE id = 1');
  current = (await db.statement('SELECT total FROM totals')).result.rows[0].values[0];
  $('message').textContent = 'Saved · '+(current-client.total)/5+' unread · Read the next batch or reload and reopen.';
});
action('pull', read);
action('clear', async () => {
  db?.close();
  db = client = null;
  localStorage.removeItem(key);
  await new Promise((resolve,reject)=>{
    const req = indexedDB.deleteDatabase('skiff-v1-'+name);
    req.onblocked = () => { $('message').textContent='Close other tabs running this example to finish clearing.'; };
    req.onsuccess = resolve;
    req.onerror = () => reject(req.error);
  });
  $('message').textContent = 'Example cleared. Your challenge progress is unchanged.';
});
