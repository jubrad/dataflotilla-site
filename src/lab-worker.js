import {open} from './engine.js';
let db;
self.onmessage=async ({data})=>{
  try {
    let plan;
    if(data.request) {
      db?.close();
      db=await open();
      plan=db.installFlow(data.request);
    }
    const snapshot=db.advanceFlow(data.changes);
    self.postMessage({plan,snapshot});
  } catch(e) {
    db?.close();
    self.postMessage({error:e.message});
  }
};
