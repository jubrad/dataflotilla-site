# Skiff · A streaming database built on Flotilla

**Skiff is a streaming SQL database.** Define a view once, and Skiff keeps the answer current as the underlying data changes. Flotilla supplies the storage, computation and serving tools used to build Skiff.

## How it works

1. [What is Skiff?](https://jubrad.github.io/dataflotilla-site/how.html) follows a customer adding one item to an order.
2. [Life of a query](https://jubrad.github.io/dataflotilla-site/lifecycle.html) traces that order through the compiler and runtime.
3. [Running Skiff](https://jubrad.github.io/dataflotilla-site/running.html) explains how the browser engine and a server handle the same view.

The chapters are readable without downloading WebAssembly. Open **Playgrounds** for the interactive examples. The challenges have their own **Challenge help**.

## Tide Chase

[Steer a school or skipper a boat](https://jubrad.github.io/dataflotilla-preview/tide.html) in a live ocean chase. One running SQL query decides who can see whom, which fish are feeding and what the net catches. [Play together and inspect the dataflow](TIDE.md).

## Hidden Shoals

[Hide a whale, a shark and a school of fish](https://jubrad.github.io/dataflotilla-preview/shoals.html). Pass the screen to a friend or [host a private series](SHOALS.md) on two devices. Each rematch swaps the keeper and fisher. Skiff maintains the count of unique tiles found for each animal.

## Windward

[Race three boats](regatta.html) in a separate experiment. Practice runs entirely in one tab. In a shared race each browser writes one stream, reads all three directly from private S3 and maintains its own SQL standings in Skiff. [Host a race or reproduce the isolation test](REGATTA.md).

## Cluster lab

[Explore high availability](https://jubrad.github.io/dataflotilla-site/cluster.html) in a separate architecture demo. Start with one node. Add two more to spread publication across workers, then kill the scheduler. The surviving publishers keep their existing assignments through the election. Pause the Sales owner for more than three seconds, watch its replacement publish the backlog, then resume the old owner. The event log shows the change in ownership. Drain a node to compare planned and unplanned handoffs.

A worker starts in **Joining**, opens Skiff and enters **Hydrating**. Replay runs in small batches even without an elected scheduler. Only after both views match the latest input position and pass an independent total check does the worker become **Ready**. Routing, elections and placement use the same readiness check. If all workers are rebuilding, the last reply stays visible as a cached result. This lab uses one readiness decision per node for its two views.

A node sends a pulse once a second. Pause stops the pulse. After three seconds without a heartbeat the scheduler can replace that owner. The last 24 read queries show how traffic rotates across online workers. Each read is a lookup of a committed result. Every node computes both views. Only the assigned publisher can commit a view’s updates. This duplicates compute and memory to keep a warm copy available on each node. Lag shows the age of the oldest missing order. When caught up, “fresh in” measures the delay from observing the latest input commit to the first read covering it.

Each node is a [Web Worker](src/cluster-node.js). It runs both views in the real Skiff Wasm engine. The [page](src/cluster.js) supplies membership, fault signals, orders and an independent check of every published total. The [browser model](src/cluster-store.js) uses IndexedDB transactions to check election terms, per-view assignment revisions and input offsets. The native deployment uses separate journals and its own controller. This lab illustrates the protocol within one browser. It cannot measure production failover latency or test independent machines.

Up to four nodes and 1,000 orders run locally. Each visit uses an isolated journal. Reset starts a new run and leaves the challenges and subscription replay example alone. The [Chrome test](cluster.test.mjs) also stops every worker, adds more orders, restarts one node and verifies both views.

## Challenge guides

[SQL](https://jubrad.github.io/dataflotilla-site/guide-sql.html) · [DDIR](https://jubrad.github.io/dataflotilla-site/guide-ddir.html) · [Rust](https://jubrad.github.io/dataflotilla-site/guide-rust.html) · [Python](https://jubrad.github.io/dataflotilla-site/guide-python.html)

Open the guide next to the return columns to see a related example in a new tab. Each language covers the same nine problems with sample inputs and results before and after a write. Switch languages to compare approaches without losing your place. Rust and Python use the DD Toolkit query builders.

The static pages share [worked examples](lessons.mjs). `npm test` installs each example in the bundled engine and verifies both snapshots through the challenge checker. The scored streams and their reference answers are separate.

## Subscription replay

In [Subscription replay](https://jubrad.github.io/dataflotilla-site/replay.html), add two items, reload, then reopen and catch up one batch at a time.

Only this example uses the experimental browser host in [persistent.mjs](vendor/persistent.mjs). It saves the SQL journal and view batches together in IndexedDB and stores the example reader’s total and cursor together in local storage. Reopening rebuilds the view by replaying the journal. Use a single tab. **Clear example** removes this example’s state. The ordinary SQL workspace and café remain in memory.

[Site terms](LICENSE) reserve rights in original content and code. Third-party terms are separate. The site requests that crawlers stay away. GitHub Pages serves this project under a subpath, so the project’s robots.txt cannot control crawling of the host. Pages also include a noindex directive.

[Streaming challenges](https://jubrad.github.io/dataflotilla-site/) · [Flow lab](https://jubrad.github.io/dataflotilla-site/lab.html) · [Empty database](https://jubrad.github.io/dataflotilla-site/database.html) · [Guided tour](https://jubrad.github.io/dataflotilla-site/database.html#guide) · [Live café demo](https://jubrad.github.io/dataflotilla-site/cafe.html)

[Life of a query](https://jubrad.github.io/dataflotilla-site/lifecycle.html) explains how Dataflotilla keeps a query up to date. Each step follows one order through the Line totals example in the Flow lab. Follow the SQL, bound [Program](https://jubrad.github.io/dataflotilla-site/lifecycle.html#program), [generated DDIR](https://jubrad.github.io/dataflotilla-site/lifecycle.html#generated), bindings, signed inputs and result snapshots inline. Switch to Request, JSON or Source for the full compiler inputs and outputs. The site build runs the shipped engine to capture the messages and graph.

## Write a dataflow

The [Flow lab](https://jubrad.github.io/dataflotilla-site/lab.html) starts with a running DDIR example. Select **Step** once. Order 1 goes from two units to three at a price of 5. Its output retracts 10 and adds 15. Start **Simulate** to keep stepping, or edit the program and press **Ctrl/⌘ + Enter** to install it over the current inputs.

Each tab keeps an editable draft while you stay on this page. **View DDIR** shows the installed source and bindings. **Edit as DDIR** loads that graph into the DDIR tab, replacing the previous DDIR draft. The result picker switches between named exports, including a generated error stream when present.

### [DDIR](https://jubrad.github.io/dataflotilla-site/lab.html#ddir)

Use `orders` and `fees` as collections directly. Their keys are integer tuples in the order printed above each table. Each value is the unit tuple. The lab supplies the numbered input declarations, so the entire program can be as short as

```text
output "totals" = orders
  | map(((id, units, price), _) -> (id, (units, price) mul));
```

The **Join fees** example reads both streams. Complete programs with numbered inputs pass through unchanged. Start at slot 0 and use contiguous numbers. The reactor binds three-field tuples to `orders(id, units, price)` and two-field tuples to `fees(id, fee)`. It also accepts the compiler's nullable integer representation and synthetic unit input. Ambiguous or unknown shapes fail. Raw exports display physical keys, values and weights.

### [Rust](https://jubrad.github.io/dataflotilla-site/lab.html#rust) and [Python](https://jubrad.github.io/dataflotilla-site/lab.html#python)

The [expression adapter](src/languages.js) parses DD Toolkit builder expressions with Lezer. It sends a symbolic pipeline or [relational expression](src/relations.js) to the embedded engine's Wasm binder, optimizer and DDIR compiler. Start with the supplied inputs. Name column expressions or intermediate queries with Rust `let` or Python assignments. Finish with the query to run. You can also wrap the code in one query function, using input names as parameters. Imports and arbitrary code require a local toolchain.

```rust
fn line_totals(orders: Query) -> Query {
    let total = col("units") * col("price");
    orders.filter(col("units").gt(1))
        .select([("id", col("id")), ("total", total)])
}
```

```python
total = col("units") * col("price")
orders.filter(col("units") > 1)
      .select("id", total=total)
```

The browser treats a leading dot as a continuation in Python. When copying a multiline chain to a Python file, wrap it in parentheses or use explicit line continuations.

Use integer literals in JavaScript's safe range, arithmetic, comparisons, `.filter()`, `.group_by()`, `.select()` and `.sum()`. To combine both streams, try `orders.join(fees, "id", "id")`. The lab accepts unordered queries. Use the SQL workspace for DDL and ordered queries.

### Execution

A [dedicated worker](src/lab-worker.js) installs a fresh graph for each run. Every step applies a retraction and insertion together to that same graph. The UI compares consecutive output snapshots to show weight changes. It displays up to 100 rows per table. The lab uses an isolated 256 MiB Wasm instance, an execution timeout, a 10,000-row output limit and a 2 MiB snapshot reply limit. Handwritten DDIR bypasses SQL's intermediate bound. An expensive graph may exhaust memory or time out. Run a simpler graph to restart the worker.

## Solve a streaming challenge

Start at Heavy cargo in [SQL](https://jubrad.github.io/dataflotilla-site/?lang=sql#heavy), [DDIR](https://jubrad.github.io/dataflotilla-site/?lang=ddir#heavy), [Rust](https://jubrad.github.io/dataflotilla-site/?lang=rust#heavy) or [Python](https://jubrad.github.io/dataflotilla-site/?lang=python#heavy). All nine challenges use the same inputs and expected results in each language. Each editor starts blank and reopens your draft when you return. Open **Schema** or **Schema & syntax** to see the sources, output column order and language-specific help.

- SQL accepts a `SELECT` or `WITH` query. The demo wraps it in a materialized view.
- DDIR accepts a collection expression or a graph that exports `"answer"`. Use `cargo`, `rates` or `routes` directly where available. The adapter binds sources automatically. Text is a UTF-8 byte list. Return the requested fields in order across the key and value. For example, `(id, bill)` and `((id, bill), ())` both represent a two-field result.
- Rust and Python accept DD Toolkit builder expressions. The browser extends the basic builder with joins, set operations, chained projections and filters, `.rolling_sum()`, `.dense_rank()` and `.iterate()`. These extensions are specific to the browser. Each query compiles to DDIR locally. Imports and arbitrary scripts require a local toolchain.

Use **Run & check** to run your answer. Green ✓ marks matching rows and red × marks differences. The live comparison shows sampled results, progress and a running count of mismatched snapshots. Once all checks finish, the stream returns to the first mismatch for inspection. Use **Step** to advance one write or **Play** to keep watching.

| Difficulty | Challenge | Skill |
| --- | --- | --- |
| 🟢 Easy | [Heavy cargo](https://jubrad.github.io/dataflotilla-site/#heavy) | Filter shipments at a threshold |
| 🟢 Easy | [Port totals](https://jubrad.github.io/dataflotilla-site/#totals) | Sum shipments and signed corrections, keeping only positive port totals |
| 🟡 Medium | [Busy docks](https://jubrad.github.io/dataflotilla-site/#busy) | Filter aggregate results |
| 🟡 Medium | [Freight fees](https://jubrad.github.io/dataflotilla-site/#fees) | Join two changing sources |
| 🟡 Medium | [Quiet harbors](https://jubrad.github.io/dataflotilla-site/#idle) | Include ports with no cargo |
| 🔴 Hard | [Rolling manifest](https://jubrad.github.io/dataflotilla-site/#rolling) | Maintain a three-shipment window per port, ordered by ID |
| 🔴 Hard | [Priority unloading](https://jubrad.github.io/dataflotilla-site/#ranking) | Rank shipments by crate count and keep ties at the top two ranks |
| 🔴 Hard | [One transfer](https://jubrad.github.io/dataflotilla-site/#transfer) | Find two-leg journeys without direct service |
| 🔴🔴 Expert | [Across the fleet](https://jubrad.github.io/dataflotilla-site/#reach) | Maintain directed reachability through cycles and route deletions |

For the last two challenges, switch between **Graph** and **Rows** to inspect the same live `routes(id, src, dst)` table. Each arrow represents a directed service. Try stepping through the first few changes. A cycle appears, a shortcut opens, and two services run in parallel. Which connections disappear when the last parallel service closes?

The [checker](src/challenges.js) generates two deterministic sequences of inserts, updates and deletions. It computes the expected rows independently in JavaScript. For SQL, it consumes signed updates from the materialized view subscription. For the other languages, it installs a graph once per sequence and feeds it the same signed changes. It compares the resulting snapshot after each write. Each sequence has an initial snapshot and 255 writes, for **512 snapshots** in all. Both streams must match at every step. The fixtures include exact thresholds, empty tables, rate changes for join tasks and zero or negative corrections for Port totals. Comparison ignores ordering and aliases, and checks column positions, value types and multiplicities. These exercises cover the supplied scenarios. They cannot prove equivalence for arbitrary inputs.

Checkmarks on the language buttons show which languages you’ve solved the current challenge in. The challenge row tracks the selected language. Earn a green ★ by solving a challenge in all four languages. Hover over a challenge to see its solved languages.

The browser remembers the last challenge and language. It saves drafts, passing solutions and progress separately per language in local storage. Use **My solution** to view a passing answer and **Draft** to switch back to your work. Port totals answers saved before the positive-total rule are available under **Previous SQL** for rechecking. Stored code runs only when you submit it. Clearing site data removes progress. If storage is unavailable the page keeps your work in memory until reload. The separate SQL workspace and café databases remain ephemeral.

## Compare one-shot query paths

[Follow the five-step index walkthrough](https://jubrad.github.io/dataflotilla-site/database.html#ranges). Run each statement, then choose **Query path** on a read. First the engine builds a sorted index for a count and sum, then it reuses the index. The final query feeds matching rows into a temporary graph for grouping. See the [diagram](https://jubrad.github.io/dataflotilla-site/lifecycle.html#paths).

History keeps up to 30 successful executions in this tab, including repeats. Selecting an entry loads the SQL and its original execution details without rerunning it. Worker time includes the synchronous Wasm call and result conversion. It excludes queueing and display. Reset or reload clears the history.

## Start with an empty database

The [SQL workspace](src/database.html) opens an independent, in-memory connection with no tables, views or generated data. The [eight-step tour](src/guide.js) loads editable SQL into the same editor. Each statement runs only when you choose **Run SQL** or press **Ctrl/⌘ + Enter**.

Try these in order. Highlight one statement at a time to run it.

```sql
CREATE TABLE readings (sensor TEXT PRIMARY KEY, temp BIGINT);
INSERT INTO readings VALUES ('kitchen', 17), ('garden', 24);

CREATE MATERIALIZED VIEW warm AS
SELECT sensor, temp FROM readings WHERE temp >= 20;

UPDATE readings SET temp = 22 WHERE sensor = 'kitchen';
SELECT * FROM warm ORDER BY sensor;
```

**Schema** shows each table or view and its bound columns. Select its name to preview rows without changing your editor. **Changes** subscribes to the most recently created view. Switch views to start with a new snapshot. In this example the garden appears in the first snapshot, then the kitchen joins it after the update.

Each successful data write advances the epoch. A failed statement leaves the previous data intact. The workspace displays up to 100 weighted rows per result, up to 100 recent change entries and 30 statements in history. Reset or reload clears this tab's database and history. Supported statements include `CREATE TABLE`, `CREATE MATERIALIZED VIEW`, `INSERT`, `UPDATE`, `DELETE`, `SELECT` and `VALUES`. The compiler implements a subset of PostgreSQL syntax.

## Live café sales

Add a latte. The change stream retracts the old row and inserts the new one at the same logical epoch. Switch to **Total sales** to see how a single order affects an aggregate, or try your own query.

```sql
SELECT drink, units * price AS revenue
FROM orders
WHERE units * price >= 15
```

**Simulate orders** keeps the stream moving. Switch presets or edit the view definition and press **Apply SQL** while orders arrive. The new view picks up the latest committed quantities and its subscription starts at epoch 1. If compilation fails, the previous view and simulation keep running. **Reset** restores the original data and view.

## Run a separate query

Use **SQL query** to inspect the input table `orders` or the live view `sales`. For example, try this while the simulation runs.

```sql
SELECT drink, units, units * price AS revenue
FROM orders
ORDER BY revenue DESC
```

Press **Run query** or **Ctrl/⌘ + Enter**. The read-only editor accepts a single `SELECT` or `VALUES` statement. Results show up to 100 weighted rows at the displayed epoch. They stay fixed while orders change. Run the query again to refresh, or replace the view to clear the snapshot. The same shortcut in the view editor applies your definition.

## Inside the café demo

A dedicated [browser worker](src/worker.js) loads the full embedded SQL engine as WebAssembly. In café mode it creates an in-memory table called `orders(drink TEXT PRIMARY KEY, units BIGINT NOT NULL, price BIGINT NOT NULL)`. Prices are whole dollars. The editor supplies the query in `CREATE MATERIALIZED VIEW sales AS …`.

The embedded Skiff engine compiles the view into Differential Dataflow IR and keeps the graph running on a single Timely worker. Each edit to an order executes a SQL update. The [UI](src/app.js) builds the current result from one subscription snapshot and subsequent signed changes. Its weight column counts copies of each row. The change stream shows the most recent 30 entries. A write can advance the epoch with no change to the result.

Applying a definition starts a fresh connection with the current orders. An invalid definition leaves the previous view running. Reloading the page discards all data. After the initial download, queries and data stay in the browser. No database server, account or cross-origin isolation is required.

For materialized views, use small, unordered queries with unique column names. The embedded compiler accepts a subset of PostgreSQL syntax. Each Wasm instance has a 256 MiB memory limit and requires a conservative bound of 100,000 rows per intermediate stage. The page stops a worker that takes over 30 seconds. Reset starts it again.

## Run locally

Use Node.js 22 or later and Python 3. The repository includes the compressed engine, so a site build needs no Rust toolchain.

```sh
npm ci
npm run build
npm run serve
```

Open [localhost on port 8285](http://127.0.0.1:8285/). With Google Chrome installed, run these checks in another terminal.

```sh
npm test
DEMO_URL=https://jubrad.github.io/dataflotilla-site/ npm test
```

The checks exercise all nine challenges in all four languages against the vendored Wasm engine. They run handwritten Rust and Python expressions, generated and handwritten DDIR, and SQL. Chrome also checks offline language switching, independent progress, mismatch replay, the Flow lab, a fresh database, all eight guide steps, failed writes, offline updates, concurrent order and view changes, signed changes, aggregates and a mobile viewport. GitHub Actions tests pushes and pull requests. Successful builds of main deploy to GitHub Pages.

## Refresh the engine

Maintainers with a DD Platform checkout can run `node refresh.mjs /path/to/dd-platform` from this directory. The checkout must include the embedded crate, WASI prerequisites and the site notice generator with its playground dependencies installed. This rebuilds the Wasm binary, checks it for local paths, and updates the JS bridge and third-party notices. Rebuild and rerun the site tests before committing those files together.

See the [third-party notices](vendor/notices.txt). The pinned [Corgi checkout](https://github.com/frankmcsherry/WIP/tree/257efe3ac041fe1ef47f731eb635994413a34ea8/corgi) has no license declared in its manifest. This repository does not grant rights to third-party code.

### Refresh the Line totals compiler trace

The browser returns the graph, bindings and outputs. The internal tree in
`src/line-totals-program.json` comes from DD Toolkit. To refresh it, use
`trace(readFileSync('vendor/sql.wasm.gz'))` from `trace.mjs`. Pass the trace's
`spec.code.sql` and deserialized `spec.schemas` to
`dd_toolkit::compiler::sql::typed::compile_with_schemas`. Serialize that
`Program` into `logical`. Compare it with its `.optimized()` form and update
the explanation if they differ. Check that the optimized program's
`.toolkit_ddir()?.plan().source` equals `plan.source` from the trace. Record
the hex SHA-256 digests of `JSON.stringify(spec)` and the untrimmed
`plan.source` as `requestSha256` and `ddirSha256`. The build checks both.
