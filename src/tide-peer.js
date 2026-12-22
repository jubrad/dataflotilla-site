// Two ways to carry the same messages. No match state or connection offers
// are sent to the static site. Signaling is exchanged directly by the players.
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
