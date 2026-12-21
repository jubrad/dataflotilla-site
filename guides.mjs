import {classHighlighter,highlightTree} from '@lezer/highlight';
import {modes} from './src/editor.js';
import {languages} from './src/challenge-languages.js';
import {challenges,inputSchemas} from './src/challenges.js';
import {lessons,inputs} from './lessons.mjs';

const basics={
  sql:{
    lead:'Write the query once. Skiff keeps its result current as shipments, rates and routes change.',
    start:'The editor supplies CREATE MATERIALIZED VIEW answer AS. Start with SELECT or WITH. The tables in Schema are ready to query.',
    tips:[
      ['Choose rows','Test individual rows with WHERE. Combine conditions with AND or OR. Use = for equality, <> for inequality and IS NULL for missing values.'],
      ['Shape the result','List fields in the requested order. SELECT * keeps every column. SELECT DISTINCT removes repeated rows after projection.'],
      ['Name a step','Use WITH name AS (…) SELECT … FROM name to give a query a name. A later SELECT can filter a calculated column by its alias.'],
    ],
  },
  ddir:{
    lead:'DDIR is the intermediate representation for Differential Dataflow. You can write it directly by connecting operators that transform collections of key and value pairs.',
    start:'Use the names from Schema directly. The editor supplies the input bindings. Enter one collection expression or finish a program with output "answer" = …;',
    tips:[
      ['Read a row','Cargo arrives as ((id, port, crates), ()). The entire row is the key, and () is the empty value. Text is a UTF-8 byte list, List(int). An underscore ignores a field.'],
      ['Read a pipeline','The pipe sends a collection to the next operator. The arrow separates a pattern from an expression. Operators follow their arguments, so (n,2) mul doubles n. Compare with gt, ge, lt, le, eq or ne.'],
      ['Check the output','The checker reads the key fields first, then value fields, using the challenge’s return types. (id,n) and ((id,n),()) both give two columns. Use distinct only when you want one copy.'],
    ],
  },
  rust:{
    lead:'Build a query with DD Toolkit’s Rust methods. Each call describes work that the browser engine will maintain as the data changes.',
    start:'Start with a source such as cargo. Name a query or expression with let and finish with a query expression. The editor parses a subset of Rust. Imports, loops and arbitrary helper functions are unavailable.',
    tips:[
      ['Refer to fields','Use col("id") to refer to a column. Combine numeric expressions with +, -, * or /. Pass .select() an array of ("name", expression) pairs.'],
      ['Compare values','Call .gt(), .ge(), .lt(), .le(), .equals() or .ne() on an expression. Chain two .filter() calls to require both conditions.'],
      ['Use a function','You can wrap the query in fn report(cargo: Query) -> Query { … }. Parameter names must match the sources. End the body with your query.'],
    ],
  },
  python:{
    lead:'Describe a query using DD Toolkit’s Python syntax. Each method adds a step that runs again as needed when the inputs change.',
    start:'Start with a source such as cargo. You can name intermediate expressions with =. The editor accepts a subset of Python and lets you continue on a line starting with a dot. Imports, loops and arbitrary Python calls are unavailable.',
    tips:[
      ['Refer to fields','Use col("id") inside an expression. In .select(), pass existing names as strings and computed fields as name=expression. Numeric expressions support +, -, * and /.'],
      ['Combine tests','Use ==, !=, <, <=, > or >= for comparisons. Put parentheses around each test when combining them with & or |, as in (col("id") > 1) & (col("crates") > 0).'],
      ['Use a function','You can start with def report(cargo: Query) -> Query: and indent the body. Parameter names must match the sources. Finish with return followed by your query.'],
    ],
  },
};

const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const number=i=>String(i+1).padStart(2,'0');
function highlight(lang,text) {
  let offset=0,html='';
  highlightTree((modes[lang].language??modes[lang]).parser.parse(text),classHighlighter,(start,end,classes)=>{
    html+=escape(text.slice(offset,start))+'<span class="'+classes+'">'+escape(text.slice(start,end))+'</span>';
    offset=end;
  });
  return html+escape(text.slice(offset));
}

