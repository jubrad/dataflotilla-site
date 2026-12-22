import {Peer} from 'peerjs';

// Each transport carries the same private two-player protocol.
export function localLink(id,host,receive){
  const pipe=new BroadcastChannel('tide-'+id);
  pipe.onmessage=e=>{if(e.data.host!==host)receive(e.data.data)};
  return {send:data=>pipe.postMessage({host,data}),close:()=>pipe.close()};
}
export function rtcLink(receive,connected,closed){
  const pc=new RTCPeerConnection({iceServers:[]});
  let channel;
  function bind(ch){
    if(channel){ch.close();return}
    channel=ch;
    ch.onmessage=({data})=>{
      if(typeof data!=='string'||data.length>24000)return;
      try{receive(JSON.parse(data))}catch{closed()}
    };
    ch.onopen=connected;ch.onclose=closed;
  }
  pc.ondatachannel=e=>bind(e.channel);
  pc.onconnectionstatechange=()=>{
    if(['failed','closed'].includes(pc.connectionState))closed();
  };
  async function accept(code,type){
    if(code.length>32000)throw Error();
    const sdp=atob(code.trim());
    if(!sdp.startsWith('v=0')||!sdp.includes('m=application ')||/m=(audio|video) /.test(sdp))throw Error();
    await pc.setRemoteDescription({type,sdp});
  }
  return {
    async code(offer){
      if(offer)await accept(offer,'offer');
      else bind(pc.createDataChannel('tide'));
      await pc.setLocalDescription(offer?await pc.createAnswer():await pc.createOffer());
      if(pc.iceGatheringState!=='complete'){
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,5500);
          pc.onicegatheringstatechange=()=>{
            if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve()}
          };
        });
      }
      if(!pc.localDescription.sdp.includes('a=candidate:'))throw Error();
      return btoa(pc.localDescription.sdp);
    },
    accept:code=>accept(code,'answer'),
    send(data){
      if(channel?.readyState==='open'&&(data.type!=='frame'||data.frame.end||channel.bufferedAmount<48000))
        channel.send(JSON.stringify(data));
    },
    close(){pc.close()}
  };
}

// An open Play a friend dialog advertises only to this browser's other
// tabs. A fresh channel per accepted request keeps the game off the lobby.
export function discover(role,show,accept){
  if(!window.BroadcastChannel)return ()=>{};
  const pipe=new BroadcastChannel('tide-lobby-v1'),id=crypto.randomUUID();
  const tabs=new Map();
  const announce=()=>pipe.postMessage({type:'open',id,role});
  function update(){
    const first=tabs.entries().next().value;
    if(!first)return show(null);
    const [to,{role}]=first;
    show(role,key=>pipe.postMessage({type:'join',to,id,key}));
  }
  pipe.onmessage=({data:m})=>{
    if(m?.type==='join'&&m.to===id&&tabs.has(m.id)&&typeof m.key==='string'){
      accept(m.key);
    }else if(m?.type==='open'&&['boat','fish'].includes(m.role)){
      const fresh=!tabs.has(m.id);
      tabs.set(m.id,{role:m.role,at:Date.now()});
      if(fresh){announce();update()}
    }else if(m?.type==='leave'&&tabs.delete(m.id))update();
  };
  announce();
  const timer=setInterval(()=>{
    announce();
    for(const [key,tab] of tabs)if(Date.now()-tab.at>4500){tabs.delete(key);update()}
  },1500);
  return ()=>{
    clearInterval(timer);pipe.postMessage({type:'leave',id});pipe.close();show(null);
  };
}

// The room name is a temporary rendezvous address. Disconnect signaling
// as soon as the data channel opens. Never put game frames on the broker.
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function roomCode(){
  return Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>alphabet[x%32]).join('');
}
export function parseRoom(input){
  const key=input.toUpperCase().replace(/[\s-]/g,'');
  return key.length===8&&[...key].every(c=>alphabet.includes(c))?key:'';
}
export function roomLink(code,joining,{ready,receive,connected,failed}){
  const host='tide-v1-'+code;
  const node=new Peer(joining?'visitor-'+crypto.randomUUID():host,{
    secure:true,config:{iceServers:[{urls:'stun:stun.l.google.com:19302'}]}
  });
  let channel,playing=false,closed=false,timer;
  function timeout(ms,reason){
    clearTimeout(timer);
    timer=setTimeout(()=>fail(reason),ms);
  }
  function close(){
    if(closed)return;
    closed=true;clearTimeout(timer);node.destroy();
  }
  function fail(reason){
    if(closed)return;
    close();failed(reason);
  }
  const unreachable='Could not connect directly. Try the same Wi-Fi or use manual pairing.';
  function bind(c){
    if(closed||channel||c.serialization!=='raw'){c.close();return}
    channel=c;
    timeout(18000,unreachable);
    c.on('open',()=>{
      if(closed)return;
      clearTimeout(timer);playing=true;node.disconnect();connected();
    });
    c.on('data',data=>{
      if(!playing||closed||typeof data!=='string'||data.length>24000)return;
      try{receive(JSON.parse(data))}catch{fail('Invalid game message.')}
    });
    c.on('close',()=>fail('Your friend left the match.'));
    c.on('error',()=>fail(unreachable));
  }
  timeout(12000,'Could not reach the room service. Try manual pairing.');
  node.on('open',()=>{
    if(closed)return;
    if(joining)bind(node.connect(host,{serialization:'raw',reliable:true}));
    else{
      timeout(300000,'Room expired. Create a new room to play.');
      ready();
    }
  });
  node.on('connection',c=>joining?c.close():bind(c));
  node.on('call',call=>call.close());
  node.on('error',e=>{
    if(!playing)fail(e.type==='peer-unavailable'?'Room not found. Check the code or ask for a new room.':
      'Room service unavailable. Try again or use manual pairing.');
  });
  node.on('disconnected',()=>{if(!playing)fail('Room disconnected. Please try again.')});
  return {
    send(data){
      if(!closed&&channel?.open&&(data.type!=='frame'||data.frame.end||channel.dataChannel.bufferedAmount<48000))
        channel.send(JSON.stringify(data));
    },close
  };
}
