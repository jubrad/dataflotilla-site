import {inputSchemas} from './challenges.js';
import {request} from './languages.js';

export const languages={sql:'SQL',ddir:'DDIR',rust:'Rust',python:'Python'};
export function returns(task) {
  return task.columns.map(name=>({name,ty:['port','src','dst'].includes(name)?'Text':'Int'}));
}
export function challengeRequest(task,language,text) {
  if(language==='sql') return text;
  if(language==='ddir') {
    const expression=text.replace(/--[^\n]*/g,'').trim();
    if(!/\boutput\s+"/.test(expression)) text='output "answer" = '+expression.replace(/;$/,'')+';';
  }
  const spec=request(language,text,inputSchemas(task));
  if(language==='ddir') spec.answer=returns(task);
  return spec;
}

const hints={
  heavy:['Use a comparison inside .filter(). The boundary value counts.','Use filter on the tuple key. Make the boundary inclusive.'],
  totals:['Group, select the sum, then filter on its new name. A correction can be negative.','Key by port and reduce each group. Account for multiplicities before filtering the sum.'],
  busy:['Filter after .group_by() and .select(). Compare the total, including the boundary.','Filter the result of a per-port reduction. Include the exact threshold.'],
  fees:['Join on port, then select the shipment ID and the product of crates and fee.','Map both inputs to port keys, then join and multiply the paired values.'],
  idle:['Start with rates.left_join(...). Count a field that is null for missing cargo.','Build counts for occupied ports. Subtract those ports from the full set and attach zero to the remainder.'],
  rolling:['Use .rolling_sum() with a row count. Order by the ID within each port.','Group by port. Use a reduction over rows ordered by shipment ID. Count shipments even when IDs have gaps.'],
  ranking:['Append .dense_rank() in descending order, filter on its alias, then select the requested fields.','Group by port. Rank distinct crate counts, retaining every shipment tied at either of the top two levels.'],
  transfer:['Join routes to itself. Right-hand duplicates have a right_ prefix. Use .difference() to remove direct connections.','Join the end of one leg to the start of another. Deduplicate pairs and subtract direct pairs.'],
  reach:['Start with direct pairs. Use .iterate() to join the current pairs with another leg. Exclude self-pairs from the result.','Seed a loop with direct pairs. Extend by joining with another leg. Apply distinct inside the loop to stop cycles.'],
};
export function hint(task,lang) {
  return lang==='sql'?task.hint:hints[task.id][lang==='ddir'?1:0];
}
export function reference(task,lang) {
  const tables=Object.entries(inputSchemas(task));
  const [source,fields]=tables[0];
  const columns=fields.map(c=>c.name).join(', ');
  if(lang==='ddir') return tables.map(([name,cols])=>
    name+'('+cols.map(c=>c.name).join(', ')+')\n  (('+cols.map(c=>c.ty==='Int'?'int':'List(int)').join(', ')+'), ())').join('\n')+
    '\n\nUse a source name directly. Text is a UTF-8 byte list.\n\nExample · keep rows with an ID above 1\noutput "answer" = '+source+
    '\n  | filter((('+columns+'), _) -> (id, 1) gt);\n\nA single collection expression also works.\nThe checker reads key fields, then value fields.\nUse answer or result for multiple exports.\n\nGroup with reduce((key, vals) -> expression).\nEach item in vals is a (value, weight) pair.\nFor feedback, use a scope with set and distinct.';
  const rs=lang==='rust';
  return tables.map(([name,cols])=>name+'('+cols.map(c=>c.name+' '+c.ty).join(', ')+')').join('\n')+
    '\n\nName expressions or queries, then finish with a query.\nExample · double IDs above 1\n'+(rs?
    'let doubled = col("id") * 2;\n'+source+'.filter(col("id").gt(1))\n    .select([("twice", doubled)])\n\nComparisons   .gt .ge .lt .le .equals .ne\nGroup         .group_by(col("key"))':
    'doubled = col("id") * 2\n'+source+'.filter(col("id") > 1)\n    .select(twice=doubled)\n\nThe editor continues lines that start with a dot.\nComparisons   > >= < <= == !=\nGroup         .group_by("key")')+
    '\nAggregate     .sum() .count() .min() .max()\n\nAfter grouping, select keys and aggregates.\nFilter the selected columns by their new names.\n\n.join(other, "left_key", "right_key")\n.left_join(other, "left_key", "right_key")\nDuplicate names on the right gain a right_ prefix.\n\n.rolling_sum("value", "group", "order", size, "alias")\n.dense_rank("group", "order", "desc", "alias")\nBoth append a column. Rank accepts "asc" or "desc".\n\n.distinct()   .difference(other)\n'+(rs?'.iterate(|pairs| expression)':'.iterate(lambda pairs: expression)')+
    '\nRepeat the set union of the seed and expression\nuntil stable. Use one reference to pairs and return\nthe same column types as the seed.';
}
