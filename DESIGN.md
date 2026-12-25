# HONK, Inc. (working title): game design

A 3-minute multiplayer game in the phone browser. Everyone is a goose loose in one office, competing to cause the most disruption before 5 PM.

This is an original game. "Goose causing trouble" brings *Untitled Goose Game* to mind, so the name, art, sounds, map and rules here are all our own.

## The pitch

Scan a QR code, type a name, and you are a goose. Your sticky note lists three acts of sabotage. The humans want you out, and the other geese want what is in your beak. One 8-hour workday passes in 3 minutes.

## Design goals

| Goal | What it means in the game |
|---|---|
| Learnable in 15 seconds | One joystick, two buttons |
| Funny in the same room | Phones really honk, events hit everyone at once, awards at the end |
| Players affect each other | You can make any goose drop its loot |
| Nobody sits out | No elimination, in a round or in a tournament |
| No friction | No install, no account |

## Requirement: runs on low-end phones

This comes first. If a feature breaks one of these limits, the feature is simplified or dropped.

| Target | Limit |
|---|---|
| Baseline device | Android phone with 2 GB RAM, on Chrome. iPhone on iOS 14 or later. |
| Frame rate | At least 30 frames per second in a full office of 8; 60 where the phone can |
| First load | Under 150 KB compressed |
| Data while playing | Under 20 KB per second per phone |
| Screen | Usable from 320 px wide |

How we stay within them:

- The server runs all the game rules, so a phone only draws and sends thumb movements.
- The office floor and walls are drawn once, then copied each frame. Only moving things are redrawn, and only those in view.
- Drawing resolution is capped, because very dense screens cost speed for little visible gain.
- No blur, live shadows or heavy particle effects.
- No game engine, image files, audio files or web fonts to download.
- **Lite mode** switches on by itself if the frame rate drops: lower resolution, 30 frames per second, fewer animations. Players can also turn it on.
- Updates are kept small, and movement is smoothed on the phone so weak Wi-Fi looks less jumpy.

## Controls (portrait, two thumbs)

- **Joystick** (left): waddle.
- **GRAB** (right): pick up, drop, or use whatever is in front of you.
- **HONK** (right): 3-second cooldown.

The camera follows your goose. A small minimap and edge arrows point to your tasks. Once you pick something up, a dotted trail and a labelled arrow lead you through the doors to where it can be banked.

## Honk: one button, three uses

1. **Startles geese** in a short cone in front of you. They drop what they carry.
2. **Lures humans.** Anyone in earshot walks over to the noise. Honk in one corner, rob the other.
3. **Ruins presentations.** Honk in the meeting room while slides are up to score.

The catch: honking to steal from a rival also calls the humans to you.

## Sabotage tasks

| Task | How it works | Points | Risk |
|---|---|---|---|
| Steal someone's lunch | Take it from the pantry or a desk, then stand still 3s to eat it | 20 | You can't move while eating |
| Drag a keyboard away | Drag it until the cable snaps, take it to a nest, stand still 1.5s | 30 | Very slow until it snaps |
| Hide important documents | Carry them to a plant, printer or sofa and stand still 2s | 30 | The admin chases if you're seen |
| Honk during a presentation | Be in the meeting room during a slot | 40 | The presenter chases you out |
| Steal the manager's laptop | Get it from the manager's cabin to a nest, stand still 1.5s | 80 | Heavy, and the manager runs after you |

- Your note holds **3 tasks**. A finished one is replaced by a new one.
- Chaos that is not on your note scores **half**.
- **Streak:** each task finished without being caught adds +0.25x, up to 2x.
- **Nests** are two drop points at opposite ends of the office, shared by everyone, so they are good places for an ambush.

## Humans (run by the server)

- **Manager:** guards the laptop, chases whoever touches it.
- **Office admin and security:** patrol different halves, chase geese seen carrying loot, and take dropped things back.
- **Presenter:** appears in the meeting room during slots.

Getting caught means you are shooed out of the front door: you drop your item, lose your streak and return after 3 seconds. You get 2 seconds of immunity after being startled or respawning.

## The office calendar

The HUD shows office time instead of a countdown.

| Office time | Round time | Event |
|---|---|---|
| 09:00 | 0:00 | Clock in. Geese enter. |
| 10:00 | 0:22 | **Stand-up:** first presentation slot |
| 12:00 | 1:07 | **Lunch rush:** lunches everywhere, double points |
| 14:00 | 1:52 | **Coffee break:** the manager leaves the laptop alone |
| 15:00 | 2:15 | **Quarterly review:** second presentation slot, double points |
| 16:00 | 2:37 | **Crunch time:** everything scores double |
| 17:00 | 3:00 | Home time. Results. |

Where two doubles overlap, the score is still doubled only once.

## End of round

