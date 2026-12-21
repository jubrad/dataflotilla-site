// Each task has an independent, non-SQL reference implementation.
// Column order and multiplicity count. Output aliases and row order do not.
function totals({cargo}) {
  const sums = new Map();
  for (const [,port,n] of cargo) sums.set(port,(sums.get(port)??0)+n);
  return [...sums];
}

export const challenges = [
  {
    id:'heavy', difficulty:'easy', title:'Heavy cargo', skill:'Filter',
    description:'The dock needs a crane for shipments of 10 crates or more. Return the ID, port and crate count of every shipment needing a crane.',
    columns:['id','port','crates'],
    hint:'Add a WHERE clause. Include shipments with exactly 10 crates.',
    expected:({cargo})=>cargo.filter(row=>row[2]>=10),
  },
  {
    id:'totals', difficulty:'easy', title:'Port totals', skill:'Aggregate',
    description:'Return one row per port with a positive net crate total. Include negative corrections in the sum. Omit ports at zero or below.',
    columns:['port','total'],
    hint:'Group by port first. Use HAVING to filter the sum after all corrections are included.',
    expected:s=>totals(s).filter(([,n])=>n>0),
  },
  {
    id:'busy', difficulty:'medium', title:'Busy docks', skill:'Filter groups',
    description:'Flag ports with at least 20 crates in total. Return one row per qualifying port, with its total crate count.',
    columns:['port','total'],
    hint:'HAVING filters groups after SUM has been computed. Include the boundary value.',
    expected:s=>totals(s).filter(([,n])=>n>=20),
  },
  {
    id:'fees', difficulty:'medium', title:'Freight fees', skill:'Join', rates:true,
    description:'Each port sets a fee per crate. Show the ID and full fee for every shipment. Existing bills must update when a port changes its rate.',
    columns:['id','bill'],
    hint:'Join cargo and rates on port. Multiply each shipment’s crates by its port’s fee.',
    expected:({cargo,rates})=>{
      const fees=new Map(rates);
      return cargo.map(([id,p,n])=>[id,n*fees.get(p)]);
    },
  },
  {
    id:'idle', difficulty:'medium', title:'Quiet harbors', skill:'Outer join', rates:true,
    description:'Show every port listed in rates, including empty ports. Count shipments per port. An empty port must have a count of zero.',
    columns:['port','shipments'],
    hint:'Start from rates. LEFT JOIN cargo and count a column such as cargo.id that is null when no shipment matches.',
    expected:({cargo,rates})=>rates.map(([p])=>[p,cargo.filter(row=>row[1]===p).length]),
  },
  {
    id:'rolling', difficulty:'hard', title:'Rolling manifest', skill:'Window frame',
    description:'Within each port, order shipments by ID. For every ID, sum its crates and the two preceding shipments there. Use fewer rows at the start of a port.',
    columns:['id','rolling_total'],
    hint:'Partition by port, order by id and use a ROWS frame. Gaps in the IDs do not count as shipments.',
    expected:({cargo})=>cargo.map(([id,port])=>[id,cargo
      .filter(([other,p])=>p===port && other<=id)
      .sort(([a],[b])=>b-a).slice(0,3).reduce((sum,[,,n])=>sum+n,0)]),
  },
  {
    id:'ranking', difficulty:'hard', title:'Priority unloading', skill:'Window rank',
    description:'At each port, unload shipments with either of the two largest distinct crate counts. Return every qualifying ID and its rank, starting at 1. Keep all ties.',
    columns:['id','place'],
    hint:'Rank inside a subquery using DENSE_RANK. Partition by port and let equal crate counts share a rank before filtering.',
    expected:({cargo})=>cargo.map(([id,port,n])=>[id,1+new Set(cargo
      .filter(([,p,m])=>p===port && m>n).map(([,,m])=>m)).size])
      .filter(([,rank])=>rank<=2),
  },
  {
    id:'transfer', difficulty:'hard', title:'One transfer', skill:'Self join',
    graph:true, columns:['src','dst'],
    description:'Find ordered pairs of different ports connected by exactly two directed legs but no direct service. Return each pair once, even if several transfers work.',
    hint:'Join two copies of routes at the transfer port. Exclude pairs with a direct route using a third copy and a left join.',
    expected:({routes})=>connections(routes,false),
  },
  {
    id:'reach', difficulty:'expert', title:'Across the fleet', skill:'Recursion',
    graph:true, columns:['src','dst'],
    description:'Return every ordered pair of different ports connected by any number of directed legs. Count each pair once. Routes can disappear, overlap or form cycles.',
    hint:'Use WITH RECURSIVE to grow a set of pairs from direct routes. UNION removes duplicates so a cycle stops producing new pairs. Exclude self-pairs in the final SELECT.',
    expected:({routes})=>connections(routes,true),
  },
];

