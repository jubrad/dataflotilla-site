import {open} from './engine.js';
import {challenges,check,install} from './challenges.js';

let active;
self.onmessage=async ({data})=>{
  try {
    if(data.kind==='tick') {
      self.postMessage({frame:active.next()});
      return;
    }
    const task=challenges.find(t=>t.id===data.id);
    if(data.kind==='start') {
      const next=install(await open(),task,null,0);
      active?.close();
      active=next;
      self.postMessage({frame:active.initial});
      return;
    }
    const {stream,...evaluation}=await check(open,task,data.program,update=>self.postMessage({progress:true,...update}));
    active?.close();
    active=stream;
    self.postMessage(evaluation);
  } catch(error) {
    self.postMessage({error:error.message});
  }
};
