# Tide Chase

[Play Tide Chase](https://jubrad.github.io/dataflotilla-preview/tide.html) in a browser. Pick a side, then click the water to start. Choose **Play a friend** for a two-player match.

* **School** — guide sixteen fish to five green blooms before the minute runs out. A bloom needs four fish feeding together for 0.8 seconds. Aim away from a splash zone to get one burst of speed per throw.
* **Skipper** — sail toward the selected spot and throw automatically when in range. Catch ten fish or run down the clock. Only fish inside the circle at splashdown count. The closest four fit. Use the 3.5-second reload to reposition.

Sight extends 120 units around the boat on a 1,000-unit-wide ocean. Each fish fades into view between 120 and 72 units. The school sees the boat as clearly as its closest fish does. The skipper sails within 32 units of the target before throwing, so the entire 86-unit splash radius fits inside sight. The landing ring stays bright for a dodge. Caught fish disappear at impact, leaving a brief trail of bubbles and a smaller count of swimmers. The view before play shows both sides. Rematches swap roles.

## Two players

### Different devices

1. Pick School or Skipper, then **Play a friend → Create room**.
2. Show your friend the QR code, send the invite link, or read out the eight characters. They can type those into **Play a friend → Join room**.
3. A link or QR opens an invitation. Tap **Join match**. The game starts when the connection opens. No reply is needed.

An unused room expires after five minutes. Keep the host tab open. The first person to use the code gets the other seat. Treat the invitation like a private link. Closing the invitation or returning to the menu withdraws the room.

### Same browser

Open **Play a friend** in two tabs of the same browser profile. Tap **Join another tab** in one of them. Alternatively, **Open a second window** creates the other side for you. Keep both windows visible. Discovery and play use BroadcastChannel locally. Tabs in separate profiles or devices need a room.

### Where the messages go

* Creating or joining a room contacts [PeerJS Cloud](https://peerjs.com/client/getting-started) to exchange WebRTC connection details. Google STUN helps the browsers find a network path. The signaling sockets close when the direct data channel opens. There is no TURN relay. Isolated networks, firewalls or some NATs can block direct play. Try the same Wi-Fi.
* **Manual pairing** uses the original long link and reply code, with no external signaling service or STUN. Use this on a local network if the room service is unavailable.
* The host runs the simulation and Skiff query. Guests send controls and receive their view. Tide Chase has no S3 journal. Losing the host ends play. Rematches keep the same connection and swap roles.

Play with someone you trust. Connecting can reveal network addresses, and the host can inspect or change the simulation. A room code is a temporary address, not an identity check.

## Inside the live view

Open **Skiff live view** below the ocean to inspect the query, input change count and recent changes in visibility. The [simulation](src/tide-game.js) runs a fixed 30 steps per simulated second. The host installs one SQL query through the Skiff Wasm connection. Each moved row sends a retraction of its previous position and an insertion of the next in the same update. The running DDIR graph joins fish with the boat and reports which fish are visible, in the net and feeding. The game consumes these flags to make decisions. The host sends only the relevant view to its peer.

A click starts a 380 ms stroke. Guests draw the target immediately and predict up to 200 ms of local movement while waiting for the host. The renderer eases corrections toward confirmed positions. A throw has a fixed landing point and 1.12 seconds of flight. The host evaluates the catch once on landing. There is no rewind for late commands. Long stalls can still cost a dodge.

The other demos use private S3 objects for asynchronous turns. Here both players need frequent state updates. The live match sends movement directly between peers and has no cloud storage costs or recovery from a closed host.

## Test

Run `npm ci`, `npm run build`, then `npm run serve`. In another terminal with Chrome installed run `npm test`. The [tests](tide.test.mjs) compare the Wasm query against direct geometry, check both views in two windows and verify a fish can leave the zone before impact. To exercise direct WebRTC with an additional 90 ms delay in each direction, including a rematch, run

```sh
node --input-type=module -e "import {checkTide} from './tide.test.mjs'; await checkTide('http://127.0.0.1:8285/',true)"
```

The default suite includes local tab discovery. Run the following opt-in test to exercise the public room service with two independent Chrome contexts. It checks a canceled room, joining via link and code, and continued play after both signaling sockets close.

```sh
node --input-type=module -e "import {checkRooms} from './tide.test.mjs'; await checkRooms('http://127.0.0.1:8285/',true)"
```