A ranked scoreboard, then one award for each goose that earns one: Employee of the Month (winner), Lunch Bandit, Loudest Colleague, HR's Most Wanted (caught most), Paper Shredder (most documents), IT Ticket (most keyboards).

## Playing together

### One lobby, one share link

One person creates a lobby and gets a link such as `https://<game-address>/join/HONK`. Anyone who opens it types a name and is in, with no install or account.

- **Share** button: opens the phone's share menu, so the link can go to Slack, WhatsApp or email.
- **Copy link** button: the fallback where there is no share menu.
- **QR code:** for people in the same room.
- **4-letter code:** for typing in by hand.

The lobby shows who has joined, and the host presses Start. People who open the link during a round watch and join the next one. A lobby holds up to 64 geese, and its size decides the format: up to 8 play in one office, 9 or more play a tournament.

Anyone who is forwarded the link can join, so the host can remove a player and can lock the lobby.

The link has to work in the browsers built into chat apps as well as in Chrome and Safari.

**Team game (1 to 8 geese).** One office, one round, then a rematch button. Solo works too, so anyone can try the link alone.

**Big screen (optional).** A laptop or TV opens the lobby as a spectator: whole map and live scores, with the join QR in the lobby and the code during play. The game never depends on it.

**Tournament (9 to 64 geese).**

1. Everyone joins through the same link.
2. Players are split evenly into offices of up to 8, all playing at once.
3. **Round 1:** random offices.
4. **Round 2:** offices re-mixed so each has a similar spread of round 1 results.
5. **Final:** the top 8 play the *Board Meeting* (with fewer than 12 geese, the top half). Everyone else plays a last round in their own groups at the same time.

Rounds 1 and 2 award placement points (1st = 10, 2nd = 8, then 6, 5, 4, 3, 2, 1), with raw score breaking ties, so a quiet office and a wild one count the same. A score of zero earns no points. The winner of the final is champion. About 12 minutes in total.

## Look and sound

- A chunky office in **2D with a slightly tilted view**, drawn in code on a canvas. No 3D library and no image assets.
- Desks and walls show a front side, geese have simple oval shadows and waddle, and whatever is nearer the bottom of the screen is drawn in front.
- Tall furniture can partly hide a goose, but its name tag stays visible.
- If this runs late, we fall back to a flat top-down view. Game rules are the same either way.
- Each goose gets a colour and a prop (tie, lanyard, headphones, party hat) and a name tag.
- The interface is office stationery: sticky-note tasks, calendar pop-ups for events, an awards "email".
- Sounds are synthesised in the browser, with a mute button.

## How it is built

The whole system on one page: each part's technology, what happens there and why, the WebSocket messages, the middle layer, the backend, four worked journeys and the known limits. [Open it full size](docs/architecture.svg) to zoom.

![System diagram of HONK, Inc.: frontend, WebSocket, middleware, backend, shared code, hosting, journeys and limits](docs/architecture.svg)

### The main choices

| Choice | Why |
|---|---|
| TypeScript on both ends | Game rules and message types are shared |
| Node server with WebSockets, server decides everything | All phones agree, and clients can't fake scores |
| Fixed 20 ticks per second, clients smooth between updates | Light on data and battery |
| Canvas 2D and Vite, no game engine | Small download that opens fast from a QR code |
| Rooms held in memory, no database | Nothing to keep after a game |
| One service serves both page and socket | One link, one deploy |
| Reconnect token saved on the phone | A locked screen or a Wi-Fi blip doesn't lose your goose |

### When two geese want the same thing

Phones never decide who got an item. They send a request, and the server, which holds the only real copy of the game, decides.

- Requests are queued and applied once per tick (every 50 ms), one at a time.
- Honks are applied before grabs, so a honk and a grab in the same tick count as a honk.
- If several geese claim one item in the same tick, the nearest wins, with a random pick for an exact tie.
- A claim only succeeds if the item is still free. The others get nothing and can try again.
- The phone sends "grab" or "drop", never "toggle", so a late press can't do the opposite of what was meant.
- A phone shows the item in the beak only after the server confirms it.
- A startled goose can't grab for 1 second.
- Humans pick things up through the same check.

A player with a faster connection still has a small edge. We accept that and don't rewind the game to make up for lag.

Before submitting: a load test with 64 simulated geese, and a playtest on real phones.

## Build order (deadline: Sat 26 Dec, 12:00 IST)

1. **Core:** lobby with share link, join, move, grab, honk, one map, scores, timer.
2. **Deploy** this early and try it on real phones, including the weakest one available. Check the limits above again after each later step.
3. **The fun:** all five tasks, humans, calendar, awards.
4. **Tournament** and big screen.
5. **Polish:** sound, animation, README, load test.

**Cut first if time runs short:** prop choices, extra awards, the big-screen map (keep scores), streaks.
**Never cut:** low-end phone support, phone controls, share link, team play, tournament, live link.

## Left out on purpose

Accounts, saved history, voice chat, a native app, multiple maps.
