// Private board, public commitment and alternating cast / answer slots.
// The keeper must be online to resolve a cast. Only the final reveal tells
// the fisher anything about the unvisited tiles.
import {limit,requireMove,unpack,ocean,answer,canCast,finish,record} from './shoals-game.js';
const utf8=new TextEncoder();
const hex=data=>Array.from(data,b=>b.toString(16).padStart(2,'0')).join('');
export const salt=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
export async function commitment(room,secret){
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(room+'|'+secret))));
}
export class Offline extends Error {}
export async function readInvite(file){
  requireMove(file.size<=2*1024*1024);
  const {room,bucket,seat,expires,list,rounds}=JSON.parse(await file.text());
  requireMove(/^[0-9a-f]{16}$/.test(room)&&/^shoals-[0-9a-f]{16}$/.test(bucket)
    &&[0,1].includes(seat)&&Array.isArray(rounds)&&rounds.length>=2&&rounds.length<=6&&Number.isSafeInteger(expires)&&expires>Date.now());
  const origin='https://'+bucket+'.s3.us-east-1.amazonaws.com';

  function check(link,key){
    const u=new URL(link);
    requireMove(u.origin===origin && !u.username && !u.password && u.pathname==='/'+key && u.searchParams.has('X-Amz-Signature'));
    return u;
  }
  requireMove(check(list,'').searchParams.get('prefix')===room+'/play/');
  const request=async(url,options={})=>{
    if(Date.now()>=expires)throw new Offline();
    try{
      return await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',
        referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6500),...options});
    }catch{throw new Offline()}
  };
  async function listing(){
    const res=await request(list);
    if(!res.ok)throw new Offline();
    const doc=new DOMParser().parseFromString(await res.text(),'application/xml');
    if(doc.documentElement.localName!=='ListBucketResult')throw new Offline();
    return new Set(Array.from(doc.getElementsByTagName('Key'),n=>n.textContent));
  }
  const games=rounds.map(({get,put},index)=>{
    const keeper=index%2===seat;
    const role=keeper?'keeper':'fisher';
    const scope=room+'-'+index;
    const path=k=>room+'/'+(k==='board'?'private/':'play/')+index+'-'+k;
    const keys=['ready','reveal','again0','again1',...Array.from({length:limit},(_,i)=>['cast'+i,'reply'+i]).flat()];
    if(keeper)keys.push('board');
    for(const k of keys){
      check(get[k],path(k));
      if(k.startsWith('again')?k==='again'+seat:k.startsWith('cast')!==keeper)check(put[k],path(k));
    }
    async function read(k){
      const res=await request(get[k]);
      if(k==='board'&&res.status===404)return null;
      if(!res.ok)throw new Offline();
      requireMove(res.headers.get('Content-Length')==='128');
      const raw=await res.text();
      const head='shoal1|'+scope+'|'+k+'|';
      requireMove(raw.startsWith(head)&&raw.length===128&&/^[0-9a-f]+ *$/.test(raw.slice(head.length)));
      return raw.slice(head.length).trimEnd();
    }
    return {room:scope,role,expires,read,seat,index,last:index===rounds.length-1,
      async list(){
        const published=await listing();
        return k=>published.has(path(k));
      },
      async write(k,value){
        requireMove(Object.hasOwn(put,k));
        const body=utf8.encode(('shoal1|'+scope+'|'+k+'|'+value).padEnd(128,' '));
        const res=await request(put[k],{method:'PUT',body,headers:{'If-None-Match':'*'}});
        if(!res.ok&&res.status!==412)throw new Offline();
        // The response might be a retry or another tab may have won.
        return read(k);
      }
    };
  });
  // Reconnect to the last mutually accepted round. Never hand either player
  // the private board links for rounds in which they fish.
  let index=0;
  const published=await listing();
  while(index+1<games.length && ['reveal','again0','again1'].every(
    k=>published.has(room+'/play/'+index+'-'+k))){
    const votes=await Promise.all(['again0','again1'].map(k=>games[index].read(k)));
    requireMove(votes.every(v=>v==='1'));
    index++;
  }
  return {games,index};
}

export async function reconcile(g,insert){
  const source=g.source;
  const keeper=source.role==='keeper';
  if(!g.ready){
    if(keeper){
      if(!g.secret)g.secret=await source.read('board');
      if(!g.secret)return;
      g.places=unpack(g.secret);
      const digest=await commitment(source.room,g.secret);
      requireMove(await source.write('ready',digest)===digest);
      g.ready=digest;
    }else{
      if(!(await source.list())('ready'))return;
      const digest=await source.read('ready');
      requireMove(/^[a-f0-9]{64}$/.test(digest));
      g.ready=digest;
    }
    g.phase=keeper?'watch':'fish';
  }
  const has=await source.list();
  while(!finish(g)){
    const i=g.turns.length,cast='cast'+i,reply='reply'+i;
    if(!has(cast))return;
    const value=await source.read(cast);
    requireMove(/^\d{2}$/.test(value)&&canCast(g,Number(value)));
    g.pending=Number(value);
    let result;
    if(keeper){
      const expected=answer(ocean(g.places),g.pending);
      result=has(reply)?await source.read(reply):await source.write(reply,expected);
      requireMove(expected===result);
    }else{
      if(!has(reply))return;
      result=await source.read(reply);
    }
    insert(g,record(g,g.pending,result));
    g.pending=null;
  }
  g.phase='checking';
  if(!keeper&&!has('reveal'))return;
  const secret=keeper?await source.write('reveal',g.secret):await source.read('reveal');
  requireMove(await commitment(source.room,secret)===g.ready);
  const places=unpack(secret),board=ocean(places);
  requireMove(g.turns.every(t=>answer(board,t.n)===t.result));
  g.places=places;
  g.phase='done';
}