// Compute reference distances independently with breadth-first search. A
// two-leg connection without direct service has shortest distance exactly 2.
function connections(routes,all) {
  const outgoing=new Map();
  for(const [,src,dst] of routes) {
    if(!outgoing.has(src)) outgoing.set(src,new Set());
    outgoing.get(src).add(dst);
  }
  const pairs=[];
  for(const src of outgoing.keys()) {
    const seen=new Set([src]);
    const queue=[[src,0]];
    for(const [port,hops] of queue) {
      for(const dst of outgoing.get(port)??[]) {
        if(seen.has(dst)) continue;
        seen.add(dst);
        if(all || hops+1===2) pairs.push([src,dst]);
        queue.push([dst,hops+1]);
      }
    }
  }
  return pairs;
}

export const writesPerStream=255;
export const totalChecks=2*(writesPerStream+1);

// Seeded so a failing write can always be replayed for inspection.
function randomFor(seed) {
  return limit=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(seed*limit/4294967296);
  };
}

// One change per step. Both routes end where they began, so the live
// stream can continue indefinitely without reinstalling the view.
function network(variant) {
  const ports=variant?['Kobe','Dakar','Riga','York','Hull','Bari','Split']:
    ['Oslo','Lima','Suva','Perth','Dover','Cork','Nice'];
  const base=variant?100:0;
  const chain=ports.slice(1).map((dst,i)=>[base+i+1,ports[i],dst]);
  const edge=(id,i,j)=>['routes',base+id,[ports[i],ports[j]]];
  const drop=id=>['routes',base+id,null];
  // A six-leg chain, then a cycle, a shortcut and two parallel services.
  // Remove one copy and then the last. Disconnect the bridge and restore it.
  const events=[edge(7,3,0),edge(8,0,2),edge(9,0,1),drop(1),drop(9),
    edge(1,0,1),drop(8),drop(4),edge(4,3,4),edge(7,2,2),drop(7)];
  const rand=randomFor(0x3ac5+variant);
  const active=new Set([1,2,3,4,5,6]);
  // Reserve two writes per optional edge and one per original edge to
  // restore the starting graph. No delete ever targets a missing service.
  while(events.length<writesPerStream-14) {
    const id=1+rand(10);
    if(active.has(id) && rand(4)===0) {
      events.push(drop(id));
      active.delete(id);
    } else {
      events.push(edge(id,rand(ports.length),rand(ports.length)));
      active.add(id);
    }
  }
  for(let id=7;id<=10;id++) events.push(edge(id,6,0),drop(id));
  for(const [id,src,dst] of chain) events.push(['routes',id,[src,dst]]);
  return {initial:{ports,routes:chain},events};
}

export function route(task,variant=0) {
  if(task.graph) return network(variant);
  const [a,b,c]=variant?['Kobe','Dakar','Riga']:['Oslo','Lima','Suva'];
  const [x,y,z]=variant?[7,13,10]:[12,5,9];
  const id=variant?11:1;
  const fee=variant?5:2;
  const initial={cargo:[[id,a,x],[id+1,a,y],[id+2,b,z]],rates:[[a,fee],[b,3],[c,4]]};
  const events=[
    ['cargo',id+1,[a,20-x]],
    ['cargo',id+2,[b,10]],
    ['cargo',id+3,[c,0]],
    ['cargo',id+3,[c,23]],
    ['rates',a,[7]],
    ['cargo',id,[b,11]],
    ['cargo',id+1,null],
    ['cargo',id+3,[c,2]],
    ['rates',a,[fee]],
    ['cargo',id+2,[b,z]],
    ['cargo',id+3,null],
    ['cargo',id,[a,x]],
    ['cargo',id+1,[a,y]],
  ].filter(([table])=>task.rates || table==='cargo');
  const set=(offset,port,n)=>['cargo',id+offset,[port,n]];
  if(task.id==='rolling'||task.id==='ranking') {
    // Non-contiguous IDs, ties at both ranks and a late lower-ID correction.
    events.push(set(4,a,x),set(6,a,5),set(7,a,1),set(0,a,3),set(1,b,5),
      ['cargo',id+4,null],['cargo',id+6,null],['cargo',id+7,null]);
  }
  if(task.id==='totals') {
    // A zero-only port, cancellation, net deficit, then a positive balance.
    // Filtering individual inputs before aggregation gives the wrong answer.
    events.push(set(1,a,-x),set(1,a,-x-1),set(1,a,-1));
  }
  events.push(['cargo',id,null],['cargo',id+1,null],['cargo',id+2,null]);
  const rand=randomFor(0xd0c0+variant);
  const ports=[a,b,c];
  const occupied=new Set();
  const amounts=[0,1,9,10,11,19,20,21,50];
  if(task.id==='totals') amounts.push(-1,-10,-20,-30);
  // Reserve the tail for restoring the initial state. Every optional key
  // gets a final value before removal, so deletes always have a target.
  const tailSize=5*2+initial.cargo.length+(task.rates?initial.rates.length:0);
  while(events.length<writesPerStream-tailSize) {
    const port=ports[rand(ports.length)];
    if(task.rates && rand(5)===0) {
      events.push(['rates',port,[rand(15)+1]]);
      continue;
    }
    const offset=rand(8);
    if(occupied.has(offset) && rand(4)===0) {
      occupied.delete(offset);
      events.push(['cargo',id+offset,null]);
    } else {
      occupied.add(offset);
      events.push(set(offset,port,rand(2)?amounts[rand(amounts.length)]:rand(60)));
    }
  }
  for(let i=3;i<8;i++) events.push(set(i,ports[i%3],i),['cargo',id+i,null]);
  for(const [key,port,n] of initial.cargo) events.push(['cargo',key,[port,n]]);
  if(task.rates) for(const [port,n] of initial.rates) events.push(['rates',port,[n]]);
  return {initial,events};
}

