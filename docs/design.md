# Skimjob — Game Design (R7 rules spec)

*The single rules spec for R7 Simplified, frozen in step S1 (4 Nov 2026) from the owner-approved plan (`docs/simplified.md` Part A, with the owner's 4, 6 and 7 Nov decisions). The plan and its run method stay in `simplified.md`; the reasons behind each choice are in `docs/decisions.md`. Numbers marked **[tunable]** are starting values for the simulator; the content package (`packages/content`) holds them, and the S5 balance pass (§21) sets them. Calls marked *provisional* are PM or builder readings for the owner to confirm. Tests cite sections as `// design §5.3`.*

---

## 1. Overview

**Pitch:** *Steal from your crew — just don't sink the job.*

Skimjob is a social deduction heist game for groups of friends, in a browser (and later an Android/iOS app). A crew robs one bank together in one live sitting of about an hour. Each round every player secretly picks a room, grabs coins there (more coins ring more of the room's alarm bell) and drags each coin into the **crew duffel** or **their own pocket**. The duffel is split equally among everyone; the pocket is yours alone. If too much goes missing the heist fails and nobody wins; otherwise the biggest stash wins (every tie for it too), or the whole crew together if every stash is equal.

- **Players:** 3–12; bots fill empty seats. Best at 4–8.
- **One sitting:** one pace for every game, about an hour (§17) *(owner, 30 Dec; the 15-minute to 1-week sessions are gone)*.
- **Platforms:** the responsive web app is the launch product; native apps come later as thin clients of the same server. A player can switch devices mid-game.

### 1.1 Design principle

Nothing pays anyone to be nice. Every player faces the same temptation: hand in or pocket. The players' own attitude makes a crew honest or greedy, and the crew's attitude decides how well everyone does.

### 1.2 Pillars

1. **One simple choice a round:** a room, some coins, two bags.
2. **Everything visible is a thing:** coins, bells, a bank pile, three stars, a meter. No hidden formulas.
3. **Discussion is the game.** The app supplies the facts; the arguing happens in chat, WhatsApp or in person.
4. **One live sitting.** The crew plays together, about an hour.
5. **Nobody sits out.** No player is eliminated.
6. **A big reveal at the end** replays who really did what.

---

## 2. Words

| Word | Meaning |
|---|---|
| **Coin** | The only loot. Every coin comes out of the bank. |
| **Bank** | The fixed pile of coins the crew is robbing (§6). |
| **Grab** | The coins a player takes in their room this round. |
| **Duffel** | The crew bag being split: this round's hand-ins and the kitty. Split equally every round (§7). |
| **Share** | Your equal cut of every split so far (the fair share): the same for everyone, and public. One round's split gives each player **this round's cut**. |
| **Pocket** | Coins a player skimmed: theirs alone. |
| **Stash** | A player's private total: share + pocket (§7.6). The biggest stash wins. |
| **Kitty** | Leftover change from a split that didn't divide evenly, carried into the next split. |
| **Missing** | Coins taken this round that didn't reach the duffel: "N coins went missing", never who (§7.4). |
| **Honesty** | Coins that reached the duffel ÷ coins taken from the bank, shown as a meter against the two-thirds line (§7.5). |
| **Bell** | Each room's alarm bell: 5 bulbs [tunable] (§5). |
| **Ring** | One coin's noise; it lights one bulb. |
| **Raid** | The police hitting one room rung past its last bulb (§5.3). |
| **Taped off** | A raided room, closed for 2 rounds [tunable]. |
| **Wanted** | Up to 3 sheriff stars; +1 per raid (§5.4). |
| **Bust** | Wanted reaches 3: the whole heist fails at once (§5.5). |
| **Rooftop escape** | On a bust, only the players on the Rooftop that round get away (§5.5). |
| **Alibi** | Where a player says they were in a round, true or a lie, posted in the round's alibi window (§10). |
| **Snapshot card** | A small picture of the bank for one round: where everyone says they were, with the round's public facts (§10.2). |
| **Event card** | A one-sentence twist that may flip at the start of a round (§13). |

---

## 3. Rooms and coins

### 3.1 The rooms

Each room offers a number of coins **per visitor** per round [tunable]. Visitors don't share a room's limit.

| Room | Coins per visitor | Noise | In play |
|---|---|---|---|
| **Lobby** | 1 | Every coin rings once *(owner, 19 Nov)* | Always |
| **Office** | 2 | Every coin rings once | Always |
| **Deposit boxes** | 2 | As the Office | 5+ players |
| **Manager's office** | 2 | As the Office | 9+ players |
| **Server room** | 2 | As the Office | 5+ players |
| **Vault** | 3 | Every coin rings once | Always |
| **Security** | 0 | — Watch one room's cameras: see who was in it this round and how many coins were taken there *(owner, 19 Nov)* | Always |
| **Rooftop** | 0 | — Lie low: automatically cools the hottest room (§5.6); the only escape on a bust (§5.5) | Always |

Rooms in play by crew size: 3–4 players 5 rooms; 5–8 players 7 rooms; 9–12 players 8 rooms, so the witnesses per room stay roughly steady.

### 3.2 A move

1. **Pick a room** that is in play and not closed (taped off, §5.3, or locked down, §13).
2. **Grab 1 coin up to the room's limit** (0 in Security and on the Rooftop). Fewer coins mean less noise; the bell previews the rings before you lock in (§5.2).
3. **Split your coins in secret:** each coin goes into the duffel or your pocket.
4. **Lock in.** A move is final once locked in: its room, coin split and camera room can't be changed *(owner, 16 Nov)*. Until then you change room by tapping another room on the bank.

- **A short bank** *(owner, 6 Nov)*: when the bank can't cover every grab, coins are handed out one at a time, round-robin, from a seeded random seat, until the bank is empty. A grab that is cut loses its pocket-bound coins first, then its duffel-bound ones. Rings count the coins actually grabbed. When the **maximum** possible grabs (every player's highest grab, from public information) add up to more than the bank holds, the preview says "the bank may run short this round".
- A move in a coin room asks for at least 1 coin (a short bank can still leave it with 0, as above).
- **No room has a visitor limit,** the Rooftop included: a limit would reveal secret moves ("the Office is full") and reward whoever locks in first.

### 3.3 Missed move

A player who hasn't locked in when the round's deadline passes **lies low on the Rooftop**: no coins, no rings; like anyone there they cool the hottest bell (§5.6) and escape a bust (§5.5) *(owner, 19 Nov; was the Lobby, 1 coin, handed in)*. A missed move never shows as locked in *(owner, 6 Nov)*.

### 3.4 Who you see

After the round, each player learns **who else was in their room**. Security shows who was in one chosen room and how many coins were taken there, every visitor's grab together, pocketed and seized coins too: an Audit (§13) of one room, counting the whole take *(owner, 19 Nov)*. These results are private to the player.

---

## 4. A round

### 4.1 Phases

**Round start** (event card, §13) → **Planning** (moves and chat; until 10 s after everyone has locked in, or the deadline, §17.3) → **Resolution** (§4.2) → the **alibi window** (§10.1) → the next round, or the end (§6.2).

### 4.2 End-of-round order *(owner, 4 Nov)*

1. **Moves resolve:** grabs come out of the bank.
2. **Rings light bulbs:** each ring lights one bulb in its room (§5.2).
3. **Raid check:** every room rung past its 5th bulb (a 6th ring) is raided *(owner, 19 Nov)*: its visitors' grabs are seized, the room is taped off for 2 rounds, and Wanted goes up 1 star per raided room (§5.3).
4. **Bust check:** if Wanted is 3 or more (two raids in one round can jump it), the game ends at once (§5.5); that round's duffel is **not** split.
5. **Split** (only if no bust): the duffel is split equally; the leftover change is the kitty (§7.2).
6. **Cooling:** every room turns off 1 bulb, then each Rooftop player cools the hottest room by 1 more (§5.6).
7. **Information goes out:** who was in your room, Security's result, the round summary (taken, duffel, missing, honesty, share), raids and Wanted.
8. **End check:** bank empty or round cap reached (§6.2). If the game ends, nothing below runs.
8a. **Alibi window** (only if the game goes on, §10.1): every player may post one alibi for the round; at its close, everyone without one is shown in their real room as a fact, and the round's snapshot card appears. The next round's planning waits for it.

Raids come before cooling, so the Rooftop can't save a room in the same round, and the bell preview stays exact (unless the bank runs short, §3.2).

---

## 5. Bells, raids, Wanted and the bust

### 5.1 Bells

Every room has an **alarm bell with 5 bulbs** [tunable]. All 5 lit is still safe; a ring past them raids the room (§5.3) *(owner, 19 Nov)*. Every bell is **public**, always, except that a taped-off room's bell is off (§5.3).

The Rooftop and Security have no coins and never ring, so they show **no bulbs** *(owner, 19 Nov)*: on the board (and the round's card) the Rooftop shows a **bulb with a down arrow** (it cools the hottest bell, §5.6) and Security a **crossed-out bulb** (it never rings). The "This game" rulebook's Rooms list shows each room's icon between its name and its info icon: a plain **bell** for a room that rings, and those two for the Rooftop and Security.

### 5.2 Rings

- Each ring lights one bulb in that room; rings from everyone in the room add up.
- Ring counts per coin come from the room's noise (§3.1).
- **Preview:** while planning, the bell shows the bulbs your own grab would add. Other players' rings are unknown until the round resolves.

### 5.3 Raids

When a room is **rung past its 5th bulb** (a 6th ring, the bell showing all 5 lit) *(owner, 19 Nov)*:
- everyone inside **loses that round's grab**: the police seize it and it leaves the game. Seizure happens **before** the split, so seized coins are never handed in or pocketed;
- the room is **taped off for 2 rounds** [tunable] ("CLOSED 2" counting down): nobody can pick it, and its bell resets to 0 *(owner, 6 Nov)*. While taped off, its bell is **off**: not shown, and nothing can ring it. It reappears at 0 when the room reopens;
- **Wanted goes up 1 star**.

### 5.4 Wanted

Three sheriff stars at the top of the screen, public. Wanted never goes down *(owner, 6 Nov: nothing in R7 lowers it)*.

### 5.5 The bust and the Rooftop escape

- **Wanted 3 stars or more** [tunable] is a **bust**: the heist ends at once, before that round's split.
- Only the players **on the Rooftop that round escape**; everyone else is arrested and loses everything.
- **The biggest stash among the escapees wins** (every escapee tied for it). Escapees keep only the stash they already had. If nobody was on the Rooftop, nobody wins.
- **What is lost** *(owner, 6 Nov)*: the arrested players' stashes, that round's unsplit duffel and pockets, and the kitty leave the game ("lost in the bust"). The ranking and the reveal still show every stash.
- The Rooftop can't be raided: nothing grabs coins there, so a bust always has an escape *(owner, 6 Nov)*.
- So at Wanted 2 every player weighs "keep grabbing, or go up and wait?"

### 5.6 Cooling

At the end of every round, after the split:
1. every room turns off 1 bulb (never below 0);
2. then **each player on the Rooftop automatically cools the hottest room by 1 more bulb**, one after another, each time the room that is hottest at that moment. Ties are broken with the game's seeded randomness. Nobody chooses the room.

Cooling still happens at the end of the round (§4.2 step 6), but the board shows it when the next round's planning starts: from the round's resolution until then (the alibi window; at game over, for good) each bell shows the bulbs that round's rings left it with *(owner, 20 Nov)*.

### 5.7 Crew size

Bigger crews get more rooms (§3.1). If big crews still get raided too often, the raid line rises behind the scenes [tunable, per crew size]; players only ever see a strip of bulbs.

---

## 6. The bank and the end of the game

### 6.1 The bank

- The bank holds **16 coins per player** [tunable], shown as a pile of money in the Vault art that visibly shrinks. Its count is public.
- Every coin grabbed comes out of the bank, whether it's handed in, pocketed or seized.

### 6.2 How the game ends

The game ends after the round in which:
- **the bank is empty**;
- the **round cap** is reached: **12 rounds** [tunable]; or
- **a bust** happens (§5.5), at once, mid-resolution.

The host can also **end the game early** (§16) at any time while it runs. That is not an ending in the sense above: nobody wins, nothing is scored (no ranking, no getaway) and there is no reveal. Every player sees a short "The host ended the game" screen. *(owner, 10 Nov, provisional)*

There are no acts, checkpoints or targets. A game that empties the bank early simply ends early. The end checks run straight after the round *(owner, 6 Nov)*.

### 6.3 The getaway car

At the end, the kitty and any unsplit duffel pay for the getaway car and leave the game.

---

## 7. Equal shares, the kitty and honesty

### 7.1 The duffel

Each round the **duffel** holds everything handed in that round, plus the kitty.

### 7.2 Split and kitty

The duffel is **split equally among all players**. The leftover change that doesn't divide evenly is the **kitty**, carried into the next split. On a bust there is no split for that round (§4.2).

### 7.3 Share

Each player's equal cut of every split so far (the fair share): the same for everyone, public, shown with every round summary. One round's split adds **this round's cut** to it.

### 7.4 Missing

Each round the summary shows coins taken from the bank, the duffel split, and **"N coins went missing"**, never who.
*Confirmed (owner, 6 Nov):* N = coins taken that round (excluding seized coins) − coins handed in that round, never negative.

### 7.5 Honesty *(owner, 4 Nov)*

- **Honesty = coins that reached the duffel ÷ coins taken from the bank**, over the whole game, shown as a meter against the **two-thirds line**.
- **A coin counts once,** when it is handed in. Coins carried in the kitty or re-split never count again.
- **Seized coins count neither as taken nor as missing.**
- Before any coin has been taken, the meter reads full *(owner, 6 Nov)*.

### 7.6 Stashes

Stashes are **private** (open only at the reveal).

**Stash = share received + coins pocketed.**

Seized coins were never pocketed or handed in, so raids subtract nothing.

### 7.7 Conservation

At every point: bank left + the duffel (coins waiting to be split and the kitty) + every stash + seized + getaway car + lost in a bust (§5.5) = starting bank. The engine tests this as a property.

---

## 8. Winning

### 8.1 Success

The heist **succeeds** when the game ends by the bank or the round cap, **honesty is at or above two-thirds**, and there was no bust. Then **the biggest stash wins**: every player tied for it wins (§8.5).

### 8.2 The whole crew wins together

*(Owner, 6 Nov.)* If the heist succeeds and **every stash is equal**, **the whole crew wins together** (everyone is tied for the biggest stash, §8.5).

### 8.3 Bust

Only Rooftop players escape; the biggest stash among them wins (every escapee tied for it, §8.5); nobody on the Rooftop means nobody wins (§5.5).

### 8.4 Sunk by theft

If honesty is **below two-thirds** at the end (bank or round cap), the heist fails and **nobody wins**.

### 8.5 Ties

*(Owner, 6 Nov.)* **Everyone tied at the top wins.** There is no tie-break, and a game can have any number of winners.

**Who can win, by ending** (owner rules, §8.1–§8.4):
- **Success:** every player tied for the biggest stash of all players; the whole crew when every stash is equal (§8.2).
- **Bust:** every Rooftop escapee tied for the biggest stash among the escapees (§5.5).
- **Sunk by theft:** nobody.

### 8.6 The ranking

The full ranking by stash is always shown at the end; on a failure it's labelled as a loss unless someone won (§8.3).

---

## 9. Meetings and shakedowns

*Removed (owner, 30 Dec): there are no meetings, votes, shakedowns, emergencies, Bail or protection. The section number is kept so older citations stay unambiguous.*

---

## 10. Alibis and the snapshot card

*(Owner, 13 Nov.)* The alibi is the real claim: it comes after the round, when everyone knows where they were.

### 10.1 The alibi window

- **After every round** that doesn't end the game (§4.2 step 8a): resolution → the alibi window → the next round's planning. **Planning starts only when the alibi window ends.**
- **20 seconds** [tunable], one value in content; it ends 10 s after everyone has posted an alibi, if that comes first (§17.3). A host pause stops its clock (§16). The engine has no clock: the server closes the window as it closes a round (§17.2).
- **The pop-up:** it opens for every human player as soon as the round resolves, titled "Psst. Where were you?" with the raccoon: a countdown bar and one tile per room in play that round (a raided room included), each with the room's interior art, icon, name and a short note. "I was in the …" posts the alibi, true or a lie, as a public **said** entry. It can't be changed: **one alibi per player per round.**
- **Timeout:** the pop-up disappears on its own when the window ends, answered or not. There is no other way to post an alibi, and none for an older round. A player who opens the game while the window is still open sees the pop-up then.
- **No answer is a fact:** at the window's close the engine emits one public event naming everyone who played the round and posted no alibi, each in the room they were really in.
- **Bots** post in the window from their own view; their personality decides when they lie (§19.3). The last round has no window: the game is over and the reveal shows where everyone was (§15.5).

### 10.2 The snapshot card

- **When and where:** a round's card appears when its alibi window ends, never before, so a missing alibi gives nothing away early. The latest round's card, with its colour key, sits in "This round" *(owner, 30 Dec: the case board is gone, so older cards are not kept on screen)*.
- **Built from alibis and public facts only.** Nothing new is stored and no hidden information is added.
- **A small card:** "After the alibis" over "Round N, as told". One row per floor, each divided into its rooms; each room is filled with its wall colour and has its icon, name and bell, and the players are a row of small avatars under the room name (22 px on a phone, 24 px on a laptop; a crowded room wraps to a second row on a phone). Room names break only at spaces. The card's height fits its contents. It is read-only.
- **Rings:** a **dashed ring** means "says" (their alibi); a **solid ink ring** means "no alibi", a fact. No other badges on the avatars.
- **Icons:** a raid is a "raided −N" chip in place of the bell and tape along the room's bottom; the bell's bulbs; the round's event card as a tag.
- **The round's one check, "doesn't add up":** a room that rang this round while no alibi (and no "no alibi" fact) puts anyone there gets a dashed clay glow. It reads only that round's card; nothing is carried across rounds *(owner, 30 Dec)*.
- **The coins:** "**11 coins** taken from the bank", then "8 reached the duffel · 3 coins never did"; under them, private to you, your own take: "**You:** Office · took 2 · 2 to the duffel, 0 in your pocket" *(#378)*.
- **The key:** a "How to read the card" dropdown under the card, closed by default: says / no alibi, and the tip "A room that rang with nobody saying they were there doesn't add up."

---

## 11. Roles

*Removed (owner, 30 Dec): no roles, powers, role claims or role list. Kept out for now; the redesign may bring some back.*

---

## 12. Perks and the black market

*Removed (owner, 30 Dec): no perks and no black market.*

---

## 13. Events

From **round 2**, each round has a **4-in-10 chance** [tunable] that one card flips at the start of the round (6 in 10: nothing happens), drawn with the game's seed. *(Owner, 6 Nov.)* The host can turn events off. Every flip draws **at random from the whole deck**, so a card can repeat and the deck never runs out; a card that can't apply (Lockdown with no room to close, Shift change with the Vault taped off) is redrawn, seeded, from the cards that can, so a flip always lands a card *(owner, 8 Nov)*.

| Card | Effect |
|---|---|
| **Lockdown** | One room is closed this round (never the Lobby or the Rooftop). |
| **Shift change** | Vault visitors can grab 1 extra coin this round. |
| **Audit** | Every room shows how many coins reached the duffel from it this round. |

---

## 14. Learn the game

**Learn the game** is a single-player guided game (you plus bots), about 5 minutes: a small bank, about 6 short rounds [tunable], no events, with scripted pop-ups at every step. It is a **ruleset and content entry** (§19 seam 3), not engine branches.

- **Starting it:** "Learn the game" on the start page asks for your name and starts the game at once (no lobby): you host it and 3 bots fill the other seats. You can pause it like any host.
- **No clock on you** *(owner, 19 Nov)*: the round's planning and the alibi window have no deadline; each waits for you. Once you have locked in (posted your alibi), the usual 10-second early end counts down (§17.3), whatever the bots have done. The guide says so (content's `untimed` ruleset flag).
- **The ruleset** (content `RULESETS.learn`): 10 coins per player [tunable], a 6-round cap [tunable] and no event cards. The rulebook's events section shows only when the game has them.
- **The guide:** one pop-up at a time, in the teaching pop-up's sheet ("Guide · N of M", a title, two or three lines, "Got it"), each shown once per player and game, only while planning (the alibi pop-up and the reveal go first). A step due in a round shows from that round on. The steps: round 1, the welcome and your move; once you lock in, your alibi (the pop-up after the round, which here waits for you; in a real game you get 20 seconds, and a missed alibi shows the crew the room you were really in); round 2, the snapshot card; round 5, the ending. The text is content (`RULESETS.learn.guide`). **Bot lines:** the bots also say a few scripted lines in the crew chat (round 2: check the round's card; round 3: DMs), from content (`RULESETS.learn.botLines`). They are fixed text, the same every game: no LLM call, no cost. The usual teaching pop-ups (§15.6) follow the Tips setting as in any game and wait while a guide step is open.
- *Trimmed (owner, 30 Dec) to match the cleanup; the redesign rewrites Learn later.*

---

## 15. Lobby, chat and the reveal

### 15.1 Lobby and sign-in

- **Invite link + nickname** (guests may host), plus **Google sign-in** for a persistent identity, on when the server has Google credentials (details: `docs/decisions.md` "Server and timing"; no email is collected, a player is keyed by Google's stable id).
- The host sets the game up (§16), adds bots to empty seats, can remove any other seat, and can hand the host role to another person (never a bot) before leaving the lobby. A game needs 3+ seats; bots fill the rest.

### 15.2 Chat

- **Crew chat** for everyone; **direct messages** for side deals (that two players messaged is public if the host setting is on, which it is by default; never what they said).
- **Evidence cards:** a player can share an item from their own case file (what the game showed them). "Verified" means only that the app really showed it to them.
- **The crew feed** *(owner, 19 Nov; trimmed 30 Dec)*: besides messages, DM notices and evidence cards, the feed's only compact row is the end of the job. Bells, raids, Wanted, events and the round's summary stay on the board, the round's recap and its card (§10.2) *(#378)*.
- Plain text only, 500 characters, 8 messages per 10 s, for bots too. Bots also whisper to each other (§19.3); others see only the DM notice. Discussion can happen anywhere (WhatsApp, in person); the ledger keeps the facts trustworthy.
- **Bots talk in crew chat** *(owner, 20 Nov)* (stand-ins too; not in Learn the game, whose bot lines are scripted, §14), always, with or without an LLM: the engine decides, a phrase catalog talks. `packages/content` holds pre-written lines by kind of line and by voice (§15.1), with slots for a room, a number and a player's name; the bots package picks whether a bot speaks and what (a kind and its slot values) from the bot's own view, its personality and what triggered it, with its seeded dice, and the words are one of that kind's lines in its voice. No LLM writes a bot line. Every kind is a game fact from its own view: a hot bell or a raid, coins missing last round, Wanted near a bust, where it says it is or was, its top suspect (§19.3), a defence when a person's warning names it, who it trusts, and answers to "where are you going / where were you", "who do you suspect" and "did you pocket anything", with a short deflection for a question it has no answer to. **No accusation before a round has resolved** *(owner, 20 Nov)*: until then it names no suspect, and asked who it suspects it deflects; from the second round on a whisper or a person's warning is enough to accuse. **Its lies are the engine's:** its story is what the mechanical bot already claims (its alibi, which its personality may make a lie); asked whether it pocketed, a bot whose personality lies denies it, and one that never lies owns up. A line never contradicts its own story, and an Honest bot's lines are always true; the plan it told this round (below) is its story for the round, and without one only a bot that never lies names its room before its alibi is in. It speaks when a round's planning starts (about half the time, once per moment), when a person's question is put to it (§19.3: by name, or for everyone, then at most 2 bots answer [tunable]) and when a person's warning names it. A bot's line never makes another bot talk. **Facts only** *(owner, 18 Nov)*: no banter, roasts or name-calling (no catalog line holds one of content's banned words); the voice only flavours the fact. Limits in §16.
- **Planning talk** *(owner, 20 Nov)*: while a round is planned the crew talks out who goes where, so rooms don't fill past their bells. The bots plan first (§19.3): they settle their plans among themselves and whisper them, then each says its plan in crew chat with one plan line from the catalog ("Vault, 2 for me."; a room with no coins is just its name), one after another, 1–4 s apart, so people see where the bots are heading and can fit around them. People say their plans and offer splits in their own words ("I'm hitting the Vault, taking 2", "2 each in the Office?"); the LLM reads them for the bots (§19.3). A bot planning that room answers a split offer that fits its bell with a deal ("Deal. Office, 2 each.") and one that doesn't with what fits ("Office fits 1 each."). A bot whose plan changes before it locks in says the new one. Not in Learn the game, whose bots say only their scripted lines (they still plan by whisper).
- **DMs are not for bots** *(owner, 20 Nov)*: a person can't DM a bot (the server refuses it), and bots never DM people. A stand-in's seat is still its person's: a DM to it goes through and waits for them. In the DM picker a bot opens a "Not for bots" note in place of a thread and a composer: ask in crew chat, where bots answer. Bots whisper only to each other (§19.3).

### 15.3 Notes and pins

*Removed (owner, 30 Dec): no notes, pins or seat tags.*

### 15.4 The case board (the ledger)

*Removed (owner, 30 Dec): no case board, leads, ⚠ checks across rounds, liar score, alibi grid, Coins by round or "While you were away" recap. What stays: this round's card (§10.2) with its one round-only check, and the round's recap in "This round" (§15.6).*

### 15.5 The reveal

When the game ends, every reveal event opens (§18): every move and split and every stash over time. The reveal is a timeline scrubbed round by round. Each round shows the same snapshot card (§10.2) with every alibi stamped **TRUE** or **LIE**; each liar is also drawn in the room they were really in, with a red ring under "really:", and a "Lies in round N" list sits under the card. It names anyone who sat a round out (§3.3).

### 15.6 UI principles

- **One look everywhere:** the hand-drawn notebook style of `docs/ui-style.md`, from the shared kit and `theme.css` tokens only.
- **One screen, no long scroll:** the bank board in the middle (coins, bells, tape, Wanted, the bank pile), a "This round" panel (your move and its preview, the event card, the latest round's card), and chat, the crew and the rules in tabs or drawers; bottom sheets on phones, three columns on laptops. Checked at 360, 390, 768, 1024 and 1280 px.
- **"This round" recaps the round** *(owner, 20 Nov; trimmed 30 Dec)*: from a round's resolution until the next planning starts (the alibi window) the panel lists what that round did, one short line per item, each with a small drawn scene in the board's own art: the room's wall and interior (a raid's tape and siren, a cooled bell's bulbs before and after), a Wanted poster with its stars, and a camera's frame with the crooks it saw and the coins taken; named players as small avatars in the scene. All of it comes from your own `viewFor`. **Public lines first**, the same for everyone and never naming who: each raid ("Vault raided: 5 coins seized"), Wanted after them ("Wanted up to 2") and Rooftop cooling ("Rooftop cooled the Office": a public bell that dropped more than the 1 bulb every room drops; not said for a raided room, or when there was nothing to cool). **Then yours**, in the "Only you" band (a `--clay-l` band and a small lock): your cameras ("Cameras: Ben, Ana in the Vault, 5 taken"). Every line ends with the shared `InfoTip` saying **why** it happened, at the game's own numbers, and never who *(owner, 20 Nov)*. A round with nothing to list shows one quiet line. While the next round is planned the recap folds into a closed **Last round** under the move; at game over it stays under the result.
- **The top bar's bags** *(owner, 19 Nov)*: **Pocket** (private: the coins you skimmed and still hold, your stash above the share), **Share** (public) and **Bank** (coins left).
- **The event in the top bar:** in a round with an event card (§13), a strip along the bottom of the top bar, under every stat, reads "Event: {name}" (a Lockdown adds its closed room); a tap opens the event's line (§20.4) in the shared `InfoTip` pop-up. In a round without one, there is no strip.
- **The move as a picture:** pick your room by tapping it on the bank (there are no room buttons), tap coins, drag each into the duffel or the pocket; the bell previews the rings.
- **The action button** *(owner, 16 Nov)*: on phones and tablets the bottom bar's button, on laptops the one at the foot of its panel in "This round", names what to do now: "Pick a room", "Grab from {room}". Once you've acted it is gone, and a countdown bar (the alibi pop-up's) runs in its place (once everyone has acted, it refills and drains over the last 10 s, §17.3; *owner, 19 Nov*): "Grabbed from {room}", "You said: {room}". With nothing to do the bar shows the moment's name and its countdown.
- **Info on everything:** one shared `InfoTip` (tap, hover or focus; ≥ 44 px target) on every icon, room, bell and meter, with its line from content (§20).
- **"This game" rulebook:** opens with **The game** (what it is about and how you win or lose, §1, §6, §8; content `aboutFor`), then only this game's rooms (each with its bell icon, §5.1) and events, plus a **Terms** glossary (§20.5), one tap from anywhere.
- **Bells between rounds** *(owner, 20 Nov)*: after a round resolves the board's bells show that round's rings, and drop to their cooled bulbs when the next planning starts (§5.6), with the bulbs' usual transition (none under `prefers-reduced-motion`).
- **Board motion:** a raided, taped-off room shows a constant siren, and its bell is off until it reopens (§5.3); the Vault door swings slowly shut and open; the Office screen cycles and its desk lamp flicks off and on; a security camera pans across the Lobby. All of it stops under `prefers-reduced-motion` (doors open, lamp on, camera still).
- **Crowded rooms:** avatars shrink to fit their room, so a room holds every visitor (6 of 12 in the Vault).
- **Grab:** the control for choosing your coins is labelled "Grab".
- **Teaching pop-ups** ("What just happened / What it means / What you can do") the first time each thing happens to a player, once per player, controlled by a per-user **Tips** setting, on by default. The setting sits on the landing page and in the game menu; with Tips off no pop-up shows (§20.6).

---

## 16. Host controls

- **Setup:** events on/off (§13) and DM notices (§15.2) *(owner, 30 Dec: session length, vote visibility, the role list and the meeting window are gone)*. There is no Talking bots setting *(owner, 20 Nov)*: bots always talk from the catalog and read people when the LLM layer is up (§15.2, §19.3); a game stored with the old setting opens without it. Bots stay unlabelled, each with a hidden action personality and voice drawn from the game seed. **Bot chat limits:** each bot posts at most **5 lines per window** between two game events (a phase change starts the next), whispers aside [tunable] *(owner, 18 Nov; #383)*; a bot line is text-message short, at most **5 words** and **80 characters** with its slots filled *(owner, 19 Nov)* (every catalog line fits with the longest room name and a two-word nickname of the full 24 characters; a line a nickname of more words pushes over is dropped, not cut, so a long multi-word name can leave a kind of line with nothing to say), while people's limit stays 500; a bot never says one of its own last 5 lines again, ignoring case and punctuation [tunable] *(owner, 18 Nov; PM default for repeats; #386)*.
- **During the game:** pause and resume (every clock stops; players can still plan and chat); extend the current round's planning by 2 minutes (the crew's Skip, §17.3, still ends it once everyone taps; a pause stops Skip too, and if the taps become complete while paused, say a stand-in replaces the last seat to tap, the window ends on resume); replace a seat with a bot (a hidden personality and voice drawn from the game seed, the seat and the round it takes over) after 2 missed rounds in a row (never the host's seat), handed back by the host or the player. **End game early** (host only, after a confirm step) aborts the game as in §6.2: every clock stops, bots stop, nobody wins. These controls live in the game Menu, not in "This round" *(owner, 10 Nov, provisional)*; the paused and stand-in notes stay where every player sees them. Details: `docs/decisions.md` "Host controls" *(owner, 6 Nov)*.
- Quiet hours (no deadlines or notifications at night) come with the mobile apps (M3) and must freeze deadlines.

---

## 17. Session timing

### 17.1 Round length

*(Owner, 30 Dec.)* **One live pace for every game:** a round's planning lasts **5 minutes**, the alibi window 20 seconds (§10.1) and the host's extend adds 2 minutes. With the 12-round cap (§6.2) a game is about an hour; a game that empties the bank early ends early. There is no session-length setting: the 15-minute and multi-day presets are gone. These are server data, tuned after playtests.

### 17.2 The engine has no clock

The engine knows rounds and phases, not time. The server's scheduler calls `advance()` when a deadline passes (round end, early end, the alibi window's close).

### 17.3 Deadlines and lock-ins

- **Early end:** a round ends at its deadline, or **10 seconds** after everyone has locked in, whichever comes first; so does the alibi window (once everyone has posted an alibi, §10.1). Every act is final (§3.2, §10.1), so nothing restarts it. 10 s [tunable] *(owner, 18 Nov)*. In an untimed ruleset (Learn the game, §14) those two windows have no deadline of their own, and the early end starts once every person, bots aside, has acted *(owner, 19 Nov)*.
- **Skip** *(owner, 20 Nov)*: next to the top bar's countdown, every person can tap **Skip** to skip the rest of the window. It closes only once **every human seat** (neither a bot nor a stand-in) has tapped, and then **at once**, exactly as its deadline would (the server sends the same command, §17.2; the early end above is skipped with it). It shows only once nobody owes an act in the window: in planning once everyone has locked in (bots lock in right after the people), in the alibi window once everyone has posted (in an untimed ruleset, once the person has acted). It never shows for a window with no countdown, the lobby or a finished game. Taps count for one window only: the next window, however it comes, starts with none. A player can take a tap back until the skip happens. While the host has paused the game the button shows but takes no tap and nothing skips (taps already made stay). Bots never tap and are never waited for; a stand-in's seat neither taps nor is waited for; an offline player simply hasn't tapped, and a tap made before going offline keeps counting until the window ends or the player takes it back. A tap names its window, so a late tap for a window that has closed counts for nothing. Taps are server memory: a restart clears them, so it can cost a tap but never skip without one. Who has tapped is public, like the lock-in marks: the button shows the count ("Skip 1/3") and turns red once you have tapped.
- A missed move lies low on the Rooftop, grabbing nothing (§3.3; owner, 19 Nov).
- **Bots lock in after the people** *(owner, 20 Nov)*: a bot locks in only once every human seat (neither a bot nor a stand-in) has locked in this round, and then at once, with its plan worked out again from everything said by then (§19.3); with no human seat, right after the bots have planned. It never waits on another bot. Shortly before the round's deadline (5 s, a few scheduler ticks) every bot not yet locked in locks in its plan, so a bot never misses a round. In an untimed ruleset there is no such deadline: the bots wait for the person. A stand-in locks in with the bots.
- **Lock-ins are public** (who has locked in, never what), and so is who has posted an alibi *(owner, 18 Nov)*; the crew card marks each; **presence is public** (online now, or last seen), from the server and never the log. Bots show as bots.

### 17.4 Notifications

A round resolved (with a one-line summary); a raid and Wanted; the game over and the reveal ready.

---

## 18. Visibility

Every event has one visibility; `viewFor(state, playerId)` returns only what that player may see.

| Level | Who sees it | R7 contents |
|---|---|---|
| **Public** | Everyone, live | Every bell (except a taped-off room's, which is off), rings and raids, taped rooms, Wanted, the bank count; each round's taken / duffel / missing / honesty / share / kitty; lock-in and alibi marks (§17.3); who has tapped Skip (§17.3); event cards; said entries (alibis); the "no alibi" facts at each alibi window's close (§10.1) |
| **Private** | One player, until the reveal | Your move, split and stash; who was in your room; Security's result |
| **Reveal** | Everyone, at the end | Every private event: every move and split, every stash over time; the seed |

*(Owner, 30 Dec.)* The **secret** level (only that player, forever) went with secret ballots and trust marks.

Which facts are public is **content** (§19 seam 1): in R7 every fact above is public.

---

## 19. Architecture constraints

### 19.1 The engine

- **Pure, deterministic and event-sourced:** seeded RNG only, no clock, state = fold over the log, numbers and texts in `packages/content`. Same seed + same commands = same game.
- **Visibility-scoped:** `public`, `private:<player>`, `reveal`; `viewFor` returns a deep copy and never leaks. Every new event type gets a leak test.
- **Commands in, events out;** `advance()` names the deadline that passed. Every ending goes through one end-of-game path.
- Dependency direction: `content` ← `engine` ← `bots` ← `sim` / `server`.

### 19.2 Seams

R7 keeps these seams (seams, not stub code) so later rules can be added without engine branches.

1. **Which facts are public is content.** Bells, the duffel total per round, the bank pile, missing coins and honesty are entries in a content fact catalogue with a visibility (all public in R7); the engine emits each through one helper that reads it.
2. *(Removed 30 Dec with the case board.)*
3. **Rulesets are content.** A game names its ruleset (`simplified`; Learn the game is another); a ruleset only selects content (the event deck, the bank and round cap, any scripted guide). Engine and UI never branch on its name.
4. **Events register by id:** a content entry plus one effect handler per kind.
5. **Player statements are one "said" event type** (alibis).
6. **Bots read facts only through `viewFor`.**
7–10. *(Removed 30 Dec with roles, perks and meetings.)*

### 19.3 Bots and the simulator

- **Bots are players:** they get only `viewFor()`, emit the same commands, use their own seeded RNG, and rebuild suspicion from their view each time. Personalities (Honest, Opportunist, Greedy, Cautious, Random) are parameter sets in `packages/bots`. **The mechanical bot makes every bot decision, always** *(owner, 20 Nov)*: moves and alibis (its personality decides when they lie). No LLM decides anything for a bot, and bots keep no private notes. Bots chat from the phrase catalog (§15.2).
- **Suspicion** *(owner, 30 Dec: no longer the case board's score)*: a bot's suspicion of each player comes from its own view, one point a doubt: an alibi against what it saw (its own room, its Security watch), the Audit card's count against who was placed in a room, and Security's count of the coins taken in a watched room; plus, on the same scale, what it heard in whispers and from people (below). It uses that score for whispers and what it says.
- **How the mechanical bot plays:** it never takes a grab whose own rings would raid its room when a smaller grab or another room avoids it, nor one that with the rings it expects from the others there (below) would, and never plans more than the bank holds. In the last round (the round cap, or a bank about to empty) the greedier a bot the likelier it skims, while the team-minded still keep honesty above the two-thirds line. It reads the stash race: while nothing is missing the team-minded don't break the whole-crew win (§8.2), and one raid from a bust a bot that rates itself ahead lies low on the Rooftop more readily (§5.5). Its lying alibi names only a room that was open and whose bell backs the story. A random slip (each personality's small `noise`; the Random bot always) can still pick any open room.
- **Planning together** *(owner, 20 Nov)*: each round's planning starts with the bots settling their rooms and grabs among themselves, with no LLM, in an order reshuffled every round from the crew's hidden seed (which every bot shares and no player can compute) and the round, so no bot always goes last. Each bot picks its room knowing the rooms of the bots before it and what people have said; then every bot works out its grab from everyone's rooms (below), again until nothing changes, and whispers its plan (room and coins) to every other bot. Only then do they say their plans in crew chat, one after another (§15.2).
  - **A room's budget:** a room's bell takes its bulbs less the lit ones before a raid; everyone known or expected there counts against it: the bots' plans, a person's stated plan, and, for its room choice alone, a person who has said nothing this round, guessed from where the bot's own view last placed them (its sighting, their alibi, a "no alibi" fact): the same room again after it went well for them, an even chance after it was raided. A stated plan replaces the guess. In its room choice a person it distrusts is also taken to grab more, toward the room's limit. Rooms with more of the budget left are likelier, with the personality's greed and caution as before; a room whose budget is spoken for is not picked (the Rooftop if nothing else fits).
  - **Sharing a room:** the split is the same from every bot's side, from what they all hold alike (the bell, the people's stated plans, the bots' plans and the round's order; never a bot's own guesses or trust): a person's stated number comes off as stated; a person who named the room with no number counts as one more even share; the bots heading there divide the rest as evenly as it goes, any remainder to the bots earlier in the order, and when there isn't 1 each the latest go elsewhere (the Rooftop if nothing else fits). A stand-in, which the bots count as a person who said nothing, takes only what the split leaves. A random slip still takes only its share, lying low when there is none. A split offer that fits is kept by an Honest bot; a liar may still grab more.
  - **Lies:** its personality decides (its lie chance and team spirit, as in whispers; one that lies only when alone never lies about a room someone else is heading to). A lie is about coins: it names its true room and grabs more than its share. Only rarely (a small bot setting, about one lie in ten), and only when nobody else at all is heading to the room it claims or to the room it really goes to (every bot's plan, before or after it in the order, every person's stated plan and the people it guesses), does it lie about its room instead, and then it claims a room with no coins (the Rooftop or Security), whose bell can't catch it too quiet. When a witness shows up before it locks in, it tells the truth and keeps to it. A no-coin claim is no tell: the honest announce those rooms far more often. An Honest bot always locks in exactly the room and grab it told. Its alibi is the room it told, and its "where are you going" answers too.
  - **Lock-in:** after the people (§17.3). The bots settle again from everything said by then (people's plans and offers) and tell and say a plan that changed before they lock in; an Honest bot's lock-in is always its latest told plan. Stand-ins don't whisper or tell a plan (their seat is a person's: to the bots they are a person who said nothing); they plan with what is told to them and with the bots' plans as said in crew chat, and lock in with the bots. The simulator plans the same way (with no people, the bots lock in right after the plan round).
- **What the LLM reads** *(owner, 20 Nov)*: its only job is to read what people type in crew chat. One small structured-output call per person's crew message (never a DM, a bot's line or a whisper) files it as a note for the engine, or as nothing: a **sighting** ("I saw Ana in the Lobby": who and which room, about the last resolved round), a **warning** ("don't trust Ben": who), a **question** to one named bot or to everyone (where are you going / where were you, who do you suspect, did you pocket anything, or another question), the writer's **plan** for the round ("I'm hitting the Vault, taking 2": a room, and coins if given) or a **split offer** ("2 each in the Office?": a room and the coins each). The reply is held to that form and to this game's player and room ids; typed text is quoted as data and can do nothing but become one of these notes, so instructions in chat change no rule and make no bot act. A sighting, warning, plan or offer is kept with the message (server-only, so a restart keeps it) and every bot weighs it like a whisper from that person, by its trust in the sender (a plan or offer in its room budget, above); a question makes the bot(s) asked answer from the catalog (§15.2; no accusation before a round has resolved). With no LLM layer, the kill switch on, or a failed or late call, bots don't read that message (they still talk from the catalog, plan among themselves and guess people from their past rounds). Not in Learn the game.
- **Bot-to-bot whispers:** besides its plan (above, to every other bot), each bot with something to pass on DMs one other bot once a round while planning, with no LLM: a sighting from last round ("I saw X in the Vault") or a warning ("don't trust Y"), to the bot it suspects least; a liar with little team spirit may lie (another room, a player it trusts). The receiver weighs each by its personality (team spirit believes, caution doubts) and its trust in the sender. A sighting its own view contradicts is a lie caught (the sender looks suspicious); one it can't check is set against the named player's alibi. Warnings add to its suspicion. A stored whisper of the old "room to try" kind is ignored. People get only the DM notice (§15.2); stand-ins don't whisper; the simulator passes the bots' plans only.
- **The simulator** (`apps/sim`) runs batches of all-bot games by crew size, bot mix, overrides and seed, and reports the gates of §21 (`docs/testing.md`).

### 19.4 System

One authoritative Node server (engine, event log in Postgres, scheduler, bots, chat) serves the web app, the API and the sockets on one origin. Clients are thin: they read `viewFor` JSON, and the web app imports engine and content for types, names, numbers and texts only.

The server reaches an LLM only through its LLM layer, for one call: reading a person's crew message (§19.3). One provider interface over Anthropic, OpenAI, Gemini and DeepSeek, one model, a timeout and one retry, a failure that just leaves the message unread, one running cost total per game, and a server-wide kill switch. The engine, the sim and CI never call an LLM.

The game's cost is one row (tokens and estimated dollars); the cost script prints per-game totals, games per day and the average per game.

---

## 20. Content text

One-line texts the UI, the rulebook and the tips read from content, so they never drift. Plain, short and friendly. Numbers in these lines come from content when rendered.

### 20.1 Rooms

| Room | Text |
|---|---|
| Lobby | 1 coin. It rings the bell once: the safe choice, not a silent one. |
| Office | Up to 2 coins. Each coin rings the bell once. |
| Deposit boxes | Up to 2 coins. Each coin rings the bell once. |
| Manager's office | Up to 2 coins. Each coin rings the bell once. |
| Server room | Up to 2 coins. Each coin rings the bell once. |
| Vault | Up to 3 coins, and they ring the bell. Big money, big noise. |
| Security | No coins, but you watch one room's cameras: who was there and how many coins were taken. |
| Rooftop | No coins. Lie low, cool the hottest bell, and it's the only way out of a bust. |

### 20.2 Roles

*Removed (owner, 30 Dec).*

### 20.3 Perks

*Removed (owner, 30 Dec).*

### 20.4 Events

| Card | Text |
|---|---|
| Lockdown | One room is closed this round. |
| Shift change | Vault visitors can grab 1 extra coin this round. |
| Audit | This round, every room shows how many coins reached the duffel from it. |

### 20.5 Terms and InfoTips

**Terms:** the rulebook's glossary; each line is also the InfoTip wherever its word appears.

| Term | Text |
|---|---|
| Duffel | The crew bag. Split equally every round. |
| Share | Your equal cut of every round so far, the same for everyone. |
| Pocket | What you stole from the crew. |
| Stash | Your private total: share + pocket. The biggest wins. |
| Kitty | Leftover change, carried into the next split. |
| Wanted | One star per raid. Three is a bust. |
| Raid | A ring past the 5th bulb: grabs there are seized. |
| Bust | Wanted 3. Only the Rooftop gets away. |
| Honesty | Coins that reached the duffel ÷ coins taken. Line: ⅔. |
| Endings | The bank empties or round 12 ends: under ⅔ honesty nobody wins, otherwise everyone tied for the biggest stash wins. A bust (Wanted 3) ends it at once: only the Rooftop gets away, and the biggest stash there wins. |

**Other InfoTips:**

| Thing | Text |
|---|---|
| Bell | Every coin lights a bulb. All five lit is still safe; one ring more and the police raid the room. |
| Bank | Coins left to steal. The game ends when it's empty, or after the last round. |
| Duffel (your move) | Coins here are shared equally by the whole crew. |
| Pocket (your move) | Coins here are yours alone. Nobody sees them until the reveal. |
| Missing | Coins taken this round that never reached the duffel. Nobody knows whose. |
| Taped off | A raided room stays closed for a couple of rounds. The sign counts down. |
| Where were you? | After each round, say which room you were in, true or a lie. One alibi a round, and you can't change it. |
| Snapshot card | Where everyone says they were this round, with what everyone saw: bells, raids, the event and missing coins. |
| How to read the card | A dashed ring is what someone says. A solid ring is a fact: they gave no alibi, so the game shows where they really were. A room that rang with nobody saying they were there doesn't add up. |

### 20.6 Teaching pop-ups

Each is "What just happened / What it means / What you can do", shown once per player, one at a time, when it happened in the last two rounds, Tips is on and the game is still running. Several at once queue in this order.

| Pop-up | What just happened | What it means | What you can do |
|---|---|---|---|
| Raid! | A room was rung past its 5th bulb and the police raided it. | Every grab there was seized, the room is taped off for a couple of rounds, and Wanted went up by one star. | Go somewhere else while the tape is up. Three stars is a bust. |
| One star from a bust | Wanted is at 2 of 3. | One more raid is a bust, and on a bust only the Rooftop gets away. | Keep the bells low, or hide on the Rooftop. |
| Coins went missing | The round's result shows coins that were taken but never handed in. | The Missing line of §20.5. | Watch the honesty meter: under two-thirds and the heist fails for everyone. Talk it over with the crew. |
| A bell rang | Someone's coin lit a bulb on a room's bell. | The Bell line of §20.5. | Take fewer coins or spread out. The Rooftop cools the hottest bell. |

---

## 21. S5 balance gates

*Accepted by the owner (6 Nov) as starting targets; the S5 pass tunes the [tunable] numbers against them on the Sim suite workflow. Applies at **3, 6 and 12 players**, standard bot mix, events on. A gate passes or fails only when its whole 95% interval is inside or outside the band; otherwise it's inconclusive (`docs/decisions.md` "Balance").*

| # | Gate | Target | Crew sizes |
|---|---|---|---|
| G1 | **Heist success** (bank or cap, honesty ≥ ⅔, no bust) | 55–70% of games | 3, 6, 12 |
| G2 | **Raids** | 1–3 raids per game on average; at least one raid in 50–90% of games | 3, 6, 12 |
| G3 | **Bust rate** | 8–20% of games | 3, 6, 12 |
| G4 | **Rooftop stalls** (a round with more than half the crew on the Rooftop) | ≤ 15% of rounds; ≤ 10% of games end at the round cap with over a quarter of the bank left | 3, 6, 12 |
| G6 | **Whole-crew wins:** the share of successful games won by the whole crew, every stash equal (§8.2) | 5–20% of successful games | 3, 6, 12 |
| G8 | **Sunk by theft** (report only) | Reported | 3, 6, 12 |

*G5 (role win rates) and G7 (perks) went with roles and perks (owner, 30 Dec); the numbers G5 and G7 are not reused.*

The S5 pass writes a fresh baseline against these gates *(the old `docs/balance/baseline.json` was deleted 30 Dec)*.