function table(label,cols,rows,other=[]) {
  const cells=(tag,row)=>row.map(c=>`<${tag}>${escape(c)}</${tag}>`).join('');
  return `<table><caption>${label}</caption><thead><tr>${cells('th',cols)}</tr></thead>
    <tbody>${rows.map(row=>{
      const changed=other.length&&!other.some(r=>r.every((v,i)=>row[i]===v));
      return `<tr${changed?' class="changed"':''}>${cells('td',row)}</tr>`;
    }).join('')}</tbody></table>`;
}
function example(task,index,lang) {
  const lesson=lessons[task.id],schemas=inputSchemas(task);
  const [tableName,key,values]=lesson.change;
  const fields=schemas[tableName].map(c=>c.name);
  const prior=inputs[tableName].find(r=>r[0]===key);
  const change=values?`Change ${tableName}.${fields.at(-1)} from ${prior.at(-1)} to ${values.at(-1)} for ${fields[0]} ${key}`:
    `Delete the row with ${fields[0]} ${key} from ${tableName}`;
  const tables=Object.entries(schemas).map(([name,fields])=>
    table(name,fields.map(c=>c.name),inputs[name])).join('');
  const why=lesson.explain[lang]??lesson.explain.builder;
  return `<section id="${task.id}">
    <div class="lesson-nav"><span class="eyebrow">Example ${number(index)}</span>
    <a href="./?lang=${lang}#${task.id}">Practice · ${task.title} →</a></div>
    <h2>${lesson.title}</h2>
    <p class="question">${lesson.question}</p>
    <div class="snippet"><button hidden type="button" aria-label="Copy ${lesson.title.toLowerCase()} example">Copy</button>
    <pre tabindex="0"><code>${highlight(lang,lesson[lang])}</code></pre></div>
    <p>${escape(why)}</p>
    <figure><figcaption>${escape(change)}</figcaption>
    <div class="sample"><div class="sources">${tables}</div>
    <div class="results">${table('Before',lesson.columns,lesson.before,lesson.after)}${table('After',lesson.columns,lesson.after,lesson.before)}</div></div>
    <p>${lesson.note}</p></figure>
  </section>`;
}

function reference(lang) {
  const rust=lang==='rust';
  const syntax={
    sql:{
      heavy:'SELECT expression AS name FROM source WHERE condition',
      totals:'COUNT(field) · SUM(field) · MIN(field) · MAX(field)',
      busy:'GROUP BY key HAVING SUM(field) <= value',
      fees:'JOIN other ON a.key = b.key',
      idle:'LEFT JOIN other ON a.key = b.key',
      rolling:'SUM(field) OVER (PARTITION BY key ORDER BY id ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)',
      ranking:'DENSE_RANK() OVER (PARTITION BY key ORDER BY field DESC)',
      transfer:'SELECT DISTINCT a.src, a.dst … WHERE b.id IS NULL',
      reach:'WITH RECURSIVE pairs(src, dst) AS (seed UNION step) SELECT * FROM pairs',
    },
    ddir:{
      heavy:'| filter((key,value) -> test) | map((key,value) -> (new_key,new_value))',
      totals:'| reduce((key,vs) -> (vs map ((_,d) -> d) fold_add,1) enlist)',
      busy:'| filter((key,total) -> (total,limit) le)',
      fees:'| join(other) | map((key,(left,right)) -> (left,right))',
      idle:'(zeros + counts) | reduce((key,vs) -> …)',
      rolling:'| join(jobs) | filter((_,((i,_),(j,_))) -> (j,i) le)',
      ranking:'| map((p,(_,n)) -> (p,n)) | distinct',
      transfer:'((a + b) | distinct) - b   (for sets a and b)',
      reach:'walk: { set pairs = (seed + more) | distinct; }',
    },
    builder:{
      heavy:rust?'.filter(col("id").ge(2)).select([("id", col("id"))])':'.filter(col("id") >= 2).select("id")',
      totals:rust?'.group_by(col("key")).select([("n", col("id").count())])':'.group_by("key").select(n=col("id").count())',
      busy:rust?'.filter(col("total").le(10))':'.filter(col("total") <= 10)',
      fees:'.join(other, "left_key", "right_key")',
      idle:'.left_join(other, "left_key", "right_key")',
      rolling:'.rolling_sum("value", "partition", "order", 2, "alias")',
      ranking:'.dense_rank("partition", "order", "desc", "alias")',
      transfer:'.distinct() · .difference(other)',
      reach:rust?'.iterate(|pairs| expression)':'.iterate(lambda pairs: expression)',
    },
  };
  const rows=syntax[lang]??syntax.builder;
  return challenges.map(({id})=>`<a href="#${id}"><span>${lessons[id].title}</span><code>${escape(rows[id])}</code></a>`).join('');
}

