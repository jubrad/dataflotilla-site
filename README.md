# Dataflotilla · Live café sales

[Open the SQL demo](https://jubrad.github.io/dataflotilla-site/)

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

## How it works

A dedicated [browser worker](src/worker.js) loads the full embedded SQL engine as WebAssembly. It creates an in-memory table called `orders(drink TEXT PRIMARY KEY, units BIGINT NOT NULL, price BIGINT NOT NULL)`. Prices are whole dollars. The editor supplies the query in `CREATE MATERIALIZED VIEW sales AS …`.

Dataflotilla compiles the view into Differential Dataflow IR and keeps the graph running on a single Timely worker. Each edit to an order executes a SQL update. The [UI](src/app.js) builds the current result from one subscription snapshot and subsequent signed changes. Its weight column counts copies of each row. The change stream shows the most recent 30 entries. A write can advance the epoch with no change to the result.

Applying a definition starts a fresh connection with the current orders. An invalid definition leaves the previous view running. Reloading the page discards all data. After the initial download, queries and data stay in the browser. No database server, account or cross-origin isolation is required.

Use small, unordered queries with unique column names. The embedded compiler accepts a subset of PostgreSQL syntax. Each Wasm instance has a 256 MiB memory limit and requires a conservative bound of 100,000 rows per intermediate stage. The page stops a worker that takes over 30 seconds. Reset starts it again.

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

The checks exercise the real Wasm artifact, including offline updates, concurrent order and view changes, read-only queries, SQL errors, signed changes, aggregates and a mobile viewport. GitHub Actions tests pushes and pull requests. Successful builds of main deploy to GitHub Pages.

## Refresh the engine

Maintainers with a DD Platform checkout can run `node refresh.mjs /path/to/dd-platform` from this directory. The checkout must include the embedded crate, WASI prerequisites and the site notice generator with its playground dependencies installed. This rebuilds the Wasm binary, checks it for local paths, and updates the JS bridge and third-party notices. Rebuild and rerun the site tests before committing those files together.

See the [third-party notices](vendor/notices.txt). The pinned [Corgi checkout](https://github.com/frankmcsherry/WIP/tree/257efe3ac041fe1ef47f731eb635994413a34ea8/corgi) has no license declared in its manifest. This repository does not grant rights to third-party code.
