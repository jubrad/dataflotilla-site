# Hidden Shoals

[Play Hidden Shoals](https://jubrad.github.io/dataflotilla-preview/shoals.html) · [Windward](https://jubrad.github.io/dataflotilla-preview/)

## Play together

The page starts with **pass & play**. Player 1 arranges three shapes on an 8×8 reef, rotates them or shuffles the board. Choose **Lock reef & pass** and give the screen to Player 2. Tap a square to aim a 2×2 net, then cast. Find all 12 occupied tiles in 11 casts to win. A ripple marks empty water. Repeated hits on a tile count once.

**Rematch** swaps roles and clears the reef, catches and cast history. Local play has unlimited rounds. **New game** also offers solo practice. Neither mode contacts S3.

## Play on separate devices

From the [site branch](https://github.com/jubrad/dataflotilla-site/tree/spike/regatta), an organizer with Python, a recent boto3 and a disposable AWS profile runs the following command.

```sh
python3 tools/shoals.py --profile YOUR_PROFILE
```

1. Give each player a different JSON file from the printed folder. Share it privately. Anyone with a copy can use that seat until expiry.
2. Open [the game](https://jubrad.github.io/dataflotilla-preview/shoals.html) on both devices. Each player chooses **New game → Online → Open invite** and selects their file.
3. Keep both game tabs visible. The keeper’s browser answers casts. If either tab closes, reopen the same invite to resume.
4. At the end of the round both players choose **Rematch** or **Accept rematch**. The players swap roles automatically. Each invite works for the entire series.

The default series lasts up to six rounds or 30 minutes, whichever comes first. Use `--rounds 2` for a shorter series. Credentials can expire sooner. Leave the organizer script running for cleanup. It sleeps during play and deletes the objects, bucket and local invite files on timeout or Ctrl-C. After an abrupt process kill, remove the printed bucket manually. A one-day expiration rule is a backup for objects only.

## What gets shared

| Record | Writer | Readers |
| --- | --- | --- |
| Private positions and random salt | Keeper | Keeper |
| Board commitment | Keeper | Both |
| Net location | Fisher | Both |
| Four tiles inside the net | Keeper | Both |
| Final reveal | Keeper | Both |
| Rematch vote | Each player for their own seat | Both |

The organizer issues separate short-lived S3 URLs per object. Each round has its own prefix within the series and its own read and write permissions. The fisher gets no read URL for that round’s private board. The keeper’s browser publishes a salted SHA-256 commitment before the first cast. At the end both tabs check the reveal against that commitment and the answers to every cast. If a player goes offline the other must wait. This is a game among friends. A modified client can abandon a round or send an invalid answer. The end check can detect a mismatch but cannot force a peer to finish.

Each tab runs Skiff in WebAssembly. The [game adapter](src/shoals-game.js) inserts just the newly discovered animal tiles. A materialized view counts them per round and species. Replay rebuilds the same rows after a reload. The local score is checked against the SQL result. The [S3 adapter](src/shoals-store.js) handles immutable per-turn messages. The demo has no shared application server.

A six-round series permits at most 162 stored objects of 128 bytes each. Signed writes bind the location, length and create-only condition. Reads and failed requests can still incur charges. Keep invites private and avoid recording network logs. Use a trusted HTTPS page or a loopback origin.

## Reproduce

Run `npm ci`, `npm run build` and `npm run serve` in the site checkout. With Chrome installed, run `node shoals.test.mjs` in another terminal. To test two real browser sessions, use a scratch account.

```sh
python3 tools/shoals.py --profile YOUR_PROFILE --page http://127.0.0.1:8285/shoals.html --test
```

The test checks both win conditions locally. Against S3 it completes a round, accepts a rematch from both seats, swaps roles, reopens an invite during the second round and checks both reveals.
