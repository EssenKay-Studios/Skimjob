# Skimjob core loop (redesign)

_Owner decisions, 17 to 31 Dec 2026. This file is the rules spec for the `redesign/*` branches. Where it disagrees with `docs/design.md`, this file wins on these branches. Roles, perks and event cards are not part of it: they are designed after the core's numbers are checked in the simulator, and are switched off until then._

Tests cite this file as `// core §N`.

## 1. The game in one paragraph

A crew of 3 to 14 robs one bank in one live sitting. Each round every player secretly picks a room and takes that room's fixed number of coins. Coins go to the crew duffel unless the player moves some to their own pocket. Everyone then says where they were (they may lie), and the round is revealed: each player's hand-in and a head-count for each room, but never who was where. Every player may then vote for one player they think pocketed coins this round. A right vote takes those coins; a wrong vote pays the accused. Coins that are not caught are kept for good, hidden until the end. The duffel is split equally every round. The highest total at the end wins, unless the crew pocketed more than half of what it took, in which case everyone loses.

## 2. Setup

- **Players:** 3 to 14. One live sitting. There are no day-long or week-long games.
- **Bank:** 16 coins per player [tunable]. Every coin in the game comes from this pile.
- **Rooms** [tunable by crew size]:

| Room | Coins per visitor | In play |
|---|---|---|
| Lobby | 1 | always |
| Office | 2 | always |
| Vault | 3 | always |
| Deposit boxes | 2 | 5 or more players |
| Server room | 2 | 5 or more players |
| Manager's office | 2 | 9 or more players |
| Security | 0 | always |
| Rooftop | 0 | always |

- **Hired hands** (§8): 2 per player with 3 players, 1 per player with 4 or 5, none with 6 or more.
- **Bodies** = players + hired hands in play.

## 3. A round

A round has four steps. Each step ends as soon as every player has acted, or when its timer runs out (the engine has no clock: the server or simulator calls `advance`).

### 3.1 Move

Each player secretly chooses:

- **A room** that is not closed.
- **A split** of that room's coins between duffel and pocket. The room decides how many coins; the player does not. A fresh move has every coin in the duffel.
- **In Security: one coin room to watch.**
- **A room for each hired hand they hold** (§8).

A lock-in is final. A player who misses the timer sits on the Rooftop.

### 3.2 Alibi

Once every move is in, each player says which room they were in. Nothing about the round has been revealed yet.

- The alibi may be any room in play, true or false.
- The player's real room is the default. A player who misses the timer claims their real room.
- A hired hand has no alibi.

### 3.3 Reveal and raids

When every alibi is in, the round resolves and these become public together:

- each player's **hand-in** (coins they put in the duffel this round);
- the **head-count** of each room (bodies in it this round), including the Rooftop;
- every **alibi**.

Then raids are checked (§5). Raids resolve before the vote.

Last, unless the raids were a bust, the round's coins are counted for everyone: how many were **taken from the bank** and how many of them **reached the duffel**. The bank count and the honesty meter move with them. Coins lost in a raid are counted in the raid instead. Whose coins are missing is never told.

### 3.4 Vote

Each player who was not raided may vote for one other player who was not raided, or skip. Votes are secret until the step ends, then every vote is public by name.

- **Right vote:** the named player pocketed at least one coin this round. The right voters split those coins equally; a remainder goes to the kitty. The thief keeps none of this round's coins.
- **Wrong vote:** the voter pays the named player 1 coin for a first miss, 2 for a second in a row, 3 for a third or later [tunable]. A right vote resets the voter's count to the first step. A skip leaves it unchanged.
- A voter with too few coins can still vote; a public total may go below zero.

### 3.5 Settling

In this order:

1. The duffel (plus kitty) is split equally among all players; the remainder stays in the kitty.
2. Vote payments move.
3. Each player's pocketed coins that were not caught join their **kept** total. Kept coins can never be taken.
4. Bells cool (§5.4).
5. The end of the game is checked (§6).

## 4. Who sees what

| | |
|---|---|
| **Public** | The bank count. Each player's hand-in, every round. Each player's public total (shares plus vote payments). Every room's head-count each round, and its lit bulbs. Every alibi. Every vote, once the vote step ends, with whether it was right and the coins that moved. Who was raided. Wanted stars. The honesty meter. Closed rooms. Who has locked in at each step (ticks), never what they chose. |
| **Private to one player** | Their room, split and this round's pocket. Their kept total. Where they placed their hired hands. What they saw from Security. |
| **Hidden from everyone until the end** | Which room anyone else was in. Every other player's pocket and kept total. Where other players' hired hands stood. |

- **No sightings.** A player does not learn who else was in their room.
- **Security** shows the watcher the names of the players who were in the watched coin room this round (not hired hands). The watcher sees it with the reveal, in time for the vote. Security shows nothing about any other room.
- Because the room decides the coins, a player's hand-in and true room give their pocket exactly. Hiding the true room is the whole game; `viewFor` must never leak it.
- At the end, everything is revealed.

