import {open} from './engine.js';
import {connectStore,transaction,campaign,place,publish,views,names} from './cluster-store.js';

let store,id,module,muted=false;
function heartbeat(){
  if(!muted)self.postMessage({heartbeat:true});
}
const work=new Map();

async function install(name,job) {
  const db=await open(module);
  db.execute('CREATE TABLE orders (id BIGINT PRIMARY KEY, units BIGINT NOT NULL, price BIGINT NOT NULL)');
  db.execute('CREATE MATERIALIZED VIEW result AS SELECT '+views[name]+' AS total FROM orders');
  return {db,revision:job.revision,offset:0,committed:job.offset};
}
function insert(task,orders,end) {
  const rows=orders.slice(task.offset,end).map(({units,price},i)=>'('+(task.offset+i+1)+','+units+','+price+')');
  task.db.execute('INSERT INTO orders VALUES '+rows.join(','));
  task.offset=end;
}
async function advance() {
  const state=await transaction(store);
  const changes=[];
  for(const name of names){
    const job=state.jobs[name];
    let task=work.get(name);
    if(task && (task.revision!==job.revision||job.owner!==id)){
      // A resumed worker still has its previous claim. Try its next real
      // result against storage before discarding the obsolete computation.
      const rejected=task.offset===task.committed && task.offset<state.orders.length;
      if(rejected){
        insert(task,state.orders,task.offset+1);
        const total=task.db.query('SELECT total FROM result').rows[0].values[0];
        if(await publish(store,id,name,task.revision,task.committed,[total]))throw Error('Old owner published');
      }
      changes.push({name,fenced:true,rejected});
      task.db.close();
      work.delete(name);
      task=null;
    }
    if(job.owner!==id)continue;
    if(!task){
      task=await install(name,job);
      work.set(name,task);
    }
    // Rebuild only through the committed position. Never republish history.
    if(task.offset<job.offset) {
      insert(task,state.orders,Math.min(task.offset+64,job.offset));
      if(task.offset===job.offset && task.db.query('SELECT total FROM result').rows[0].values[0]!==job.total)
        throw Error('Replayed total diverged from the saved result');
      changes.push({name,replay:task.offset});
      continue;
    }
    const results=[];
    while(task.offset<state.orders.length && results.length<8){
      insert(task,state.orders,task.offset+1);
      results.push(task.db.query('SELECT total FROM result').rows[0].values[0]);
    }
    if(results.length){
      const ok=await publish(store,id,name,task.revision,task.committed,results);
      if(!ok){
        work.delete(name);
        task.db.close();
        changes.push({name,fenced:true});
      }else{
        changes.push({name,from:task.committed,results});
        task.committed=task.offset;
      }
    }
  }
  return changes;
}

async function handle(msg) {
  switch(msg.op){
    case 'start':
      id=msg.id;
      module=msg.module;
      store=await connectStore(msg.key);
      heartbeat();
      setInterval(heartbeat,1000);
      return true;
    case 'mute':
      muted=msg.paused;
      if(!muted)heartbeat();
      return true;
    case 'read':{
      // A snapshot lookup can run on any node, independent of view ownership.
      const snapshot=await transaction(store);
      const {offset,total}=snapshot.jobs[msg.name];
      return {id,offset,total};
    }
    case 'elect':return campaign(store,id,msg.term);
    case 'place':return place(store,id,msg.term,msg.eligible,msg.waiting,msg.balance);
    case 'advance':return advance();
  }
}
self.onmessage=async({data})=>{
  try {self.postMessage({result:await handle(data)})}
  catch(error){self.postMessage({error:error.message})}
};
