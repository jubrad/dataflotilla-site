// Finite, independent streams. Readers only expose the contiguous prefix of
// each lane. No remote string, key, score or SQL reaches the database.
export const turns = 12, lanes = ['a','b','c'], steps = [1,3,5];
const encoder = new TextEncoder();
export const frame = (room,lane,seq,step) => encoder.encode(
  ['race1',room,lane,String(seq).padStart(2,'0'),step].join('|')
);
export class Corrupt extends Error {}
export function decode(bytes,room,lane,seq) {
  for (const step of steps) {
    const valid = frame(room,lane,seq,step);
    if(bytes.length===valid.length && bytes.every((byte,i)=>valid[i]===byte)) return step;
  }
  throw new Corrupt();
}

export function practice() {
  const rows = [[],[],[]];
  return {
    seat:0,
    async read(i,cursor){return rows[i].slice(cursor)},
    async write(cursor,step){
      if(rows[0].length!==cursor || cursor>=turns)throw Error();
      rows[0].push(step);
      for(const lane of rows.slice(1))lane.push(steps[Math.floor(Math.random()*steps.length)]);
    }
  };
}

// Invites are bearer capabilities. Do not store them, include them in a URL,
// or forward their contents to another origin or an error reporting service.
export async function join(file) {
  if(file.size>512*1024)throw Error();
  const {room,seat,expires,bucket,read,write} = JSON.parse(await file.text());
  if(!/^[a-f0-9]{16}$/.test(room) || !/^skiff-regatta-[a-f0-9]{16}$/.test(bucket)
    || !lanes.includes(seat) || !Number.isSafeInteger(expires) || expires<=Date.now())throw Error();
  const origin='https://'+bucket+'.s3.us-east-1.amazonaws.com';
  const prefix=lane=>room+'/'+lane+'/';
  const key=(lane,n)=>prefix(lane)+String(n).padStart(2,'0');
  function check(link,path){
    const url=new URL(link);
    if(url.origin!==origin || url.pathname!=='/'+path || !url.searchParams.has('X-Amz-Signature'))throw Error();
    return url;
  }
  for(const lane of lanes){
    const url=check(read[lane].list,'');
    if(url.searchParams.get('prefix')!==prefix(lane))throw Error();
    for(let n=0;n<turns;n++)check(read[lane].get[n],key(lane,n));
  }
  for(let n=0;n<turns;n++)for(const step of steps)check(write[n][step],key(seat,n));

  async function request(link,options={}){
    if(expires<=Date.now())throw Error();
    return fetch(link,{mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000),...options});
  }
  return {
    seat:lanes.indexOf(seat),expires,room,
    async read(i,cursor){
      const lane=lanes[i], links=read[lane];
      const list=await request(links.list);
      if(!list.ok)throw Error();
      const doc=new DOMParser().parseFromString(await list.text(),'application/xml');
      if(doc.querySelector('parsererror') || doc.documentElement.localName!=='ListBucketResult')throw Error();
      const keys=new Set(Array.from(doc.getElementsByTagName('Key'),node=>node.textContent));
      const rows=[];
      for(let n=cursor;n<turns && keys.has(key(lane,n));n++){
        const response=await request(links.get[n]);
        if(!response.ok)throw Error();
        const size=frame(room,lane,n,1).length;
        if(Number(response.headers.get('Content-Length'))!==size)throw new Corrupt();
        rows.push(decode(new Uint8Array(await response.arrayBuffer()),room,lane,n));
      }
      return rows;
    },
    async write(cursor,step){
      const body=frame(room,seat,cursor,step);
      const hash=await crypto.subtle.digest('SHA-256',body);
      const response=await request(write[cursor][step],{method:'PUT',body,headers:{
        'If-None-Match':'*','x-amz-checksum-sha256':btoa(String.fromCharCode(...new Uint8Array(hash)))
      }});
      // A second tab or a lost reply may leave the slot occupied. Always
      // read back the committed move. Never apply the intended move locally.
      if(!response.ok && response.status!==412)throw Error();
    }
  };
}