## 5. Bells, raids and the bust

### 5.1 Bulbs

Every room except the Rooftop has a bell with **bodies minus 1** bulbs [tunable by crew size]. Each body in a room this round lights one bulb. Coins make no noise.

### 5.2 Raids

A room that would light a bulb past its last one is raided:

- every player in it loses the coins they took this round (duffel and pocket; the coins leave the game);
- those players are named publicly, and cannot vote or be voted for this round;
- the room is closed for the next 2 rounds [tunable] and its bell resets to 0;
- Wanted goes up one star;
- a hired hand in the room is arrested (§8).

### 5.3 The bust

At 3 Wanted stars [tunable] the game ends at once. Only players on the Rooftop that round can win: the highest total among them (§6.2). If nobody was on the Rooftop, nobody wins.

### 5.4 Cooling

At the end of every round each bell loses 1 bulb, plus 1 more for every body on the Rooftop that round. A bell never goes below 0.

## 6. The end of the game

### 6.1 How it ends

- **The bank runs low:** after a round, if the bank holds fewer than 3 coins per player [tunable], the heist is over. The coins left go to the duffel and are split.
- **Nobody takes a coin:** a round in which no player took a coin ends the game.
- **A bust** (§5.3).
- There is no round cap.

Because a round can take at most 3 coins per player, the bank never runs short inside a round.

### 6.2 Who wins

- A player's **total** is their public total plus their kept coins.
- **Honesty** = coins handed in ÷ coins taken, over the whole game. It starts at 100%. A coin counts as pocketed the moment it is pocketed, even if a vote takes it later. Coins lost in a raid count in neither number.
- If the game ends by the bank or by nobody taking a coin and honesty is **below 50%** [tunable], the heist fails and nobody wins.
- Otherwise the highest total wins. Everyone tied at the top wins.
- The reveal shows every player's place, kept coins, true rooms and hired-hand placements.

## 7. Conservation

Every coin from the starting bank is always in exactly one place: the bank, a public total, a kept total, the kitty, lost to a raid, or, from the reveal until the vote step ends, in the hands of the player who took it. Vote payments move coins between public totals. Tests check this after every command.

## 8. Hired hands

Small crews have too few bodies for a lie to hide in, so each player gets hired hands (§2).

- In the move, a player places each hired hand in any open room, secretly. It may share the player's room.
- A hired hand is a **body**: it counts in the room's head-count and lights a bulb. On the Rooftop it cools (§5.4).
- It takes no coins, has no alibi, has no vote and cannot be voted for.
- Head-counts never say which bodies are players and which are hired hands.
- **Arrested:** a hired hand in a raided room sits out the next round, then returns.

## 9. Out of the game

Not in the core, and not to be kept as dead code: grab size, one ring per coin, same-room sightings, the round cap, the short-bank rule, the two-thirds honesty line, the 20-second alibi window after the round, the round card's old "doesn't add up" check, meetings, shakedowns, the case board, multi-day play. Roles, perks and event cards stay off until their own spec exists.

## 10. Balance targets

Measured in the simulator for every crew size from 3 to 14:

- **Game length:** about 7 to 9 rounds.
- **Busts:** no more than a quarter of games; 8% to 20% is the aim.
- **Skimming is a fair gamble:** a player who skims often and a player who rarely skims should win about equally often (each close to their fair share of wins).
- **Coins a thief keeps:** reported for every size. About half is the long-term aim, once perks and roles exist; the plain core is expected to sit below that at 6 or more players.
- **Honesty:** a mixed crew should finish well above the line; a crew that pockets most of what it takes should fail often.

## 11. Engine contract

The types are in `packages/engine/src/types/` (`commands.ts`, `events.ts`, `state.ts`, `view.ts`, `reveal.ts`, `config.ts`), with one sample of every event in `samples.ts`. This section is the summary.

### Commands

| Command | Fields | Notes |
|---|---|---|
| `submitMove` | `player`, `move: { room, pocket, watch?, hands }` | `pocket` is 0 up to the room's coins; the rest goes to the duffel. `watch` is required in Security (any coin room in play) and refused elsewhere. `hands` holds one open room for each hired hand the player can place this round (`me.hands`); it may be left out when that is 0. |
| `postAlibi` | `player`, `round`, `room` | Any room in play, closed ones too. |
| `castVote` | `player`, `round`, `target` | Another player who was not raided, or `null` to skip. |
| `advance` | `deadline: { kind: "move" \| "alibi" \| "vote", round }` | System. The step's timer ran out. Refused unless that step of that round is open. |
| `abortGame` | | System. |

Each is final and accepted only in its own step. **A step ends by itself** inside the command that completes it (the last move, alibi or vote), so `advance` is only for a step that someone missed.

