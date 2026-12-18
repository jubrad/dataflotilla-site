// Keep port positions fixed as services arrive, move and disappear.
const positions=[[43,88],[99,30],[200,21],[301,30],[357,88],[271,151],[129,151]];
function svg(tag,attrs) {
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
  return el;
}

// Clip a line toward its control point to the outside of the label.
function rim([x,y],[cx,cy]) {
  const scale=Math.max(Math.abs(cx-x)/32,Math.abs(cy-y)/16);
  return [x+(cx-x)/scale,y+(cy-y)/scale];
}

export function diagram({ports,routes},change) {
  const root=svg('svg',{viewBox:'0 0 400 176',role:'img','aria-label':'Directed routes. '+
    routes.map(([id,a,b])=>id+': '+a+' to '+b).join('. ')});
  const coords=new Map(ports.map((name,i)=>[name,positions[i]]));
  for(const [name,color] of [['leg','#3b7667'],['latest','#c56822']]) {
    const arrow=svg('marker',{id:name,markerWidth:8,markerHeight:8,refX:8,refY:4,orient:'auto',markerUnits:'userSpaceOnUse'});
    arrow.append(svg('path',{d:'M0 0 L8 4 L0 8 Z',fill:color}));
    root.append(arrow);
  }
  const active=new Set();
  for(const [id,src,dst] of routes) {
    const from=coords.get(src),to=coords.get(dst);
    const [x,y]=from;
    const changed=id===change?.key;
    active.add(src);
    active.add(dst);
    const parallel=routes.filter(r=>r[1]===src && r[2]===dst);
    const lane=parallel.findIndex(r=>r[0]===id);
    let d;
    if(src===dst) {
      const height=(y<90?1:-1)*(52+lane*14);
      d=`M${x-14} ${y} c-30 ${height} 58 ${height} 28 ${Math.sign(height)*16}`;
    } else {
      const dx=to[0]-x,dy=to[1]-y;
      const reverse=routes.some(r=>r[1]===dst && r[2]===src);
      const offset=(reverse?14+lane*20:(lane-(parallel.length-1)/2)*25)/Math.hypot(dx,dy);
      const mid=[x+dx/2-dy*offset,y+dy/2+dx*offset];
      d=`M${rim(from,mid)} Q${mid} ${rim(to,mid)}`;
    }
    const line=svg('path',{d,fill:'none',stroke:changed?'#c56822':'#3b7667',
      'stroke-width':changed?3:2,'marker-end':changed?'url(#latest)':'url(#leg)'});
    const title=svg('title',{});
    title.textContent='Route '+id+' · '+src+' → '+dst;
    line.append(title);
    root.append(line);
  }
  for(const [port,[x,y]] of coords) {
    const node=svg('g',{opacity:active.has(port)?1:0.45});
    const text=svg('text',{x,y:y+5,'text-anchor':'middle',fill:'#19483f'});
    text.textContent=port;
    node.append(svg('rect',{x:x-29,y:y-13,width:58,height:26,rx:9,fill:'#e5f3ea',stroke:'#a8cebd'}),text);
    root.append(node);
  }
  return root;
}
