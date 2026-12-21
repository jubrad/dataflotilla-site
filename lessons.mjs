// The same inputs, changes and expected rows are used in all four guides.
// These are small practice problems, separate from the scored streams.
export const inputs={
  cargo:[[1,'Oslo',4],[4,'Oslo',4],[8,'Oslo',7],[9,'Lima',2]],
  rates:[['Oslo',3],['Lima',5],['Suva',1]],
  routes:[[1,'Oslo','Lima'],[2,'Lima','Suva'],[3,'Suva','Oslo'],[4,'Suva','Lima']],
};
const correction=['cargo',4,['Oslo',-3]];
const cut=['routes',2,null];
const sum='reduce((_, vs) -> (vs map ((n,d) -> (n,d) mul) fold_add, 1) enlist)';
const count='reduce((_, vs) -> (vs map ((_,d) -> d) fold_add, 1) enlist)';

export const lessons={
  heavy:{
    title:'Filter and project', question:'Which shipments have an ID above 1? Show twice their crate count.',
    columns:['id','port','doubled'],change:correction,
    before:[[4,'Oslo',8],[8,'Oslo',14],[9,'Lima',4]],
    after:[[4,'Oslo',-6],[8,'Oslo',14],[9,'Lima',4]],
    note:'The test looks at the ID. After the correction, shipment 4 still passes and its doubled crate count falls from 8 to −6.',
    sql:`SELECT id, port, crates * 2 AS doubled
FROM cargo
WHERE id > 1`,
    rust:`let doubled = col("crates") * 2;
cargo.filter(col("id").gt(1))
     .select([("id", col("id")), ("port", col("port")),
              ("doubled", doubled)])`,
    python:`doubled = col("crates") * 2
cargo.filter(col("id") > 1)
     .select("id", "port", doubled=doubled)`,
    ddir:`cargo
  | filter(((id,p,n),_) -> (id,1) gt)
  | map(((id,p,n),_) -> ((id,p,(n,2) mul),()))`,
    explain:{
      sql:'WHERE keeps rows that pass the comparison. SELECT chooses the output columns in order. Use AS to give an expression a name.',
      rust:'A let binding names an expression. Each pair in .select() supplies an output name and the expression to evaluate for it. Use .ge() to include a boundary.',
      python:'An assignment names an expression. Positional strings keep columns in order. Keyword arguments name computed columns. Change > to >= to include the boundary.',
      ddir:'The input key is (id, port, crates). The empty value is ignored with _. Read (id,1) gt as “id is greater than one”. The map rebuilds a key and pairs it with ().',
    },
  },
  totals:{
    title:'Group and count',question:'How many shipment records belong to each port?',
    columns:['port','records'],change:['cargo',4,null],
    before:[['Lima',1],['Oslo',3]],after:[['Lima',1],['Oslo',2]],
    note:'Two Oslo rows have four crates each. Both count. Removing one shipment reduces the count by one, even though its twin is still there.',
    sql:`SELECT port, COUNT(id) AS records
FROM cargo
GROUP BY port`,
    rust:`cargo.group_by(col("port"))
     .select([("port", col("port")),
              ("records", col("id").count())])`,
    python:`cargo.group_by("port")
     .select("port", records=col("id").count())`,
    ddir:`cargo
  | map(((_,p,_),_) -> (p,()))
  | ${count}`,
    explain:{
      sql:'GROUP BY gives each port one result row. COUNT(id) counts non-null IDs. To measure the cargo itself, aggregate crates with SUM, MIN or MAX.',
      builder:'Follow .group_by() with .select(). Each field must be a grouping key or an aggregate. Try .sum(), .min() or .max() on a numeric column to measure quantities.',
      ddir:'The map makes the port the key. reduce sees a list of (value, weight) pairs for each key. Sum the weights with fold_add to count all copies. The last 1 gives the count itself one copy. enlist makes the singleton list that reduce expects.',
    },
  },
  busy:{
    title:'Filter groups',question:'Which ports hold at most ten crates in total?',
    columns:['port','total'],change:correction,
    before:[['Lima',2]],after:[['Lima',2],['Oslo',8]],
    note:'Oslo starts at 4 + 4 + 7 = 15. Replacing the second 4 with −3 brings the sum to 8. Filtering out negative inputs would leave Oslo at 11 and hide it.',
    sql:`SELECT port, SUM(crates) AS total
FROM cargo
GROUP BY port
HAVING SUM(crates) <= 10`,
    rust:`let totals = cargo.group_by(col("port"))
    .select([("port", col("port")),
             ("total", col("crates").sum())]);
totals.filter(col("total").le(10))`,
    python:`totals = cargo.group_by("port")
              .select("port", total=col("crates").sum())
totals.filter(col("total") <= 10)`,
    ddir:`cargo
  | map(((_,p,n),_) -> (p,n))
  | ${sum}
  | filter((_,total) -> (total,10) le)`,
    explain:{
      sql:'WHERE runs before grouping. HAVING runs after it, so the comparison sees the entire sum. The inclusive comparison keeps a port exactly at ten.',
      builder:'The first query produces port and total. The next filter can refer to total by name. A filter on cargo would test individual shipments instead.',
      ddir:'Multiply each crate count n by its weight d before summing. A correction of −3 with weight +1 contributes −3. A retraction removes a copy of the old row. Filter the reduced values to test whole groups.',
    },
  },
  fees:{
    title:'Match two inputs',question:'What would each shipment cost at one coin per crate plus a flat port fee?',
    columns:['id','cost'],change:['rates','Oslo',[6]],
    before:[[1,7],[4,7],[8,10],[9,7]],after:[[1,10],[4,10],[8,13],[9,7]],
    note:'Changing a single rate updates all three Oslo shipments. Lima keeps its old cost, and Suva has no shipments to match.',
    sql:`SELECT c.id, c.crates + r.fee AS cost
FROM cargo AS c
JOIN rates AS r ON c.port = r.port`,
    rust:`let cost = col("crates") + col("fee");
cargo.join(rates, "port", "port")
     .select([("id", col("id")), ("cost", cost)])`,
    python:`cargo.join(rates, "port", "port")
     .select("id", cost=col("crates") + col("fee"))`,
    ddir:`let jobs = cargo | map(((i,p,n),_) -> (p,(i,n)));
let prices = rates | map(((p,f),_) -> (p,f));
output "answer" = jobs | join(prices)
  | map((_,((i,n),f)) -> (i,(n,f) add));`,
    explain:{
      sql:'Give each table a short alias so the two port columns are unambiguous. JOIN emits a row for each matching pair. A missing rate would drop that shipment.',
      builder:'Pass the other query, the left column and the right column to .join(). Duplicate right-hand names get a right_ prefix, so the two port columns become port and right_port.',
      ddir:'Rekey both collections by port. join pairs their values into (port, ((id, crates), fee)). The last map drops the shared key and returns the shipment ID and cost.',
    },
  },
  idle:{
    title:'Keep empty groups',question:'How many shipments with IDs above 4 does each listed port have?',
    columns:['port','records'],change:['cargo',8,null],
    before:[['Lima',1],['Oslo',1],['Suva',0]],after:[['Lima',1],['Oslo',0],['Suva',0]],
    note:'After shipment 8 leaves, Oslo has only IDs 1 and 4. It still needs a row with zero, just like Suva.',
    sql:`SELECT r.port, COUNT(c.id) AS records
FROM rates r
LEFT JOIN (SELECT * FROM cargo WHERE id > 4) c
  ON r.port = c.port
GROUP BY r.port`,
    rust:`let recent = cargo.filter(col("id").gt(4));
rates.left_join(recent, "port", "port")
     .group_by(col("port"))
     .select([("port", col("port")),
              ("records", col("id").count())])`,
    python:`recent = cargo.filter(col("id") > 4)
rates.left_join(recent, "port", "port")
     .group_by("port")
     .select("port", records=col("id").count())`,
    ddir:`let ports = rates | map(((p,_),_) -> (p,0));
let jobs = cargo | filter(((i,_,_),_) -> (i,4) gt)
  | map(((_,p,_),_) -> (p,1));
output "answer" = (ports + jobs)
  | ${sum};`,
    explain:{
      sql:'Filter the right input before the LEFT JOIN. A port without a match gets a row with a null cargo ID. COUNT(c.id) ignores that null. COUNT(*) would count the placeholder.',
      builder:'Start with the ports you need to keep. Filter cargo before .left_join() so ports survive even when they have no qualifying matches. Count the nullable ID from the right side.',
      ddir:'Every cargo port in these streams has a rate. Give each listed port a zero, add one per qualifying shipment, then sum by key. For arbitrary inputs you would also need to exclude unlisted ports.',
    },
  },
  rolling:{
    title:'Moving windows',question:'How many crates are on each shipment and its immediate predecessor at the same port, combined?',
    columns:['id','pair'],change:correction,
    before:[[1,4],[4,8],[8,11],[9,2]],after:[[1,4],[4,1],[8,4],[9,2]],
    note:'The shipment before 8 in Oslo is 4. Correcting 4 changes both their sums. Shipment 9 starts a new window because it belongs to Lima.',
    sql:`SELECT id, SUM(crates) OVER (
  PARTITION BY port ORDER BY id
  ROWS BETWEEN 1 PRECEDING AND CURRENT ROW
) AS pair
FROM cargo`,
    rust:`cargo.rolling_sum("crates", "port", "id", 2, "pair")
     .select([("id", col("id")), ("pair", col("pair"))])`,
    python:`cargo.rolling_sum("crates", "port", "id", 2, "pair")
     .select("id", "pair")`,
    ddir:`let jobs = cargo | map(((i,p,n),_) -> (p,(i,n)));
let starts = jobs | join(jobs)
  | filter((_,((i,_),(j,_))) -> (j,i) le)
  | map((p,((i,_),(j,n))) -> (p,(i,j,n)));
let widths = starts | join(jobs)
  | filter((_,((i,j,_),(k,_))) -> (k,j) ge)
  | filter((_,((i,j,_),(k,_))) -> (k,i) le)
  | map((_,(span,_)) -> (span,()))
  | ${count};
output "answer" = widths | filter((_,w) -> (w,2) le)
  | map(((i,_,n),_) -> (i,n))
  | ${sum};`,
    explain:{
      sql:'PARTITION BY restarts the calculation per port. ORDER BY places each shipment. A ROWS frame counts actual records, so one preceding row and the current row give a window of up to two.',
      builder:'Pass the value, partition, ordering column, window width and new column name. The width includes the current row. The operation appends a column, so finish by choosing the fields to return.',
      ddir:'For each end ID i, try every earlier or equal ID j at that port. Join again to count the IDs k in the closed interval [j, i]. Keep starts with at most two rows in the interval, then sum their crates by i. This explicit construction is for small practice streams.',
    },
  },
  ranking:{
    title:'Ranks and ties',question:'How does each shipment rank from lightest to heaviest within its port?',
    columns:['id','place'],change:correction,
    before:[[1,1],[4,1],[8,2],[9,1]],after:[[1,2],[4,1],[8,3],[9,1]],
    note:'The two fours share first place. Seven comes second. When one four changes to −3, Oslo gains a third distinct weight and seven slips to third.',
    sql:`SELECT id, DENSE_RANK() OVER (
  PARTITION BY port ORDER BY crates ASC
) AS place
FROM cargo`,
    rust:`cargo.dense_rank("port", "crates", "asc", "place")
     .select([("id", col("id")), ("place", col("place"))])`,
    python:`cargo.dense_rank("port", "crates", "asc", "place")
     .select("id", "place")`,
    ddir:`let jobs = cargo | map(((i,p,n),_) -> (p,(i,n)));
let sizes = jobs | map((p,(_,n)) -> (p,n)) | distinct;
output "answer" = jobs | join(sizes)
  | filter((_,((_,n),s)) -> (s,n) le)
  | map((_,((i,_),_)) -> (i,()))
  | ${count};`,
    explain:{
      sql:'DENSE_RANK leaves no gaps after a tie. Adding id to the ordering would break ties. To filter by rank, wrap the ranked query in SELECT … FROM (…) AS ranked and put WHERE on the outside.',
      builder:'The direction can be "asc" or "desc". Rank is a new column named by the fourth argument. Apply .filter() to it after ranking if you only want a slice of the results.',
      ddir:'A shipment’s ascending rank is the number of distinct sizes less than or equal to its size at that port. Deduplicate the sizes while keeping every shipment ID on the other side of the join.',
    },
  },
  transfer:{
    title:'Compare route sets',question:'Which direct services have no return service in the opposite direction?',
    columns:['src','dst'],change:cut,
    before:[['Oslo','Lima'],['Suva','Oslo']],after:[['Oslo','Lima'],['Suva','Lima'],['Suva','Oslo']],
    note:'Lima and Suva initially serve each other. Removing Lima → Suva adds Suva → Lima to the result. Removing an input can add an output.',
    sql:`SELECT DISTINCT a.src, a.dst
FROM routes a
LEFT JOIN routes b
  ON a.dst = b.src AND a.src = b.dst
WHERE b.id IS NULL`,
    rust:`let forward = routes.select([("src", col("src")),
                             ("dst", col("dst"))]);
let reverse = routes.select([("src", col("dst")),
                             ("dst", col("src"))]);
forward.difference(reverse)`,
    python:`forward = routes.select("src", "dst")
reverse = routes.select(src=col("dst"), dst=col("src"))
forward.difference(reverse)`,
    ddir:`let direct = routes | map(((_,a,b),_) -> (a,b)) | distinct;
let back = direct | map((a,b) -> (b,a));
output "answer" = ((direct + back) | distinct) - back;`,
    explain:{
      sql:'Treat the table as two inputs. The first equality connects two legs, the second checks that they form a round trip. An unmatched left row has a null b.id. DISTINCT collapses parallel services.',
      builder:'Project away the route ID before comparing pairs. .difference() returns the distinct left rows missing from the right, matching by position. For two successive legs, routes.join(routes, "dst", "src") exposes the next destination as right_dst.',
      ddir:'Subtraction uses signed weights. Subtracting back directly could create negative counts for reverse-only edges. First take the distinct union, then subtract the distinct reverse pairs. For a two-leg join, key both inputs by the transfer port.',
    },
  },
  reach:{
    title:'Follow a route recursively',question:'Starting with service 1, which destinations can you reach if you keep sailing?',
    columns:['src','dst'],change:cut,
    before:[['Oslo','Lima'],['Oslo','Oslo'],['Oslo','Suva']],after:[['Oslo','Lima']],
    note:'Start at Oslo → Lima. The next step adds Oslo → Suva, then Oslo → Oslo. A further trip to Lima adds nothing new. Removing the bridge out of Lima leaves only the starting pair.',
    sql:`WITH RECURSIVE trips(src, dst) AS (
  SELECT src, dst FROM routes WHERE id = 1
  UNION
  SELECT t.src, r.dst
  FROM trips t JOIN routes r ON t.dst = r.src
)
SELECT src, dst FROM trips`,
    rust:`let seed = routes.filter(col("id").equals(1))
    .select([("src", col("src")), ("dst", col("dst"))]);
seed.iterate(|trips| trips.join(routes, "dst", "src")
    .select([("src", col("src")), ("dst", col("right_dst"))]))`,
    python:`seed = routes.filter(col("id") == 1).select("src", "dst")
seed.iterate(lambda trips: trips.join(routes, "dst", "src")
    .select("src", dst=col("right_dst")))`,
    ddir:`let edges = routes | map(((_,a,b),_) -> (a,b));
let seed = routes | filter(((i,_,_),_) -> (i,1) eq)
  | map(((_,a,b),_) -> (a,b));
walk: {
  let more = trips | map((a,b) -> (b,a))
    | join(edges, (_, (a,c)) -> (a,c));
  set trips = (seed + more) | distinct;
}
output "answer" = walk::trips;`,
    explain:{
      sql:'The first SELECT seeds the search. The second extends known trips by one leg. UNION removes repeated pairs so cycles finish. With UNION ALL a cycle could keep producing copies forever.',
      builder:'Seed .iterate() with direct columns. Reference the loop variable once and return the same column types in the same order. Each step combines the seed with the new pairs and removes duplicates until the set stops changing.',
      ddir:'Inside walk, set feeds the updated collection back into trips. Key trips by their destination to match the next origin. Keep distinct inside the loop so a cycle stops adding copies. Read the result outside with walk::trips.',
    },
  },
};
