# HONK, Inc.

A multiplayer office game played on phones. Everyone is a goose, and one 9-to-5 workday passes in 3 minutes: steal the manager's laptop, honk during the stand-up, eat someone's lunch.

**Live link:** https://honk-inc.onrender.com

It runs on free hosting, so if nobody has visited for a while the first load can take up to a minute.

## How to play

1. One person taps **Create a lobby** and shares the link, QR code or 4-letter code.
2. Drag on the left to waddle. **GRAB** picks things up, **HONK** causes trouble.
3. Your sticky note lists three tasks. Anything else scores half.
4. Follow the orange dots, then stand still to bank what you carry. The staff are quick: honk to lure them away.

Up to 8 geese share one office. With 9 to 64, the same lobby becomes a three-round tournament.
Put `/screen/CODE` on a TV or projector to watch the whole office.

## Run it

Needs Node 22.18 or newer.

```sh
npm install
npm run build
npm start          # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm test` | Game rules, race conditions, lobby and tournament |
| `npm run loadtest` | 64 bots play a full tournament against a running server (about 10 minutes) |
| `npm run typecheck` | TypeScript check |
| `npm run dev` | Page with live reload (run `npm start` alongside it) |

`ROUND_SECONDS` and `BREAK_SECONDS` shorten rounds for testing.

## Choices, and why

![System diagram](docs/architecture.svg)

[Open the diagram full size](docs/architecture.svg): every part from phone to server, what it does and why.

**Honk does three things.** It makes other geese drop their loot, lures the humans, and scores during meetings. One button gives the game its tension: robbing a rival also calls the staff to you.

**Banking takes a moment.** Eating, hiding and stashing need you to stand still, which gives staff and rival geese their chance. The first version was far too easy: a test player that never dodges finished 27 tasks a round. It now finishes about 14 and is caught about 11 times.

**Leaving is harmless.** A goose whose phone goes quiet for 5 seconds drops what it holds and fades out. It keeps its score and comes back by reopening the link. In a tournament it sits out the rounds it misses, and if the host leaves someone else takes over.

**Nobody sits out.** Getting caught costs seconds and your streak, never the round. In a tournament everyone plays all three rounds. Round 2 mixes strong and weak players in every office so placement points compare fairly, and round 3 puts the top players in a final while the rest play alongside.

**The server decides everything.** Phones send only thumb movements and button presses. When two geese grab the same thing, both requests are settled in the same 50 ms tick: the nearer goose wins, ties are random. Honks are applied before grabs. The button sends "grab" or "drop", not "toggle", so a late press can't do the opposite. The phone predicts your own movement so it still feels immediate.

**Built for weak phones.** 2D canvas with a tilted view, no game engine, no image or sound files. Sounds, including the honk, are synthesised. The floor is drawn once and copied each frame. A lite mode switches on if frames drop.

**No database.** A round lasts 3 minutes and nothing needs to outlive the event, so lobbies live in memory. The cost: restarting the server ends any game in progress.

**One service.** A small Node server (`ws` is its only library) serves the page and the socket, so there is one link and one thing to deploy.

## Measured

On a development laptop, server and bots on the same machine:

| | Result | Target |
|---|---|---|
| Page download, compressed | about 26 KB | under 150 KB |
| Data while playing, 8 per office | 6.9 KB/s per phone | under 20 KB/s |
| 64-player tournament | 20 updates per second to every phone | 20 |
| Slowest server tick | about 14 ms | 50 ms budget |

The live free server also kept 20 updates a second with 64 bots, at about 125 ms ping from the test laptop.

Frame rate on real low-end phones has not been measured yet.

## Layout

```
src/shared   map, rules constants, message types, collision, path finding
src/server   game.ts (one office), lobby.ts (rounds), tournament.ts (splitting)
src/client   screens, drawing, controls, sound
test         rule and lobby tests
```

## Known limits

- One server process; restarting it clears all lobbies.
- A faster connection has a slight edge in a tie, since its request can arrive a tick earlier.
- Anyone with a lobby link can join. The host can remove people and lock the lobby, but someone removed could rejoin from another browser until it is locked.
- No accounts, history or all-time leaderboard.

More on the design is in [DESIGN.md](DESIGN.md).

## Licence

Copyright (c) 2026 Anshum Singla. All rights reserved. The code is here to be read and evaluated, not reused; see [LICENSE](LICENSE).