// Only internal fixture values enter SQL here.
const literal=v=>typeof v==='number'?String(v):"'"+v.replaceAll("'","''")+"'";
const tuple=row=>'('+row.map(literal).join(', ')+')';
// Use one schema for the source definitions, displayed types and writes.
const schemas={
  routes:{id:'BIGINT PRIMARY KEY',src:'TEXT NOT NULL',dst:'TEXT NOT NULL'},
  cargo:{id:'BIGINT PRIMARY KEY',port:'TEXT NOT NULL',crates:'BIGINT NOT NULL'},
  rates:{port:'TEXT PRIMARY KEY',fee:'BIGINT NOT NULL'},
};
const fields=Object.fromEntries(Object.entries(schemas).map(([name,cols])=>[name,Object.keys(cols)]));
export function sources(task) {
  return (task.graph?['routes']:task.rates?['cargo','rates']:['cargo']).map(name=>{
    const columns=fields[name].map(field=>field+' '+schemas[name][field]);
    return {name,types:schemas[name],ddl:'CREATE TABLE '+name+' (\n  '+columns.join(',\n  ')+'\n)'};
  });
}
export function initialize(db,task,state) {
  for(const {name,ddl} of sources(task)) {
    db.execute(ddl);
    db.execute('INSERT INTO '+name+' VALUES '+state[name].map(tuple).join(', '));
  }
}
function advance(db,state,[table,key,values]) {
  const rows=state[table];
  const [pk,...cols]=fields[table];
  const where=' WHERE '+pk+' = '+literal(key);
  const i=rows.findIndex(r=>r[0]===key);
  const previous=rows[i];
  let action;
  if (!values) {
    action='Delete';
    db?.execute('DELETE FROM '+table+where);
    rows.splice(i,1);
  } else if(i===-1) {
    action='Insert';
    db?.execute('INSERT INTO '+table+' VALUES '+tuple([key,...values]));
    rows.push([key,...values]);
    rows.sort(([a],[b])=>a-b);
  } else {
    action='Update';
    db?.execute('UPDATE '+table+' SET '+cols.map((col,j)=>col+' = '+literal(values[j])).join(', ')+where);
    rows[i]=[key,...values];
  }
  return {action,table,key,values,previous};
}

// Keep a bag of subscribed rows. Large integers must never round through Number.
const keyOf=values=>JSON.stringify(values,(_,v)=>typeof v==='bigint'?{bigint:String(v)}:v);
export function compare(expected,actual,columns) {
  const remaining=new Map(actual.map(row=>[keyOf(row.values),{...row}]));
  const pairs=[];
  const types=columns.map(c=>c.ty);
  function pair(target,row) {
    const matches=!!(target && row && row.diff===1 && keyOf(target)===keyOf(row.values)
      && target.every((v,i)=>types[i]===(typeof v==='number'?'Int':'Text')));
    return {target,row,matches};
  }
  // Prefer exact rows. Then align unmatched rows by the challenge's key.
  const missing=[];
  for(const target of expected) {
    const key=keyOf(target);
    if(remaining.has(key)) {
      pairs.push(pair(target,remaining.get(key)));
      remaining.delete(key);
    } else missing.push(target);
  }
  for(const target of missing) {
    const row=[...remaining.values()].find(r=>r.values[0]===target[0]);
    pairs.push(pair(target,row));
    if(row) remaining.delete(keyOf(row.values));
  }
  for(const row of remaining.values()) pairs.push(pair(null,row));
  const first=p=>p.target?.[0]??p.row.values[0];
  pairs.sort((a,b)=>String(first(a)).localeCompare(String(first(b)),'en',{numeric:true}));
  return pairs;
}

