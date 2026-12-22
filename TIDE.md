# Tide Chase

[Play Tide Chase](https://jubrad.github.io/dataflotilla-preview/tide.html) in a browser. Pick a side, then click the water to start. Choose **Play a friend** for a two-player match.

* **School** — guide sixteen fish to five green blooms before the minute runs out. A bloom needs four fish feeding together for 0.8 seconds. Aim away from a splash zone to get one burst of speed per throw.
* **Skipper** — sail toward the selected spot and throw automatically when in range. Catch ten fish or run down the clock. Only fish inside the circle at splashdown count. The closest four fit. Use the 3.5-second reload to reposition.

Sight extends 120 units around the boat on a 1,000-unit-wide ocean. Each fish fades into view between 120 and 72 units. The school sees the boat as clearly as its closest fish does. The skipper sails within 32 units of the target before throwing, so the entire 86-unit splash radius fits inside sight. The landing ring stays bright for a dodge. Caught fish disappear at impact, leaving a brief trail of bubbles and a smaller count of swimmers. The view before play shows both sides. Rematches swap roles.

## Two players

**Second window** opens the other side on this device. Arrange both windows so both stay visible. They exchange messages over a BroadcastChannel.

**Create a link** starts a direct WebRTC connection. Send the private link to the second player. They open it, choose **Join match** and send back the reply code. Paste that into the original window and connect. Keep both tabs open and visible. A match lives in the host's tab and ends if the connection is lost. Both players can accept a rematch without another link.

Use a trusted peer on the same local network. The link and reply contain connection information. The app uses no external signaling service, STUN server or TURN relay. NAT, browser settings or network isolation can prevent a direct connection. The host runs the full simulation and could inspect or alter it. Hidden positions are omitted from guest updates during play. This is a friendly game.

## Inside the live view

Open **Skiff live view** below the ocean to inspect the query, input change count and recent changes in visibility. The [simulation](src/tide-game.js) runs a fixed 30 steps per simulated second. The host installs one SQL query through the Skiff Wasm connection. Each moved row sends a retraction of its previous position and an insertion of the next in the same update. The running DDIR graph joins fish with the boat and reports which fish are visible, in the net and feeding. The game consumes these flags to make decisions. The host sends only the relevant view to its peer.

A click starts a 380 ms stroke. Guests draw the target immediately and predict up to 200 ms of local movement while waiting for the host. The renderer eases corrections toward confirmed positions. A throw has a fixed landing point and 1.12 seconds of flight. The host evaluates the catch once on landing. There is no rewind for late commands. Long stalls can still cost a dodge.

The other demos use private S3 objects for asynchronous turns. Here both players need frequent state updates. The live match sends movement directly between peers and has no cloud storage costs or recovery from a closed host.

## Test

Run `npm ci`, `npm run build`, then `npm run serve`. In another terminal with Chrome installed run `npm test`. The [tests](tide.test.mjs) compare the Wasm query against direct geometry, check both views in two windows and verify a fish can leave the zone before impact. To exercise direct WebRTC with an additional 90 ms delay in each direction, including a rematch, run

```sh
node --input-type=module -e "import {checkTide} from './tide.test.mjs'; await checkTide('http://127.0.0.1:8285/',true)"
```
