// Each task has an independent, non-SQL reference implementation.
// Column order and multiplicity count. Output aliases and row order do not.
function totals({cargo}) {
  const sums = new Map();
  for (const [,port,n] of cargo) sums.set(port,(sums.get(port)??0)+n);
  return [...sums];
}

export const challenges = [
  {
    id:'heavy', title:'Heavy cargo', skill:'Filter',
    description:'The dock needs a crane for shipments of 10 crates or more. Return the ID, port and crate count of every shipment needing a crane.',
    columns:['id','port','crates'],
    hint:'Add a WHERE clause. Include shipments with exactly 10 crates.',
    starter:'SELECT id, port, crates\nFROM cargo',
    expected:({cargo})=>cargo.filter(row=>row[2]>=10),
  },
  {
    id:'totals', title:'Port totals', skill:'Aggregate',
    description:'Give the dispatcher one row per port with the total number of crates there. Omit ports with no shipments.',
    columns:['port','total'],
    hint:'Use SUM(crates) and GROUP BY port. COUNT counts shipments, not crates.',
    starter:'SELECT port, crates AS total\nFROM cargo',
    expected:totals,
  },
  {
    id:'busy', title:'Busy docks', skill:'Filter groups',
    description:'Flag ports with at least 20 crates in total. Return one row per qualifying port, with its total crate count.',
    columns:['port','total'],
    hint:'HAVING filters groups after SUM has been computed. Include the boundary value.',
    starter:'SELECT port, SUM(crates) AS total\nFROM cargo\nGROUP BY port',
    expected:s=>totals(s).filter(([,n])=>n>=20),
  },
  {
    id:'fees', title:'Freight fees', skill:'Join', rates:true,
    description:'Each port sets a fee per crate. Show the ID and full fee for every shipment. Existing bills must update when a port changes its rate.',
    columns:['id','bill'],
    hint:'Join cargo and rates on port. Multiply each shipment’s crates by its port’s fee.',
    starter:'SELECT id, crates AS bill\nFROM cargo',
    expected:({cargo,rates})=>{
      const fees=new Map(rates);
      return cargo.map(([id,p,n])=>[id,n*fees.get(p)]);
    },
  },
  {
    id:'idle', title:'Quiet harbors', skill:'Outer join', rates:true,
    description:'Show every port listed in rates, including empty ports. Count shipments per port. An empty port must have a count of zero.',
    columns:['port','shipments'],
    hint:'Start from rates. LEFT JOIN cargo and count a column such as cargo.id that is null when no shipment matches.',
    starter:'SELECT port, COUNT(*) AS shipments\nFROM cargo\nGROUP BY port',
    expected:({cargo,rates})=>rates.map(([p])=>[p,cargo.filter(row=>row[1]===p).length]),
  },
];

// One change per step. Both routes end where they began, so the live
// stream can continue indefinitely without reinstalling the view.
export function route(task,variant=0) {
  const [a,b,c]=variant?['Kobe','Dakar','Riga']:['Oslo','Lima','Suva'];
  const [x,y,z]=variant?[7,13,10]:[12,5,9];
  const id=variant?11:1;
  const fee=variant?5:2;
  const initial={cargo:[[id,a,x],[id+1,a,y],[id+2,b,z]],rates:[[a,fee],[b,3],[c,4]]};
  const events=[
    ['cargo',id+1,[a,20-x]],
    ['cargo',id+2,[b,10]],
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
  return {initial,events};
}

// Only internal fixture values enter SQL here.
const literal=v=>typeof v==='number'?String(v):"'"+v.replaceAll("'","''")+"'";
const tuple=row=>'('+row.map(literal).join(', ')+')';
export const fields={cargo:['id','port','crates'],rates:['port','fee']};
export function initialize(db,task,state) {
  db.execute('CREATE TABLE cargo (id BIGINT PRIMARY KEY, port TEXT NOT NULL, crates BIGINT NOT NULL)');
  db.execute('INSERT INTO cargo VALUES '+state.cargo.map(tuple).join(', '));
  if(task.rates) {
    db.execute('CREATE TABLE rates (port TEXT PRIMARY KEY, fee BIGINT NOT NULL)');
    db.execute('INSERT INTO rates VALUES '+state.rates.map(tuple).join(', '));
  }
}
function advance(db,state,[table,key,values]) {
  const rows=state[table];
  const [pk,...cols]=fields[table];
  const where=' WHERE '+pk+' = '+literal(key);
  const i=rows.findIndex(r=>r[0]===key);
  let action;
  if (!values) {
    action='Delete';
    db.execute('DELETE FROM '+table+where);
    rows.splice(i,1);
  } else if(i===-1) {
    action='Insert';
    db.execute('INSERT INTO '+table+' VALUES '+tuple([key,...values]));
    rows.push([key,...values]);
    rows.sort(([a],[b])=>a-b);
  } else {
    action='Update';
    db.execute('UPDATE '+table+' SET '+cols.map((col,j)=>col+' = '+literal(values[j])).join(', ')+where);
    rows[i]=[key,...values];
  }
  return {action,table,key,values};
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

export function install(db,task,sql,variant) {
  const {initial:state,events}=route(task,variant);
  initialize(db,task,state);
  db.execute('CREATE MATERIALIZED VIEW answer AS '+sql);
  const sub=db.subscribe('answer');
  const bag=new Map();
  let tick=0;
  function frame(change) {
    const batch=sub.next();
    if(!batch) throw Error('Missing view update.');
    for(const {values,diff} of batch.rows) {
      const key=keyOf(values);
      const n=(bag.get(key)?.diff??0)+diff;
      if(n<0) throw Error('Unexpected negative row count.');
      if(n) bag.set(key,{values,diff:n});
      else bag.delete(key);
    }
    const pairs=compare(task.expected(state),[...bag.values()],sub.columns);
    const different=pairs.filter(p=>!p.matches).length;
    return {state,change,tick,variant,epoch:batch.epoch,different,
      pairs:pairs.slice(0,50),total:pairs.length,columns:sub.columns.map(c=>c.name)};
  }
  return {
    initial:frame(null),
    length:events.length,
    next(){return frame(advance(db,state,events[tick++ % events.length]));},
    close(){sub.close();db.close();},
  };
}

export async function check(open,task,sql) {
  let checked=0;
  for (let variant=0;variant<2;variant++) {
    const stream=install(await open(),task,sql,variant);
    let frame=stream.initial;
    for(let i=0;i<=stream.length;i++) {
      if(i) frame=stream.next();
      checked++;
      if(frame.different) return {stream,frame,checked,solved:false};
    }
    if(variant===1) return {stream,frame,checked,solved:true};
    stream.close();
  }
}