export function inputSchemas(task) {
  return Object.fromEntries(sources(task).map(({name,types})=>[
    name,Object.entries(types).map(([name,type])=>({name,ty:type.startsWith('TEXT')?'Text':'Int'}))
  ]));
}

export function install(db,task,program,variant) {
  return installStream(db,task,program,variant,route(task,variant));
}

// Also exercise the published guide examples with their own small streams.
export function installStream(db,task,program,variant,{initial:state,events}) {
  // Preserve the original SQL materialized view and subscription path.
  // Non-SQL programs consume the same mutations through the flow reactor.
  const flow=program!==null && typeof program!=='string';
  let sub,columns;
  if(flow) {
    columns=db.installFlow(program).columns;
  } else if(program!==null) {
    initialize(db,task,state);
    db.execute('CREATE MATERIALIZED VIEW answer AS '+program);
    sub=db.subscribe('answer');
    columns=sub.columns;
  }
  const bag=new Map();
  let tick=0;
  function frame(change) {
    const expected=task.expected(state);
    let epoch=tick+(task.rates?2:1),actual;
    if(program===null) return {state,change,variant,epoch,expected};
    if(flow) {
      const changes={};
      if(change) {
        const {table,key,values,previous}=change;
        changes[table]=[];
        if(previous) changes[table].push({values:previous,diff:-1});
        if(values) changes[table].push({values:[key,...values],diff:1});
      } else {
        for(const name of Object.keys(program.schemas))
          changes[name]=state[name].map(values=>({values,diff:1}));
      }
      actual=db.advanceFlow(changes).result;
      if(actual.some(row=>row.diff<0)) throw Error('Unexpected negative row count.');
    } else {
      const batch=sub.next();
      if(!batch) throw Error('Missing view update.');
      epoch=batch.epoch;
      for(const {values,diff} of batch.rows) {
        const key=keyOf(values);
        const n=BigInt(bag.get(key)?.diff??0)+BigInt(diff);
        if(n<0n) throw Error('Unexpected negative row count.');
        if(n) bag.set(key,{values,diff:n<=Number.MAX_SAFE_INTEGER?Number(n):n});
        else bag.delete(key);
      }
      actual=[...bag.values()];
    }
    const pairs=compare(expected,actual,columns);
    const different=pairs.filter(p=>!p.matches).length;
    return {state,change,tick,variant,epoch,different,
      pairs:pairs.slice(0,50),total:pairs.length,columns:columns.map(c=>c.name)};
  }
  return {
    initial:frame(null),
    length:events.length,
    next(){return frame(advance(sub?db:null,state,events[tick++ % events.length]));},
    close(){sub?.close();db.close();},
  };
}

export async function check(open,task,program,report=()=>{}) {
  let checked=0,failed=0,first=null,lastUpdate=-Infinity;
  for (let variant=0;variant<2;variant++) {
    const stream=install(await open(),task,program,variant);
    let frame=stream.initial;
    for(let i=0;i<=stream.length;i++) {
      if(i) frame=stream.next();
      checked++;
      if(frame.different) {
        failed++;
        first ??= {variant,index:i};
      }
      // Check every commit, but throttle browser renders. Always show the
      // first failure and both boundaries of each sequence.
      const now=performance.now();
      if(now-lastUpdate>=40 || i===0 || i===stream.length || (frame.different && failed===1)) {
        report({frame,checked,failed,total:totalChecks});
        lastUpdate=now;
      }
    }
    if(variant===1 && !first) return {stream,frame,checked,failed,solved:true};
    stream.close();
  }
  // Return a real subscription at the first counterexample. Step and Play
  // must continue from that state even after checking hundreds more writes.
  const stream=install(await open(),task,program,first.variant);
  let frame=stream.initial;
  for(let i=0;i<first.index;i++) frame=stream.next();
  return {stream,frame,checked,failed,solved:false};
}
