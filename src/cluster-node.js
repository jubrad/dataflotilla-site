import {open} from './engine.js';
import {connectStore,transaction,campaign,place,publish,views,names} from './cluster-store.js';

let store,id,db,muted=false;
function heartbeat(){
  if(!muted)self.postMessage({heartbeat:true});
}
// Every worker runs the same two views over one local orders table.
// Only the right to publish differs. Keep bounded, per-position totals so
// a warm successor can publish a gap without repeating already saved work.
let position=0;
const totals={Sales:[0],Units:[0]};
const claims=new Map();

async function install(module){
  db=await open(module);
  db.execute('CREATE TABLE orders (id BIGINT PRIMARY KEY, units BIGINT NOT NULL, price BIGINT NOT NULL)');
  for(const name of names)
    db.execute('CREATE MATERIALIZED VIEW '+name+' AS SELECT '+views[name]+' AS total FROM orders');
}
function insert(orders,end){
  const rows=orders.slice(position,end).map(({units,price},i)=>'('+(position+i+1)+','+units+','+price+')');
  db.execute('INSERT INTO orders VALUES '+rows.join(','));
  position=end;
  for(const name of names)
    totals[name][position]=db.query('SELECT total FROM '+name).rows[0].values[0];
}
// Replaying never requires an assignment and never writes to the journal.
async function replay(batch){
  const {jobs,orders}=await transaction(store);
  // Rows already included by BOTH publishers can be replayed as one batch.
  // Stop at the lower frontier so every unpublished result remains available.
  const common=Math.min(...names.map(name=>jobs[name].offset));
  // A paused owner may have an obsolete claim. Preserve its next computed
  // total so the attempted late publication still exercises the storage fence.
  const nextClaim=Math.min(...Array.from(claims.values(),claim=>claim.offset+1));
  const through=Math.min(orders.length,position+batch);
  if(position<common&&position<nextClaim)insert(orders,Math.min(through,common,nextClaim));
  const end=Math.min(through,position+8);
  while(position<end)insert(orders,position+1);

  for(const name of names){
    const {offset,total}=jobs[name];
    if(offset&&offset<=position&&totals[name][offset]!==total)
      throw Error('Replica disagrees with committed '+name+' at order '+offset);
  }
  return {position,values:names.map(name=>totals[name][position])};
}

async function currentSnapshot(){
  const snapshot=await transaction(store);
  if(muted||position!==snapshot.orders.length)throw Error('Worker is not caught up');
  return snapshot;
}
async function publishViews(){
  const {jobs}=await currentSnapshot();
  const changes=[];
  for(const name of names){
    const {owner,revision,offset}=jobs[name];
    const local=totals[name];
    const old=claims.get(name);
    if(old&&old.revision!==revision){
      // Exercise the fence with a real pending result after a pause.
      const rejected=local[old.offset+1]!==undefined;
      if(rejected&&await publish(store,id,name,old.revision,old.offset,[local[old.offset+1]]))
        throw Error('Old owner published');
      changes.push({name,fenced:true,rejected});
      claims.delete(name);
    }
    if(owner!==id)continue;
    if(!claims.has(name)){
      claims.set(name,{revision,offset});
      if(offset)changes.push({name,takeover:offset});
    }
    if(position<=offset)continue;
    const results=local.slice(offset+1,position+1);
    if(!await publish(store,id,name,revision,offset,results))
      throw Error('Current publisher lost its claim while saving '+name);
    claims.get(name).offset=position;
    changes.push({name,from:offset,results});
  }
  return changes;
}

async function handle(msg) {
  switch(msg.op){
    case 'start':
      id=msg.id;
      heartbeat();
      setInterval(heartbeat,1000);
      await install(msg.module);
      store=await connectStore(msg.key);
      return true;
    case 'mute':
      muted=msg.paused;
      if(!muted)heartbeat();
      return true;
    case 'read':{
      // A snapshot lookup can run on any node, independent of view ownership.
      const snapshot=await currentSnapshot();
      const {offset,total}=snapshot.jobs[msg.name];
      return {id,offset,total};
    }
    case 'elect':return campaign(store,id,msg.term);
    case 'place':return place(store,id,msg.term,msg.eligible,msg.waiting,msg.balance);
    case 'replay':return replay(msg.batch);
    case 'publish':return publishViews();
  }
}
self.onmessage=async({data})=>{
  try {self.postMessage({result:await handle(data)})}
  catch(error){self.postMessage({error:error.message})}
};
