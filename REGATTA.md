# Windward

Time a gust for 1, 3 or 5 nautical miles. The longest distance after 12 turns wins. Pick **Block Marlin** to see a whole boat vanish from your fleet total, then restore it to replay the missing moves. This switch affects your tab alone.

## Try it

Run `npm ci`, `npm run build` and `npm run serve`. Open [the race](http://127.0.0.1:8285/regatta.html). Practice is a solo game with two simulated competitors and no AWS requests.

To host a shared race, use a disposable AWS account with a configured profile, Python and a recent boto3. Set the page to the trusted HTTPS deployment or use the local URL below.

```sh
python3 tools/regatta.py --profile YOUR_PROFILE --page http://127.0.0.1:8285/regatta.html
```

The organizer's script creates a private bucket in us-east-1, allows the specified browser origin and prints a temporary folder. Share **one different file privately** with each player. Click **Open invite** and choose the file. Anyone with a copy can play that boat. Avoid sharing console traces and network logs. Reopen the file after a reload. AWS credentials can expire before the 15-minute invite does.

Keep the organizer script open for cleanup. It sleeps during play. Ctrl-C or the 15-minute deadline deletes the objects, bucket and local invite directory. If the process is killed abruptly, remove the printed bucket manually. A one-day object expiration rule is a backstop and does not remove empty buckets.

## What runs where

```text
 Kestrel          Marlin          Puffin
    |                |               |
    v                v               v
  race/a/          race/b/         race/c/    S3, independent write scopes
    |                |               |
    +----------------+---------------+
                     |
            each participating tab
                     |
      check room, boat, sequence and step
                     |
         local Skiff table and live SUM
```

The source adapter in [regatta-store.js](src/regatta-store.js) reads a contiguous prefix from each lane independently. A later slot waits behind a missing slot. Readers poll every four seconds while visible. A write triggers an immediate read of that boat. If two tabs share a seat, the first successful write wins each slot. The tab applies the value it reads back.

[The game](src/regatta.js) inserts validated moves into an in-memory table. A malformed move quarantines that source and deletes its rows, retracting the distance from the materialized view. A transient read error removes the boat until replay succeeds. An idle writer keeps its score. Completed lanes stop polling. On expiry, the page retains its last result. The demo assumes immutable history, so it cannot detect an administrator rewriting an already consumed object.

Each tab computes independently. Standings converge when tabs read the same valid events. There is no common transaction across lanes, global clock, trusted referee or native multi-host scheduler. The wire format is a tiny game record. This experiment exercises the Wasm SQL engine and direct S3 access. The [Cluster lab](https://jubrad.github.io/dataflotilla-site/cluster.html) covers leadership and failover separately.

## Limits and cost

The public assets contain no AWS permissions. The organizer generates signed list and read URLs for the three lanes and signed writes for one. Each write binds a key, length, SHA-256 checksum and create-only condition. Each slot offers three valid choices. At most 36 moves can be stored in a race. A player could always pick the best move or write future slots. Use disposable data among trusted players.

Presigned URLs are bearer capabilities. They can be used repeatedly until expiration. Repeated reads and failed conditional writes can cost money. There is **no hard request spending cap**. Private distribution, short expiry and bounded objects reduce exposure. Keep invites out of the repository and the site. For an anonymous service, enforce quotas before issuing access and use a rate-limited intermediary for requests.

## Verification

With the site running and Chrome installed, run `node regatta.test.mjs` for practice. For a live test add `--test` to the organizer command. It tests forbidden writes, runs three Chrome contexts, injects a deliberately invalid move with a separate organizer capability, verifies retraction and continued progress, then reopens a fresh tab and checks replay. The test removes the temporary bucket on exit.