### Phases

`{ kind: "move" | "alibi" | "vote", round }`, `{ kind: "ended", outcome }`, `{ kind: "aborted" }` (and `setup` before the first event).

### Events, in the order they are logged

| Event | Seen by | Carries |
|---|---|---|
| `gameCreated`, `roomsSet`, `bankFilled` | public | setup |
| `rngSeeded`, `rngAdvanced` | nobody until the end | the seed and the random state |
| `roundStarted` | public | `round`; the move step opens |
| `moveLocked` / `moveSubmitted` | public / the player | the tick / the move |
| `defaultMoveAssigned` | the player | a missed move |
| `movesClosed` | public | `round`; the alibi step opens |
| `alibiLocked` / `alibiPosted` | public / the player | the tick / the room claimed |
| `roundRevealed` | public | `handIns`, `headCounts`, `alibis`, `bells`; the vote step opens |
| `coinsTaken` | the player | `room`, `duffel`, `pocket`, `lost` (to a raid) |
| `roomRaided` | public | `room`, `players`, `lost`, `closedThrough`, `wanted` |
| `handsArrested` | the player | `count` |
| `roomWatched` | the player | `room`, `seen` |
| `coinsCounted` | public | the round's `taken` and `handedIn` (raid losses left out), the new `bank` and `honesty: { handedIn, taken }` |
| `voteLocked` / `voteCast` | public / the player | the tick / the `target` |
| `votesRevealed` | public | `votes: { voter, target, right, coins }[]` (skips left out), `caught: { player, coins, kitty }[]` |
| `roundSettled` | public | `handedIn`, `kittyIn`, `cut`, `payments` (net, by player), `kitty` |
| `pocketKept` | the player | `coins` not caught, the new `kept` total |
| `bellsCooled` | public | `bells` |
| `bankSplit` | public | the last `coins`, `cut`, `kitty` |
| `gameEnded` | public | `outcome` |
| `gameAborted` | public | |

`outcome` is `{ result: "success" | "failed", endedBy: "bankLow" | "nobodyTook" | "bust", ranking: { player, total, publicTotal, kept }[], winners }`, with `reason: "theft" | "bust"` on a failure and `escapees` on a bust.

### View (`viewFor(state, player)`)

- **`me`:** `id`, `total` (public), `missStreak` (public), and private to you: `kept`, `hands` (how many you can place this round), `move`, `alibi`, `vote` (`{ target } | null`).
- **`players`:** every other player: `id`, `name`, `isBot`, `total`, `missStreak`.
- **Table:** `phase`, `round`, `rooms`, `bank`, `kitty`, `honesty`, `bulbs` (each bell's size), `bells` (no Rooftop), `closed` (room to its last closed round), `wanted`, `handsPerPlayer`, `raided` (barred from this round's vote), `lockedIn` (who has acted in the open step).
- **`ledger`:** the public events. **`caseFile`:** your private events: your coins, your Security report, your kept coins.
- **`reveal`:** null until the game ends, then `outcome`, the whole `log` and a `summary` (`seats` and `rounds`).

### Content and overrides

Numbers are on `BANK_JOB` (`packages/content/src/jobs.ts`). `GameConfig.contentOverrides` can replace: `rooms.<id>.coins`, `bank.{coinsPerPlayer, lowCoinsPerPlayer}`, `alarm.{bulbs, closedRounds, bustStars, coolPerRound, coolPerRooftopBody}`, `handsPerPlayer`, `wrongVoteCosts` and `honestyLine`. Left alone, `alarm.bulbs` follows the bodies, so changing `handsPerPlayer` changes the bells too. Both bank numbers must be at least the most coins a room gives, so the bank can't run short inside a round (§6.1). The event deck is gone, and `GameConfig.eventsEnabled` with it.

### Details the rules above leave open

- **Bulbs** are fixed at the start: an arrested hired hand does not shrink the bells.
- **A player who misses the move timer** has their hired hands on the Rooftop too.
- **The bank count and the honesty meter move at the reveal** (`coinsCounted`), before the vote, so voters know how much was pocketed but not by whom (owner). Coins lost in a raid leave the bank with the raid. A bust counts and settles nothing: the round's other coins stay in the bank.
- **Hand-ins at the reveal** are what players put in, raided players included; the raid then takes those coins.
- **No vote step** when fewer than 2 players can vote: the round settles at once.
- **A right vote's coins** are paid to public totals. Its remainder joins the kitty after the round's split, so it is shared in the next one.
- **Coins left when the bank runs low** are split together with the kitty and do not count in honesty. What does not divide stays in the kitty.
- **A round where every coin taken was lost in a raid** is not a round in which nobody took a coin.
- **A missed alibi** is not marked in the reveal, but the ticks show who had not answered when the timer ran out.
