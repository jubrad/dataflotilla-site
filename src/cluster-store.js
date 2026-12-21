// One small, bounded journal per visit. IndexedDB serializes competing
// read-modify-write transactions, even when the callers are separate workers.
export const views = {Sales:'SUM(units * price)', Units:'SUM(units)'};
export const names = Object.keys(views);
export function connectStore(key) {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(key,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('journal');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      db.onversionchange=()=>db.close();
      resolve(db);
    };
  });
}

export function transaction(db,edit) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('journal',edit?'readwrite':'readonly');
    const store=tx.objectStore('journal');
    const get=store.get('state');
    let result,error;
    get.onsuccess=()=>{
      try {
        const state=get.result??{
          leader:null,term:0,orders:[],
          jobs:Object.fromEntries(names.map(name=>[name,{owner:null,revision:0,offset:0,total:null}]))
        };
        result=edit?edit(state):state;
        if(edit && result!==false)store.put(state,'state');
      } catch(e){error=e;tx.abort()}
    };
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(error??tx.error??Error('Storage transaction failed'));
  });
}

// Each guard and its write share a transaction. A scheduler term protects
// placement. Changing the term alone never invalidates a publisher.
export function campaign(db,id,expected) {
  return transaction(db,state=>{
    if(state.term!==expected)return false;
    state.leader=id;
    return ++state.term;
  });
}
export function place(db,id,term,eligible,waiting,balance) {
  return transaction(db,state=>{
    if(state.term!==term||state.leader!==id)return false;
    const jobs=Object.values(state.jobs);
    const active=owner=>eligible.includes(owner)||waiting.includes(owner);
    for(const job of jobs) {
      if(active(job.owner))continue;
      const load=node=>jobs.filter(j=>j.owner===node).length;
      // Prefer to leave the scheduler free, then spread views over nodes.
      const candidates=eligible.toSorted((a,b)=>load(a)-load(b)||Number(a===id)-Number(b===id));
      if(candidates.length){
        job.owner=candidates[0];
        job.revision++;
      }
    }
    // Scale out only on join. An election by itself should never cause a
    // healthy publisher to rebuild a view. Leave paused claims in grace.
    if(balance){
      const load=node=>jobs.filter(j=>j.owner===node).length;
      for(const job of jobs){
        if(!eligible.includes(job.owner))continue;
        const free=eligible.find(node=>node!==id&&!load(node));
        if(free&&(load(job.owner)>1||job.owner===id)){
          job.owner=free;
          job.revision++;
        }
      }
    }
    return true;
  });
}
export function publish(db,id,name,revision,offset,results) {
  return transaction(db,state=>{
    const job=state.jobs[name];
    if(job.owner!==id||job.revision!==revision||job.offset!==offset)return false;
    if(!results.length||offset+results.length>state.orders.length)throw Error('Invalid progress');
    job.offset+=results.length;
    job.total=results.at(-1);
    return true;
  });
}
