// Resolve builder names against each intermediate relation. The Wasm binder
// validates all slots, operators and types before emitting DDIR.
const slot=i=>({ordinal:i});
function index(cols,name) {
  const i=cols.findIndex(c=>c.name===name);
  if(i<0) throw Error('Unknown column '+name+'. Available columns are '+cols.map(c=>c.name).join(', ')+'.');
  if(cols.some((c,j)=>j!==i&&c.name===name)) throw Error('Ambiguous column '+name);
  return i;
}
function bind(e,cols) {
  if(e.column) return slot(index(cols,e.column));
  if(e.binary) return {binary:[e.binary[0],...e.binary.slice(1).map(x=>bind(x,cols))]};
  if(e.aggregate) return {aggregate:{...e.aggregate,operand:bind(e.aggregate.operand,cols)}};
  return e;
}
function lower({input,steps},schemas) {
  let root={scan:input},cols=schemas[input],group=[];
  for(const [op,...args] of steps) {
    if(group.length && !['group_by','select'].includes(op)) throw Error('Call .select() after .group_by() before continuing.');
    switch(op) {
      case 'filter': root={filter:[root,bind(args[0],cols)]};break;
      case 'group_by': group.push(...args.map(e=>bind(e,cols)));break;
      case 'select': {
        const fields=args.map(([name,e])=>[name,bind(e,cols)]);
        const grouped=group.length||fields.some(([,e])=>e.aggregate);
        const aggregates=[];
        const projection=fields.map(([,e])=>{
          if(!grouped) return e;
          if(e.aggregate) return slot(group.length+aggregates.push(e)-1);
          const i=group.findIndex(k=>JSON.stringify(k)===JSON.stringify(e));
          if(i<0) throw Error('Selected fields must be grouped or aggregated.');
          return slot(i);
        });
        if(grouped) root={group:[root,group,aggregates]};
        root={project:[root,projection]};
        cols=fields.map(([name,e])=>({name,ty:cols[e.ordinal]?.ty}));
        group=[];
        break;
      }
      case 'distinct':root={distinct:root};break;
      case 'difference': {
        const right=lower(args[0],schemas);
        root={exceptAll:[{distinct:root},{distinct:right.root}]};
        break;
      }
      case 'join':case 'left_join': {
        const [other,l,r]=args;
        const right=lower(other,schemas);
        root={join:[root,right.root,op==='join'?'Inner':'Left',[[index(cols,l),index(right.cols,r)]]]};
        const used=new Set(cols.map(c=>c.name));
        cols=cols.concat(right.cols.map(c=>{
          let name=c.name;
          while(used.has(name)) name='right_'+name;
          used.add(name);
          return {...c,name};
        }));
        break;
      }
      case 'rolling_sum':case 'dense_rank': {
        const [partition,order,label,desc,operand,width]=args;
        const win={input:root,function:operand?'sum':'dense_rank',args:operand?[slot(index(cols,operand))]:[],
          partition:[slot(index(cols,partition))],order:[[slot(index(cols,order)),{index:0,desc,nullsFirst:false}]]};
        if(operand) win.frame=[1-width,0];
        root={window:win};
        cols=cols.concat({name:label,ty:'Int'});
        break;
      }
      case 'iterate': {
        const [variable,body]=args;
        if(cols.some(c=>!c.ty)) throw Error('Use direct columns as the seed of .iterate().');
        const step=lower(body,{...schemas,[variable]:cols});
        root={fixpoint:{variable,columns:cols,step:{distinct:{union:[root,step.root]}}}};
        break;
      }
      default: throw Error('Unsupported operation '+op);
    }
  }
  if(group.length) throw Error('Finish the group with .select().');
  return {root,cols};
}
export function compileBuilder(query,schemas) {
  // Keep simple queries on the native clients' single-scan pipeline.
  const pipeline={input:query.input,groupBy:[],select:[]};
  for(const [op,...args] of query.steps) {
    if(!pipeline.select.length) {
      if(op==='filter'&&!pipeline.groupBy.length) {
        pipeline.filter=pipeline.filter?{binary:['AND',pipeline.filter,args[0]]}:args[0];
        continue;
      }
      if(op==='group_by') {pipeline.groupBy.push(...args);continue;}
      if(op==='select') {pipeline.select=args;continue;}
    }
    const {root,cols}=lower(query,schemas);
    return {relational:{root,labels:cols.map(c=>c.name)}};
  }
  if(pipeline.groupBy.length&&!pipeline.select.length) throw Error('Finish the group with .select().');
  return {pipeline};
}