function page(lang) {
  const name=languages[lang],intro=basics[lang];
  const menu=`<a href="#start">Getting started</a><a href="#syntax">Quick reference</a>`+challenges.map(({id},i)=>
    `<a href="#${id}"><span>${number(i)}</span>${lessons[id].title}</a>`).join('')+'<a href="#debug">Debug a mismatch</a>';
  const tabs=Object.entries(languages).map(([id,title])=>
    `<a href="./guide-${id}.html"${id===lang?' aria-current="page"':''}>${title}</a>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex, nofollow, noarchive, nosnippet">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Practice streaming queries in ${name} with nine worked examples, from filters to recursive routes.">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; base-uri 'none'; object-src 'none'">
<title>${name} challenge guide · Dataflotilla</title>
<link rel="icon" href="./mark.svg">
<link rel="stylesheet" href="./style.css">
<link rel="stylesheet" href="./guide.css">
<script defer src="./field-guide.js"></script>
</head>
<body>
<!-- header -->
<div class="bar"><div class="guide-wrap">
  <a class="guide-title" href="#start">Challenge guides</a>
  <details class="compact dropdown"><summary>Topics</summary><nav aria-label="Guide topics" class="options">${menu}</nav></details>
  <nav class="tabs" aria-label="Example language">${tabs}</nav>
</div></div>
<main class="guide-wrap">
<nav class="topics" aria-label="Guide topics">${menu}</nav>
<article>
<section id="start">
  <p class="eyebrow">Streaming challenges &nbsp; / &nbsp; Language guide</p>
  <h1>${name} guide</h1>
  <p class="question">${intro.lead}</p><p>${escape(intro.start)}</p>
  <dl>${intro.tips.map(([title,text])=>`<dt>${title}</dt><dd>${escape(text)}</dd>`).join('')}</dl>
  <p>Each example asks a different question from the challenge. The input tables show the starting data. In the results, amber marks rows that leave and green marks rows that arrive. Switch languages above to see the same problem solved another way.</p>
</section>
<section id="syntax">
  <p class="eyebrow">${name} patterns</p><h2>Quick reference</h2>
  <p>Choose a pattern to see the complete query and its results.</p>
  <div class="patterns">${reference(lang)}</div>
</section>
${challenges.map((task,i)=>example(task,i,lang)).join('')}
<section id="debug">
  <p class="eyebrow">Run &amp; check</p><h2>Debug a mismatch</h2>
  <p>One correct snapshot can be a coincidence. The checker runs your query against two streams and compares 512 snapshots. Start at the first difference, then step through the next write.</p>
  <dl>
    <dt>A column looks right but fails</dt><dd>Check the field order and types in Schema. A number and its text representation are different. Output names and row order can vary.</dd>
    <dt>The same row appears twice</dt><dd>Look for multiple matches on the other side of a join. Remove duplicates only if the question asks for a set. For routes, two services can connect the same ports.</dd>
    <dt>A correction breaks the answer</dt><dd>Trace the old row leaving and the new one arriving. If a shipment changes ports, both groups can change. Check empty groups, ties and exact thresholds.</dd>
  </dl>
  <a href="./?lang=${lang}#heavy">Start the ${name} challenges →</a>
</section>
</article></main>
<!-- footer -->
</body></html>`;
}
export const guides=Object.fromEntries(Object.keys(languages).map(lang=>['guide-'+lang+'.html',page(lang)]));
