// Each cast uncovers four sites. Overlap is legal, but a site only scores once.
export const size=8, limit=11;
export const species=[
  {name:'Whale',shape:[[0,0],[1,0],[2,0],[0,1],[1,1]],ink:'#425cab',tint:'#dee6ff'},
  {name:'Shark',shape:[[1,0],[0,1],[1,1],[2,1]],ink:'#147e79',tint:'#bcf2e1'},
  {name:'School',shape:[[0,0],[1,0],[1,1]],ink:'#b95421',tint:'#ffdeb5'},
];
export const goal=species.reduce((n,s)=>n+s.shape.length,0);
export const cell=(x,y)=>y*size+x;
export const coord=n=>'ABCDEFGH'[n%8]+(1+(n>>3));
export const net=n=>[n,n+1,n+8,n+9];
export function requireMove(ok){if(!ok)throw Error('Invalid game record')}
export function shape(k,rotation){
  let points=species[k].shape;
  for(let i=0;i<rotation;i++){
    const max=Math.max(...points.map(p=>p[1]));
    points=points.map(([x,y])=>[max-y,x]);
  }
  return points;
}
export function fit(k,rotation,n){
  const points=shape(k,rotation);
  const x=Math.min(n%8,7-Math.max(...points.map(p=>p[0])));
  const y=Math.min(n>>3,7-Math.max(...points.map(p=>p[1])));
  return points.map(([a,b])=>cell(a+x,b+y));
}
export function ocean(places){
  const tiles=Array(64).fill(0);
  for(const [k,p] of places.entries()){
    if(!p)continue;
    for(const n of fit(k,p.r,p.n)){
      if(tiles[n])return null;
      tiles[n]=k+1;
    }
  }
  return tiles;
}
export function shuffle(){
  const places=[];
  for(let k=0;k<3;k++){
    do{
      places[k]={n:Math.floor(Math.random()*64),r:Math.floor(Math.random()*4)};
    }while(!ocean(places));
  }
  return places;
}
export function layout(places){
  requireMove(places.length===3 && places.every(Boolean) && ocean(places));
  return places.map(({n,r})=>String(n).padStart(2,'0')+r).join('');
}
export function unpack(secret){
  requireMove(/^([0-5]\d[0-3]|6[0-3][0-3]){3}[a-f0-9]{32}$/.test(secret));
  const places=[0,3,6].map(i=>({n:Number(secret.slice(i,i+2)),r:Number(secret[i+2])}));
  requireMove(!!ocean(places));
  return places;
}
export function answer(board,n){return net(n).map(i=>board[i]).join('')}
export function canCast(g,n){
  return Number.isInteger(n)&&n>=0&&n<56&&n%8<7&&net(n).some(i=>g.seen[i]===undefined)
    &&g.turns.length<limit&&g.score<goal;
}
export function finish(g){return g.turns.length===limit||g.score===goal}

export function record(g,n,result){
  requireMove(canCast(g,n)&&/^[0-3]{4}$/.test(result));
  const seen=g.seen.slice();
  const fresh=[];
  for(const [j,id] of net(n).entries()){
    const kind=Number(result[j]);
    requireMove(seen[id]===undefined||seen[id]===kind);
    if(seen[id]===undefined&&kind)fresh.push([id,kind]);
    seen[id]=kind;
  }
  species.forEach(({shape},i)=>requireMove(seen.filter(v=>v===i+1).length<=shape.length));
  g.seen=seen;
  g.turns.push({n,result,hits:fresh.length});
  g.score+=fresh.length;
  return fresh;
}

// One Skiff instance per tab. Each game's row ids occupy their own 64-key range.
// A fresh page reconstructs this table from the accepted cast/reply pairs.
export function standings(db){
  db.execute('CREATE TABLE finds (id BIGINT PRIMARY KEY, game_id BIGINT NOT NULL, kind BIGINT NOT NULL)');
  db.execute('CREATE MATERIALIZED VIEW catches AS SELECT game_id, kind, COUNT(*) AS found FROM finds GROUP BY game_id, kind');
  return (g,fresh)=>{
    if(!fresh.length)return;
    db.execute('INSERT INTO finds VALUES '+fresh.map(([i,k])=>'('+(g.id*64+i)+','+g.id+','+k+')').join(','));
    const counts=[0,0,0];
    for(const {values:[kind,count]} of db.query('SELECT kind, found FROM catches WHERE game_id = '+g.id).rows)
      counts[kind-1]=count;
    requireMove(counts.reduce((a,b)=>a+b,0)===g.score);
    g.counts=counts;
  };
}
