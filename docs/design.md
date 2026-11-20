# Skimjob — Game Design (R7 rules spec)

*The single rules spec for R7 Simplified, frozen in step S1 (4 Nov 2026) from the owner-approved plan (`docs/simplified.md` Part A, with the owner's 4, 6 and 7 Nov decisions). The plan and its run method stay in `simplified.md`; the reasons behind each choice are in `docs/decisions.md`. Numbers marked **[tunable]** are starting values for the simulator; the content package (`packages/content`) holds them, and the S5 balance pass (§21) sets them. Calls marked *provisional* are PM or builder readings for the owner to confirm. Tests cite sections as `// design §5.3`.*

---

## 1. Overview

**Pitch:** *Steal from your crew — just don't sink the job.*

Skimjob is a social deduction heist game for groups of friends, in a browser (and later an Android/iOS app). A crew robs one bank together over a session the host sets, from 15 minutes to a week. Each round every player secretly picks a room, grabs coins there (more coins ring more of the room's alarm bell) and drags each coin into the **crew duffel** or **their own pocket**. The duffel is split equally among everyone; the pocket is yours alone. If too much goes missing the heist fails and nobody wins; otherwise the biggest stash wins (every tie for it too), or the whole crew together if every stash is equal.

- **Players:** 3–12; bots fill empty seats. Best at 4–8.
- **Session length:** set by the host, 15 minutes to 1 week (§17). The rules are the same at every length; only the pace changes.
- **Platforms:** the responsive web app is the launch product; native apps come later as thin clients of the same server. A player can switch devices mid-game.

### 1.1 Design principle

No role is good or evil, and nothing pays anyone to be nice. Every player faces the same temptation: hand in or pocket. The players' own attitude makes a crew honest or greedy, and the crew's attitude decides how well everyone does. Roles are tools that can be used either way; perks are for the buyer's own benefit.

### 1.2 Pillars

1. **One simple choice a round:** a room, some coins, two bags.
2. **Everything visible is a thing:** coins, bells, a bank pile, three stars, a meter. No hidden formulas.
3. **Discussion is the game.** The app supplies the facts; the arguing happens in chat, WhatsApp or in person.
4. **Async-first.** A week-long game needs about 15 minutes a day; only meetings ask people to be online together.
5. **Nobody sits out.** No player is eliminated; getting caught costs coins, never the seat.
6. **A big reveal at the end** replays who really did what.

---

## 2. Words

| Word | Meaning |
|---|---|
| **Coin** | The only loot. Every coin comes out of the bank. |
| **Bank** | The fixed pile of coins the crew is robbing (§6). |
| **Grab** | The coins a player takes in their room this round. |
| **Duffel** | The crew bag being split: this round's hand-ins, the kitty, and any coins set aside for this split. Split equally every round (§7). |
| **Set aside** | Coins returned by a shakedown or the Priest wait in the duffel for the **next** split, never one already under way (§7.1). |
| **Share** | Your equal cut of every split so far (the fair share): the same for everyone, and public. One round's split gives each player **this round's cut**. |
| **Pocket** | Coins a player skimmed: theirs alone. |
| **Stash** | A player's private total: share + pocket − coins taken back − perks bought (§7.6). The biggest stash wins. |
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
| **Meeting** | A vote on a shakedown: regular, police briefing or emergency (§9). |
| **Shakedown** | Opening one player's stash and setting what's above the share aside for the next split (§9.6). |
| **Protected** | A player a shakedown passed against: no shakedown can target them again until the next regular meeting (§9.7). |
| **Alibi** | Where a player says they were in a round, true or a lie, posted in the round's alibi window (§10). |
| **Snapshot card** | A small picture of the bank for one round: where everyone says they were, with the round's public facts (§10.2). |
| **Lead** | One case-board entry that combines the facts about one thing in one round (§15.4). |
| **Emergency pool** | The crew's shared emergency meetings: 1 for 3–6 players, 2 for 7–12 [tunable] (§9.3). |
| **Perk** | A single-use item from the black market, paid in coins from your stash (§12). |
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
4. Optionally **use your role's power** (§11) and **one perk** (§12).
5. **Lock in.** A move is final once locked in: its room, coin split, camera room and any power picked with it can't be changed *(owner, 16 Nov)*. Until then you change room by tapping another room on the bank.

- **A short bank** *(owner, 6 Nov)*: when the bank can't cover every grab, coins are handed out one at a time, round-robin, from a seeded random seat, until the bank is empty. A grab that is cut loses its pocket-bound coins first, then its duffel-bound ones. Rings count the coins actually grabbed. When the **maximum** possible grabs (every player's highest grab, from public information) add up to more than the bank holds, the preview says "the bank may run short this round".
- A move in a coin room asks for at least 1 coin (a short bank can still leave it with 0, as above).
- **No room has a visitor limit,** the Rooftop included: a limit would reveal secret moves ("the Office is full") and reward whoever locks in first.

### 3.3 Missed move

A player who hasn't locked in when the round's deadline passes **lies low on the Rooftop**: no coins, no rings; like anyone there they cool the hottest bell (§5.6) and escape a bust (§5.5) *(owner, 19 Nov; was the Lobby, 1 coin, handed in)*. A missed move never shows as locked in *(owner, 6 Nov)*. (The engine keeps the rule that a missed move sits the round out if the missed-move room is ever taped off; the Rooftop never is, §5.5.)

### 3.4 Who you see

After the round, each player learns **who else was in their room** (none in a blacked-out room, §11, §12). Security shows who was in one chosen room and how many coins were taken there, every visitor's grab together, pocketed and seized coins too: an Audit (§13) of one room, counting the whole take *(owner, 19 Nov)*. A blacked-out room's cameras are offline: no names, no count. These results are private to the player.

---

## 4. A round

### 4.1 Phases

**Round start** (event card, §13; power-cut announcements) → **Planning** (moves, powers, perks, chat; until 10 s after everyone has locked in, or the deadline, §17.3) → **Resolution** (§4.2) → the **alibi window** (§10.1) → a meeting if one is due (§9) → the **result window**, when an emergency can be called (§9.3) → the next round, or the end (§6.2).

### 4.2 End-of-round order *(owner, 4 Nov)*

1. **Moves resolve:** grabs come out of the bank; powers and perks that act this round apply (Locksmith, Soft shoes, Hacker, Mole's ring, Plant evidence…).
2. **Rings light bulbs:** each ring lights one bulb in its room (§5.2).
3. **Raid check:** every room rung past its 5th bulb (a 6th ring) is raided *(owner, 19 Nov)*: its visitors' grabs are seized, the room is taped off for 2 rounds, and Wanted goes up 1 star per raided room (§5.3).
4. **Bust check:** if Wanted is 3 or more (two raids in one round can jump it), the game ends at once (§5.5); that round's duffel is **not** split.
5. **Split** (only if no bust): first the Priest's absolve resolves (§11.1; its coins are set aside for the next split, not this one), then the duffel is split equally; the leftover change is the kitty (§7.2).
6. **Cooling:** every room turns off 1 bulb, then each Rooftop player cools the hottest room by 1 more (§5.6).
7. **Information goes out:** who was in your room, Security and power results, the round summary (taken, duffel, missing, honesty, share), raids and Wanted.
8. **End check:** bank empty or round cap reached (§6.2). If the game ends, nothing below runs.
8a. **Alibi window** (only if the game goes on, §10.1): every player may post one alibi for the round; at its close, everyone without one is shown in their real room as a fact, and the round's snapshot card appears. Planning, a meeting and the result window wait for it.
9. **Meeting check** (only if the game goes on): a police briefing after a raid; a regular meeting when the bank passes a third (§9.1).
10. **Result window** (only if the game goes on, after any meeting from step 9 closes): any player may spend an emergency from the crew's pool (§9.3) before the next round's planning starts.

Raids come before cooling, so the Rooftop can't save a room in the same round, and the bell preview stays exact (unless the bank runs short, §3.2).

---

## 5. Bells, raids, Wanted and the bust

### 5.1 Bells

Every room has an **alarm bell with 5 bulbs** [tunable]. All 5 lit is still safe; a ring past them raids the room (§5.3) *(owner, 19 Nov)*. Every bell is **public**, always, with two exceptions: a room the Hacker hides this round (§11) shows "?" to everyone else, and a taped-off room's bell is off (§5.3).

The Rooftop and Security have no coins and never ring, so they show **no bulbs** *(owner, 19 Nov)*: on the board (and the round's card) the Rooftop shows a **bulb with a down arrow** (it cools the hottest bell, §5.6) and Security a **crossed-out bulb** (it never rings). The "This game" rulebook's Rooms list shows each room's icon between its name and its info icon: a plain **bell** for a room that rings, and those two for the Rooftop and Security.

### 5.2 Rings

- Each ring lights one bulb in that room; rings from everyone in the room add up.
- Ring counts per coin come from the room's noise (§3.1). The Locksmith's grab rings one time fewer in all, never below 0: the first coin is silent and the rest ring as usual, so only a 1-coin grab is silent *(owner, 20 Nov; was one fewer per coin, every grab silent)*. Soft shoes ring nothing. The Mole adds one ring to any room except the Rooftop, Security (no bell, §5.1) or a taped-off room (§11.1).
- **Preview:** while planning, the bell shows the bulbs your own grab would add. Other players' rings are unknown until the round resolves.

### 5.3 Raids

When a room is **rung past its 5th bulb** (a 6th ring, the bell showing all 5 lit) *(owner, 19 Nov)*:
- everyone inside **loses that round's grab**: the police seize it and it leaves the game. Seizure happens **before** the split, so seized coins are never handed in or pocketed;
- the room is **taped off for 2 rounds** [tunable] ("CLOSED 2" counting down): nobody can pick it, and its bell resets to 0 *(owner, 6 Nov)*. While taped off, its bell is **off**: not shown, and nothing can ring it (no grabs; the Mole and the Hacker can't target it). It reappears at 0 when the room reopens, also when the Fixer reopens it early;
- **Wanted goes up 1 star**;
- a **police briefing** is called (§9.2).

### 5.4 Wanted

Three sheriff stars at the top of the screen, public. Wanted never goes down *(owner, 6 Nov: nothing in R7 lowers it)*.

### 5.5 The bust and the Rooftop escape

- **Wanted 3 stars or more** [tunable] is a **bust**: the heist ends at once, before that round's split.
- Only the players **on the Rooftop that round escape**; everyone else is arrested and loses everything.
- **The biggest stash among the escapees wins** (every escapee tied for it), whatever their role (the Mole and Fixer included). Escapees keep only the stash they already had. If nobody was on the Rooftop, nobody wins.
- **What is lost** *(owner, 6 Nov)*: the arrested players' stashes, that round's unsplit duffel and pockets, and the kitty leave the game ("lost in the bust"). The ranking and the reveal still show every stash.
- The Rooftop can't be raided: nothing grabs coins there, and the Mole can't ring it, so a bust always has an escape *(owner, 6 Nov)*.
- So at Wanted 2 every player weighs "keep grabbing, or go up and wait?"

### 5.6 Cooling

At the end of every round, after the split:
1. every room turns off 1 bulb (never below 0);
2. then **each player on the Rooftop automatically cools the hottest room by 1 more bulb**, one after another, each time the room that is hottest at that moment. Ties are broken with the game's seeded randomness. Nobody chooses the room.

Cooling still happens at the end of the round (§4.2 step 6), but the board shows it when the next round's planning starts: from the round's resolution until then (the alibi window, any meeting, the result window; at game over, for good) each bell shows the bulbs that round's rings left it with *(owner, 20 Nov)*. The one exception is a bell the Hacker hid: the Hacker sees its real count after cooling (the only real count its view carries), while everyone else sees "?" (§11.1).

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

There are no acts, checkpoints or targets. A game that empties the bank early simply ends early. No meeting is held after the last round *(owner, 6 Nov: the end checks run straight after the round)*.

### 6.3 The getaway car

At the end, the kitty and any unsplit duffel pay for the getaway car and leave the game.

---

## 7. Equal shares, the kitty and honesty

### 7.1 The duffel

Each round the **duffel** holds everything handed in that round, plus the kitty, plus the coins **set aside** for this split: those returned by shakedowns and the Priest since the last split. Coins returned during this round's split step (a Priest's absolve) are set aside for the next split.

### 7.2 Split and kitty

The duffel is **split equally among all players**. The leftover change that doesn't divide evenly is the **kitty**, carried into the next split. On a bust there is no split for that round (§4.2).

### 7.3 Share

Each player's equal cut of every split so far (the fair share): the same for everyone, public, shown with every round summary. One round's split adds **this round's cut** to it.

### 7.4 Missing

Each round the summary shows coins taken from the bank, the duffel split, and **"N coins went missing"**, never who.
*Confirmed (owner, 6 Nov):* N = coins taken that round (excluding seized coins) − coins handed in that round, never negative.

### 7.5 Honesty *(owner, 4 Nov)*

- **Honesty = coins that reached the duffel ÷ coins taken from the bank**, over the whole game, shown as a meter against the **two-thirds line**.
- **A coin counts once,** when it first reaches the duffel: handed in, or recovered by a shakedown or the Priest. Coins carried in the kitty or re-split never count again.
- **Seized coins count neither as taken nor as missing.**
- Before any coin has been taken, the meter reads full *(owner, 6 Nov)*.

### 7.6 Stashes

Stashes are **private** (open only in a shakedown and at the reveal).

**Stash = share received + coins pocketed − coins taken back by shakedowns and the Priest − coins spent on perks.**

Seized coins were never pocketed or handed in, so raids subtract nothing.

### 7.7 Conservation

At every point: bank left + the duffel (coins waiting to be split, the kitty and set-aside coins included) + every stash + seized + spent on perks + getaway car + lost in a bust (§5.5) = starting bank. The engine tests this as a property.

---

## 8. Winning

### 8.1 Success

The heist **succeeds** when the game ends by the bank or the round cap, **honesty is at or above two-thirds**, and there was no bust. Then **the biggest stash wins**: every player tied for it wins (§8.5).

### 8.2 The whole crew wins together

*(Owner, 6 Nov.)* If the heist succeeds and **every stash is equal**, **the whole crew wins together** (everyone is tied for the biggest stash, §8.5). An honest player who bought a perk ends lower and doesn't win.

### 8.3 Bust

Only Rooftop players escape; the biggest stash among them wins (every escapee tied for it, §8.5); nobody on the Rooftop means nobody wins (§5.5).

### 8.4 Sunk by theft

If honesty is **below two-thirds** at the end (bank or round cap), the heist fails: **nobody wins, except the Mole or the Fixer, if one of them holds (or ties for) the biggest stash of all players** (§8.5; §11, their handlers).

### 8.5 Ties

*(Owner, 6 Nov.)* **Everyone tied at the top wins.** There is no tie-break, and a game can have any number of winners.

**Who can win, by ending** (owner rules, §8.1–§8.4):
- **Success:** every player tied for the biggest stash of all players; the whole crew when every stash is equal (§8.2).
- **Bust:** every Rooftop escapee tied for the biggest stash among the escapees, any role (§5.5).
- **Sunk by theft:** every Mole or Fixer holder (each copy under its own handler, §11.3) who holds or ties for the biggest stash of **all** players. A tie with a player who can't win still goes to the Mole or Fixer holders in it. Otherwise nobody.

### 8.6 The ranking

The full ranking by stash is always shown at the end; on a failure it's labelled as a loss unless someone won (§8.3, §8.4).

---

## 9. Meetings and shakedowns

### 9.1 Regular meetings

A regular meeting is held **each time a third of the bank is gone** (after the round in which the bank first drops to two-thirds or below, then to one-third or below, of its start). Only regular meetings **recharge "once between meetings" powers**. If one round crosses both thirds, one regular meeting is held *(owner, 6 Nov)*.

### 9.2 Police briefings

A **police briefing** follows every raid, after that round's resolution. It votes like any meeting but **recharges nothing**. A round with two raids calls one briefing *(owner, 6 Nov)*. If a regular meeting and a briefing fall due after the same round, one meeting is held and it counts as regular *(owner, 6 Nov)*.

### 9.3 Emergency meetings

*(Owner, 6 Nov.)* The crew shares an **emergency pool**: **1** emergency meeting per game for 3–6 players, **2** for 7–12 [tunable, in content by crew size]. It replaces any per-player allowance.
- **Any player** may spend one from the pool, but only in the **result window**: after a round's result is shown (§4.2 step 7, and after any meeting held for that round) and before the next round's planning starts. Not during planning, a meeting or after the last round.
- The emergency opens after a **notice** so players can get online: a server value per preset [tunable], not a host setting *(owner, 6 Nov)*. It recharges nothing, and nothing refills the pool.
- A call **can't be withdrawn**, and the emergency stays spent even if nobody votes or the vote passes nobody *(owner, 6 Nov)*.
- **The caller is named** on the public ledger ("B called an emergency meeting"), like a vote, and the pool's count left is public *(owner, 6 Nov: a public act that spends a shared resource, so the crew can weigh it)*.
- *(Owner, 6 Nov.)* The result window lasts a short time per preset [tunable] and is skipped when the pool is empty; only one emergency can be called per window. No round clock runs during it: the next round's deadline starts when the window closes (or when the called meeting closes).

### 9.4 Scheduling and pausing

- Rounds **pause** while a meeting is open (or waiting to open), so nothing resolves mid-vote; only one meeting is open at a time. A meeting stays open through a Bail choice (§9.6).
- In sessions of **3 hours or less**, meetings open automatically for the preset's window (§17.1). In longer ones any player can propose a slot (at most 64 characters); it locks once **more than half of the human seats** back it (the proposer counts; bots' backing doesn't count toward this lock, though bots vote like any player, §9.5). Bots only back proposals, never propose. If nobody locks a slot, the server picks one. With no humans (simulator), a majority of the crew locks it.
- **Window length:** fixed by the preset in automatic presets; in scheduled presets the host picks it within the preset's range (§17.1).

### 9.5 Voting

- Each player votes to shake down one other player, or to skip. You can't vote for yourself or for a **protected** player (§9.7). A vote is final once cast *(owner, 16 Nov)*. Once everyone has voted, the window ends 10 s later unless it ends sooner (§17.3); that everyone has voted is public in every mode, through the countdown *(owner, 18 Nov)*.
- **The most votes wins** *(owner, 19 Nov; was half the crew voting and more than half of the votes cast)*: Skip is one of the options, and the player (or Skip) with the most votes **alone** carries it, however few voted (no quorum). A **tie for the most** (two players, or a player and Skip), or no votes at all, shakes nobody down. A skip counts as a vote cast; the Smooth Talker's ballot, a skip included, counts twice. Bots are players and their votes count like anyone's. The tally shown counts one per ballot *(owner, 6 Nov)*.
- **Sealed votes:** a player can leave a vote in advance; it counts in the next meeting that opens and is then used up. It is final: it can't be sealed again before it's used, and once sealed it is your vote in that meeting, so you can't vote live there *(owner, 16 Nov)*. A sealed vote naming a player who is protected when the meeting opens counts as a skip *(owner, 6 Nov)*.
- **Who has voted** is public in every mode (a sealed vote shows as soon as the meeting opens); only what each ballot says follows the setting *(owner, 18 Nov)*.
- **Vote visibility** is a host setting: *Hidden then revealed* (default: secret while voting, in the ledger afterwards), *Open* (live), or *Secret* (only the tally, ever; the one exception is the **Check ballot** perk, §12).
- Meeting motions register by id (the shakedown is R7's only motion; §19 seam 10).

### 9.6 Shakedown result

- The target's stash is opened and compared with their share. **Whatever is above the share** (the pocketed coins still held) is **set aside** in the duffel for the next split; it counts toward honesty when it lands (§7.5).
- **Coins already spent on perks are gone and are not taken.**
- A target at or below the share is **clean**, and nothing happens.
- The result is public: the target, their stash and how much went back.
- **Bail is a choice** *(owner, 6 Nov)*: when a shakedown passes against a player holding Bail (§12), **before the stash opens** the holder privately chooses, once (the answer is final; no answer means don't use it) *(owner, 16 Nov)*:
  - **use Bail:** the shakedown falls through, the stash stays closed, the public ledger says only "a shakedown fell through", and the Bail is spent;
  - **don't use it:** the stash opens as normal and the Bail is kept.
  
  The choice window is short [tunable]; no answer means don't use. Bots decide by their policy (§19.3). The choice is private (it opens at the reveal); only "a shakedown fell through" is public.
- No player is ever eliminated.

### 9.7 Shakedown protection

*(Owner, 6 Nov.)* Once a shakedown **passes** against a player, bailed or not, that player is **protected**: no further shakedown can target them until the **next regular meeting** (§9.1) opens, where they can be voted on again. Police briefings and emergency meetings don't lift it. The protection is public, shown on the player's seat and in the ledger ("protected until the next regular meeting"). It limits only shakedowns: the Priest's absolve (§11.1) still works. A player protected after the last regular meeting (once the bank is at or below one-third) stays protected for the rest of the game.

---

## 10. Alibis, the snapshot card and trust marks

*(Owner, 13 Nov.)* The alibi is the real claim: it comes after the round, when everyone knows where they were.

### 10.1 The alibi window

- **After every round** that doesn't end the game (§4.2 step 8a): resolution → the alibi window → the meeting the round called, the result window or the next round's planning. **Planning starts only when the alibi window ends.**
- **20 seconds in every preset** [tunable], one value in content; it ends 10 s after everyone has posted an alibi, if that comes first (§17.3). A host pause stops its clock; extending the round also works on it (§16). The engine has no clock: the server closes the window as it closes a round (§17.2).
- **The pop-up:** it opens for every human player as soon as the round resolves, titled "Psst. Where were you?" with the raccoon: a countdown bar and one tile per room in play that round (a raided room included), each with the room's interior art, icon, name and a short note. "I was in the …" posts the alibi, true or a lie, as a public **said** entry. It can't be changed: **one alibi per player per round.**
- **Timeout:** the pop-up disappears on its own when the window ends, answered or not. There is no other way to post an alibi, and none for an older round. A player who opens the game while the window is still open sees the pop-up then.
- **No answer is a fact:** at the window's close the engine emits one public event naming everyone who played the round and posted no alibi, each in the room they were really in. A player who sat the round out (§3.3) was in no room, so has none.
- **Bots** post in the window from their own view; their personality decides when they lie (§19.3). The last round has no window: the game is over and the reveal shows where everyone was (§15.5).

### 10.2 The snapshot card

- **When and where:** a round's card appears when its alibi window ends, never before, so a missing alibi gives nothing away early. Every round's card is in the case board (§15.4). The latest round's card, with its colour key, is also in "This round" while a meeting vote is open and while the crew decides a passed shakedown, and only then *(owner, 16 Nov)*.
- **Built from alibis and public facts only.** Nothing new is stored and no hidden information is added.
- **A small card:** "After the alibis" over "Round N, as told" (the case board: "Round N"). One row per floor, each divided into its rooms; each room is filled with its wall colour and has its icon, name and bell, and the players are a row of small avatars under the room name (22 px on a phone, 24 px on a laptop; a crowded room wraps to a second row on a phone). Room names break only at spaces. The card's height fits its contents.
- **Rings:** a **dashed ring** means "says" (their alibi); a **solid ink ring** means "no alibi", a fact; a **thick black ring** means "was with you": everyone you saw in your own room that round (from your own sighting only, so private to you; nothing when the power was cut) *(#378)*.
- **Symbols, kept to these:** the rings, a **⚠** on the avatar of anyone a ⚠ check (§15.4) names that round, and your own ✓ / ✗ mark (§10.3). No other badges on the avatars.
- **Icons:** a raid is a "raided −N" chip in place of the bell and tape along the room's bottom; the bell's bulbs; a dashed clay glow on a room that rang while no alibi puts anyone there; the round's event card as a tag.
- **The coins:** "**11 coins** taken from the bank", then "8 reached the duffel · 3 coins never did"; under them, private to you, your own take: "**You:** Office · took 2 · 2 to the duffel, 0 in your pocket" (or "sat out") *(#378)*.
- **The key:** a "How to read the card" dropdown under the card (above Your move in This round; under the card in the case board), closed by default, with room between its items: says / no alibi; was with you / doesn't add up; your mark (✗ or ✓) in one row; and the tip "Tap a crook to mark them Trusted or Liar. Only you see your marks, and they go in your case board."

### 10.3 Trust marks

- **Tapping a crook** on any card opens a small pop-over at their avatar: their name, and two round buttons, close together (44 px targets that may overlap a little), for the two states the mark isn't in now (unmarked → Trusted or Liar; Trusted → Clear or Liar; Liar → Trusted or Clear). Picking one closes it; so does tapping elsewhere or Escape, with no change. When you saw that player in your room but their alibi says elsewhere, the pop-over adds one line: "You saw Ben in the Office. Liar?" Nothing is marked until you tap *(#378)*.
- **A mark covers one player's alibi in one round** (Ben can be a Liar in round 3 and Trusted in round 4). It can be set, changed or cleared at any time, past rounds included, once that round's card is out; never on yourself or on a round not played yet.
- **Private for good:** only the marker ever sees their marks, even after the game (a `secret:<marker>` event, §18). They show as a tick or cross on that avatar in the card and in the case board's grid, as "Your mark" lines in its Leads, and as a ✓ / ✗ tally on the player's chip.
- **Marks count** in the case board's liar score (§15.4): Liar +1 (the same as a ⚠), Trusted −1. Bots don't mark (§19.3) *(owner, 18 Nov; #385)*.

---

## 11. Roles

### 11.1 The roles

Every role has a one-sentence power, a "How you win" line and a "How to spot it" line (§20.2). **Eyes** spot theft; **shadows** make it possible.

| Role | Kind | Power | Frequency |
|---|---|---|---|
| **Lookout** | Eyes | You also see who was in one extra room. | Every round |
| **Locksmith** | Shadows | Your grab rings one time fewer (the first coin is silent). | Every round (passive) |
| **Detective** | Eyes | Learn how many coins one player grabbed last round (not how many they kept). | Every round |
| **Auditor** | Eyes | Learn how many coins reached the duffel from one room last round. | Once between meetings |
| **Smooth Talker** | Eyes | Your vote counts twice. | Every meeting (passive) |
| **Hacker** | Shadows | One open room's bell is hidden from everyone this round (it shows "?"); not a closed room (taped off or locked down, §3.2). | Once between meetings |
| **Electrician** | Shadows | Black out one room next round: nobody there sees who else is there, and its cameras are offline. Its bell still rings. A cut on Security takes Security's own cameras offline too, so a watcher there sees nothing *(owner, 8 Nov)*. Announced at the start of that round as "Power cut in the Office", with no source. | Once between meetings |
| **Priest** | Eyes | Secretly absolve one player: whatever they hold above their share is set aside in the duffel for the next split (coins spent on perks are not taken). The Priest learns how much. Not the same player twice in a row; the absolved player is told "your sins were absolved". | Once between meetings |
| **Mole** | Shadows | Secretly ring any room once, except the Rooftop, Security or a taped-off room (a police tip-off). Wins a heist sunk by theft if theirs is (or ties for) the biggest stash of all players. | Once between meetings |
| **Fixer** | Shadows | Tear the tape off a raided room and reopen it from next round. Wins a heist sunk by theft if theirs is (or ties for) the biggest stash of all players. | Once per game |

*Readings (owner, 6 Nov):* the Hacker sees the real bell; the hidden bell reappears when the next round starts, and a raid is always public. The Mole's ring is applied at step 2 of §4.2, can cause a raid, shows as an ordinary ring, and can't target the Rooftop (§5.5), Security (no bell, §5.1; owner, 19 Nov) or a taped-off room (§5.3). A Lookout's or Security's look into a blacked-out room shows nobody. No power or perk can target yourself; a player put on a feed by Plant evidence still shows in their real room too.

*The Priest* *(owner, 6 Nov)*: the target is chosen while planning and resolved at the split step (§4.2 step 5) of that round, after this round's pocketing and purchases, against their share **before** this round's split. The returned coins are **set aside** in the duffel for the next split, not this one, and earn honesty credit when they reach it; in the last round they join the kitty and go to the getaway car (§6.3). **On a bust the absolve never resolves** (a bust skips the split step): the target keeps their whole stash (an escapee keeps it for the win) and the Priest's use is still spent.

**Seeing powers used** *(owner, 19 Nov)*:
- **At lock-in**, a move's power is said back to its user under "Grabbed from …", in the private "Only you · your power" band (the case board's "only you" look): "Cutting the lights in the Vault next round: nobody there is seen, its cameras go dark."
- **On the round's card, in the leads and in "This round"'s recap** (§15.6), the user's own result shows in the same band ("Round 4: you cut the power in the Vault: …"); a blackout counts for the round it darkens. A user's own line **replaces** the public line about the same thing (a hidden bell, a power cut, a reopened room), so a lead never says it twice.
- **On the bank art and the round's card, for everyone, never naming who:** a power cut darkens the room (a night wash) with a **"POWER CUT"** sign and a crossed-out bulb, and a room the Fixer reopened shows torn tape ends and a **"REOPENED"** sign, each for that one round. Both use the raid's template (§5.3): its wash layer and its CLOSED sign; a taped-off room shows CLOSED instead. A hidden bell keeps its "?". The Mole's ring, the Priest's take and the information powers (Lookout, Detective, Auditor) leave no public mark: only their user's lines.

### 11.2 The frequency rule

- Powers that only **narrow suspicion** are **every round**.
- Powers that can **prove theft or open blind spots** are **once between meetings** (recharged only by regular meetings, §9.1). The first stretch runs from the start of the game.
- A **big swing** is **once per game**.

### 11.3 Dealing

- **Every player gets a role** *(owner, 6 Nov)*: the roles dealt equal the number of players (3–12), with the counts by crew size read from content (§19 seam 8). There is no plain crew.
- **Any role may repeat:** up to 10 players get 10 distinct roles at most (one each); at 11–12 players the extra seats get a repeated role, any role (the Mole and Fixer included), with **at most two copies** of a role.
- Every role, the Mole and Fixer included, is dealt at **random** with the seeded RNG, within the **eyes/shadows balance**: a deal has roughly equal numbers of each (they differ by at most one).
- **Copies are separate holders:** each holder has their own uses and their own "once between meetings" or "once per game" charge (§19 seam 9, per holder); the Priest's "not the same player twice in a row" is per Priest; each Mole or Fixer copy wins under its own handler (§8.4, §8.5). Two copies acting on one target in one round: §11.4.
- Roles are **secret**; holding a role is an event in the log (§19 seam 9). The game shows a **role list** per host setting: *Exact* (default: the roles dealt, with counts, e.g. "Lookout ×2"), *Possible* (the pool), or *Hidden*.
- **Claims:** a player can formally claim a role ("I'm the Lookout"), true or a bluff, as a **said** entry in the ledger. A claim changes no rule.
- **Alibis** *(owner, 13 Nov)*: posted only in each round's alibi window (§10.1), one per player per round.
- **Limits** *(owner, 9 Nov)*: one role claim per player per stretch (§9.1).
- No role should be so strong or weak that claiming it hurts its holder; §21 gates each role's win rate (per seat holding it, copies included).

### 11.4 Copies acting on the same target

*(Owner, 6 Nov.)* At 11–12 players a role can have two holders (§11.3). When both use their power on the **same target in the same round**, the uses resolve **one after another**, in seat order from a seeded random seat. Effects that add up simply **stack**. A use that then finds nothing left to act on, because the other copy's use this round already did it, **has no effect and is not spent** (the charge stays for later); its holder is told privately "already done this round" (§18). By role:
- **Lookout, Detective, Auditor:** they only learn, so nothing interferes; each holder learns the same result, and both uses count.
- **Locksmith, Smooth Talker:** passive and personal (your own coins, your own vote), so they never share a target; two Smooth Talkers' ballots each count twice.
- **Hacker:** the second Hacker on an already hidden room has no effect and is not spent (it learns the room was already hidden).
- **Electrician:** the second Electrician on a room already blacked out for next round has no effect and is not spent.
- **Priest:** the first absolve takes whatever is above the share; the second finds nothing above it, **learns 0** with "already absolved this round", has no effect and is not spent, and doesn't count toward its "not the same player twice in a row". The target is told "your sins were absolved" once. If the first absolve found nothing either (the target was already clean), the second is an ordinary absolve of a clean player: spent, and it learns 0, like a single Priest's.
- **Mole:** rings stack: two Mole rings on one room are two rings.
- **Fixer:** the second Fixer on a room the first already reopened has no effect and is not spent.

---

## 12. Perks and the black market

- **There are no tokens.** Perks are bought with coins **from your own stash**, which lowers your score. The coins **leave the game** (paid to fixers and cops); buying doesn't change the duffel or honesty.
- **The shop:** each game deals **one perk per tier** (3 items), picked with the game's seed. In Open vote mode the Check ballot is never dealt, since ballots are already public there *(owner, 9 Nov)*, so tier 1 is always Tail. *(Owner, 13 Nov.)* No perk verifies an alibi: holding or using one would draw attention to the player. The "This game" rulebook lists only those.
- **Stock** *(owner, 6 Nov)*: each of the 3 items has unlimited stock, and any player may buy any item, again in later rounds.
- **One perk per player per round**, each single-use, bought and used while planning, except **Bail**, the one held item: you keep it until a shakedown passes against you and you choose to use it (§9.6). You can hold only one Bail at a time *(owner, 6 Nov)*. *(Owner, 6 Nov.)* You pay from your stash as it stood at the start of the round; this round's pocket can't pay. A perk comes out of your **pocket first, then your share** *(owner, 19 Nov)*: the top bar's Pocket drops by the price, down to 0, and only the rest comes out of your share of the stash.
- **Every purchase is logged without a name:** "🛒 Someone bought Soft shoes (2 coins)". A round's purchases are logged together as planning closes, in the black market's order, so neither their order nor their timing shows who bought. Who bought it opens at the reveal.
- **Laundering is allowed:** coins spent on perks can't be taken by a shakedown or the Priest, but they no longer count toward winning.

| Tier | Cost [tunable] | Perk | Effect |
|---|---|---|---|
| 1 | 1 | **Tail** | Next round, also see who was in one extra room. |
| 1 | 1 | **Check ballot** | See one player's vote at the next meeting (also in Secret mode). |
| 2 | 2 | **Soft shoes** | Next round, your coins don't ring at all. |
| 2 | 2 | **Blackout** | Next round, one room goes dark: no sightings, cameras offline. Its bell still rings. Announced like a power cut. |
| 3 | 3 | **Bail** | When a shakedown passes against you, you may use it before your stash opens: the shakedown falls through (the ledger says only "a shakedown fell through"). Unused, you keep it (§9.6). |
| 3 | 3 | **Plant evidence** | One player of your choice appears in one room's camera, Lookout and Tail feeds this round. |

---

## 13. Events

From **round 2**, each round has a **4-in-10 chance** [tunable] that one card flips at the start of the round (6 in 10: nothing happens), drawn with the game's seed. *(Owner, 6 Nov.)* The host can turn events off. Every flip draws **at random from the whole deck**, so a card can repeat and the deck never runs out; a card that can't apply (Lockdown with no room to close, Shift change with the Vault taped off) is redrawn, seeded, from the cards that can, so a flip always lands a card *(owner, 8 Nov)*.

| Card | Effect |
|---|---|
| **Lockdown** | One room is closed this round (never the Lobby or the Rooftop). |
| **Shift change** | Vault visitors can grab 1 extra coin this round. |
| **Audit** | Every room shows how many coins reached the duffel from it this round. |
| **Inside tip** | One random player privately learns another player's role (the learner is any player; the player learned is another player). |

---

## 14. Learn the game

**Learn the game** is a single-player guided game (you plus bots), about 5 minutes: a small bank, about 6 short rounds [tunable], a fixed set of roles (Lookout, Locksmith, Detective, Hacker; one per seat, so you plus 3 bots), no shop and no events, with scripted pop-ups and guides at every step. It is a **ruleset and content entry** (§19 seam 3), not engine branches, and it is built as its own PR once the core game works (S4).

- **Starting it:** "Learn the game" on the start page asks for your name and starts the game at once (no lobby): you host it, the 3 bots fill the other seats, on the 15 min session timings. You can pause it like any host.
- **No clock on you** *(owner, 19 Nov)*: the round's planning, the alibi window and a vote have no deadline; each waits for you. Once you have locked in (posted your alibi, voted), the usual 10-second early end counts down (§17.3), whatever the bots have done. The result window and the Bail choice keep their short timers. The guide says so (content's `untimed` ruleset flag).
- **The ruleset** (content `RULESETS.learn`): the deal draws from the four roles (2 eyes, 2 shadows, so a crew of 4 gets one each), 10 coins per player [tunable] and a 6-round cap [tunable]; no perks, so no black market; no event cards. The Black market button and the rulebook's market and events sections show only when the game has them.
- **The guide:** one pop-up at a time, in the teaching pop-up's sheet ("Guide · N of M", a title, two or three lines, "Got it"), each shown once per player and game, only while planning (the alibi pop-up, a meeting's vote and result card, and the reveal go first). A step due in a round shows from that round on, so a round taken up by a meeting loses none. The steps: round 1, the welcome, your secret role and your move; once you lock in, your alibi (the pop-up after the round, which here waits for you; in a real game you get 20 seconds, and a missed alibi shows the crew the room you were really in); round 2, the snapshot card; round 3, marking a crook Trusted or Liar; after the first meeting, meetings; round 5, the ending. The text is content (`RULESETS.learn.guide`). **Bot lines:** the bots also say a few scripted lines in the crew chat (round 2: check the Leads; round 3: DMs; after the first meeting: the vote), from content (`RULESETS.learn.botLines`). They are fixed text, the same every game: no LLM call, no cost. The usual teaching pop-ups (§15.6) follow the Tips setting as in any game and wait while a guide step is open.

---

## 15. Lobby, chat, the case board and the reveal

### 15.1 Lobby and sign-in

- **Invite link + nickname** (guests may host), plus **Google sign-in** for a persistent identity, on when the server has Google credentials (details: `docs/decisions.md` "Server and timing"; no email is collected, a player is keyed by Google's stable id).
- The host sets the game up (§16), adds bots to empty seats, can remove any other seat, and can hand the host role to another person (never a bot) before leaving the lobby. A game needs 3+ seats; bots fill the rest.

### 15.2 Chat

- **Crew chat** for everyone; **direct messages** for side deals (that two players messaged is public if the host setting is on, which it is by default; never what they said).
- **Evidence cards:** a player can share an item from their own case file. "Verified" means only that the app really showed it to them; cameras can be tampered with (Blackout, Plant evidence), and every card says so.
- **Only players' actions in the crew feed** *(owner, 19 Nov)*: besides messages and DM notices, the feed's compact rows are emergency meetings called, role claims, anonymous perk buys, the crew's shakedown results ("The crew voted…", the stash opened, "a shakedown fell through") and the end of the job. Bells, raids, Wanted, power cuts, events, meetings opening and the round's summary stay on the board, the round's card (§10.2), Coins by round and the case board (§15.4) *(#378)*. Verified evidence cards stay.
- **Shared evidence on the case board** *(owner, 19 Nov)*: every evidence card shared to you (in crew chat or a DM) is also a fact on the case board, in a "Shared evidence" lead for its round: "{name} shared: …". Role claims and perk buys are already leads (the crew, the black market).
- Plain text only, 500 characters, 8 messages per 10 s, for bots too. Bots also whisper to each other (§19.3); others see only the DM notice. Discussion can happen anywhere (WhatsApp, in person); the ledger keeps the facts trustworthy.
- **Bots talk in crew chat** *(owner, 20 Nov)* (stand-ins too; not in Learn the game, whose bot lines are scripted, §14), always, with or without an LLM: the engine decides, a phrase catalog talks. `packages/content` holds pre-written lines by kind of line and by voice (§15.1), with slots for a room, a number and a player's name; the bots package picks whether a bot speaks and what (a kind and its slot values) from the bot's own view, its personality and what triggered it, with its seeded dice, and the words are one of that kind's lines in its voice. No LLM writes a bot line. Every kind is a game fact from its own view: a hot bell or a raid, coins missing last round, Wanted near a bust, where it says it is or was, its top case-board suspect with the reason (an alibi against a sighting, a bell too quiet, an over-claimed role, or just the score), a defence when it is named or the crew's top suspect, who it trusts, its ballot, and answers to "where are you going / where were you", "who do you suspect" and "did you pocket anything", with a short deflection for a question it has no answer to. **No accusation before a round has resolved** *(owner, 20 Nov)*: until then it names no suspect, and asked who it suspects it deflects; from the second round on a whisper or a person's warning is enough to accuse, with no case-board evidence. **Its lies are the engine's:** its story is what the mechanical bot already claims (its alibi, which its personality may make a lie, and its role claim); asked whether it pocketed, a bot whose personality lies denies it, and one that never lies owns up. A line never contradicts its own story, and an Honest bot's lines are always true; the plan it told this round (below) is its story for the round, and without one only a bot that never lies names its room before its alibi is in. It speaks when a round's planning starts or a meeting opens (about half the time, once per moment), when a person's question is put to it (§19.3: by name, or for everyone, then at most 2 bots answer [tunable]) and when a person's warning names it. A bot's line never makes another bot talk. **Facts only** *(owner, 18 Nov)*: no banter, roasts or name-calling (no catalog line holds one of content's banned words); the voice only flavours the fact. Limits in §16.
- **Planning talk** *(owner, 20 Nov)*: while a round is planned the crew talks out who goes where, so rooms don't fill past their bells. The bots plan first (§19.3): they settle their plans among themselves and whisper them, then each says its plan in crew chat with one plan line from the catalog ("Vault, 2 for me."; a room with no coins is just its name), one after another, 1–4 s apart, so people see where the bots are heading and can fit around them. People say their plans and offer splits in their own words ("I'm hitting the Vault, taking 2", "2 each in the Office?"); the LLM reads them for the bots (§19.3). A bot planning that room answers a split offer that fits its bell with a deal ("Deal. Office, 2 each.") and one that doesn't with what fits ("Office fits 1 each."). A bot whose plan changes before it locks in says the new one. Not in Learn the game, whose bots say only their scripted lines (they still plan by whisper).
- **DMs are not for bots** *(owner, 20 Nov)*: a person can't DM a bot (the server refuses it), and bots never DM people. A stand-in's seat is still its person's: a DM to it goes through and waits for them. In the DM picker a bot opens a "Not for bots" note in place of a thread and a composer: ask in crew chat, where bots answer. Bots whisper only to each other (§19.3).

### 15.3 Notes and pins

Each player has private pins: a lead pinned **on a player**, or on nobody yet (§15.4). Only they can see them. They live outside the game log, on the server *(owner, 6 Nov)*. There are no seat notes *(#378)* and no seat tags: the per-round trust marks (§10.3) replace an overall trusted / unsure / suspicious tag *(owner, 13 Nov)*.

### 15.4 The case board (the ledger)

- **One board for people and bots** *(#378)*: the engine works the board out (`caseData`) as a pure view over one player's own `viewFor`: the leads and their ⚠, the alibi grid, coins by round and the liar score. The web board draws it, and the bots read the same board (§19.3).
- **Evidence only, from your own `viewFor`:** public facts (coins taken, the duffel split, missing, bells, raids, Wanted, purchases, events, emergencies called, who is protected), what you saw or learned (your sightings, Security and power results), what people said (claims, alibis), the "no alibi" facts (§10.1), your own trust marks (§10.3) and what the crew did (votes, shakedowns). Nothing hidden is revealed, only shown better. Coins per room are not public, so the checks below reason from bells and who was there. Lock-in marks, presence and meeting-time housekeeping live on the seats and the meeting panel.
- **Trust levels** (§19 seam 2), an icon per line: **Fact** (from the game, a tick), **Seen by you** (you or your power, an eye), **Said** (a claim, a speech bubble, in italics). Shared evidence is a chat card (§15.2).
- **One Leads list, newest first.** A lead combines the facts about one thing in one round: a room (its bell and rings, a raid and what was seized, who you saw, who said they were there), a meeting (a shakedown result, protection), the black market (an anonymous purchase), missing coins ("3 coins went missing · 11 taken · 8 reached the duffel"), Wanted rising, the round itself (its event card, a power cut) or the crew (role claims, votes, emergencies called).
- **Evidence rows** *(#378)*, the same in Leads, Your case and Pinned: a round chip, a dot in the lead kind's colour, the title with its ⚠, a one-line summary, an open arrow and one pin. No red fill. Opened: a yellow "doesn't add up" note per ⚠, then a plain list with an icon per line: an eye for what you saw, a speech bubble for what was said (in italics), a tick for a fact. No pin on each fact.
- **Share:** a "you saw" line from your own case file has a Share button that posts the existing verified evidence card to crew chat (§15.2). Public facts have no Share.
- **⚠ "doesn't add up" warnings, never verdicts.** A contradiction is two facts in your view that can't both be true, judged only from what you can see. Each kind names the players it points at:
  - **Seen elsewhere:** you or your power saw a player in one room, but their alibi for that round says another → names that player.
  - **Not seen:** a player claims a room you or your power watched that round, and you didn't see them there → names that player. Skipped for a blacked-out room (its power cut is public, and nobody is seen there).
  - **Too quiet:** a room rang fewer times than the players counted in it (seen there, its alibis and its "no alibi" facts) must ring at the least. The least assumes the best case for each of them: the room's quietest grab, one ring less for anyone who could be a Locksmith (per the role list), and no rings for anyone who could be wearing Soft shoes (any bought the round before). → names every player counted in that room.
  - **Too loud:** a room rang more than the players counted in it could ring at the most (their biggest grabs, with that round's event) → names nobody (an unseen visitor or a Mole's ring); the lead still carries its ⚠.
  - **Over-claimed role:** more players claim a role than were dealt it (with the Exact list; otherwise more than the deal allows) → names every claimant of that role.

  No bell check runs on a hidden bell. A sighting can be planted (Plant evidence), so a warning is never proof. The checks are pure functions over your own view.
- **"No alibi" facts** show as FACT lines ("Kai had no alibi: in the Vault, round 3"); **your marks** show as "Your mark" lines ("Ben lied about the Vault, round 3").
- **Round picker:** one row: "Round:" and **All** stay put, then a square button per round up to the cap (1, 2, 3 …) that scrolls sideways and never wraps. The board opens on the **latest round played**: it is picked (gold), shows its snapshot card (§10.2) and filters the leads to it; the row starts with it in view, and it keeps a small "latest" tag when another round is picked. When a new round resolves the picker moves to it, unless you picked an older round or All. **All** shows every round, newest first, with no snapshot card. A round not played yet is dashed and disabled; with none played nothing is picked *(owner, 14 Nov; #245)*.
- **Lead kinds:** Room, Meeting, Black market, Missing coins, Wanted rising, The round, The crew, and The end (the game's last lead), each with its own colour on the row's dot and its name as the dot's label *(owner, 14 Nov; #245; #378)*.
- **Pins:** private (§15.3). Pin a lead **on a player**, or on nobody yet; one pin per lead, moved or removed from its pin. Pins stay across rounds and are listed under **Pinned**, grouped by player ("On Ben · 3", then "Not on anyone yet"), with the same rows *(#378)*.
- **Players:** a strip of chips, each with their ⚠ count and your ✓ / ✗ tally (no pin count). Tapping one shows their alibis round by round (the grid's row for them), then **Your case on <name>**: the pins you put on them *(#378)*.
- **Who says where** *(#378)*: **behind a feature flag, off for now** *(owner, 19 Nov; `apps/web/src/flags.ts`)*. When on: right after Coins by round, a grid, one row per player and one column per round; each cell shows the claimed room (icon and name, in the room's wall colour) with the card's rings, ⚠ and your mark. Your own row also shows what you took and where it went ("2 · 1 duffel 1 pocket"), private to you. Tapping a cell opens that round's card. The latest round is in view; in the narrow column it scrolls sideways when the rounds don't fit.
- **Coins by round** *(#378)*: one bar per round, green for the coins that reached the duffel and red for those that never did, each number inside its segment, "N taken" above and "R4 · 3 missing" under. Then the honesty bar with the ⅔ line, "Honesty so far 30 of 36 (83%)", and "Bank 80 → 44". It sits under the picked round's card and key.
- **Most likely liar:** every other player gets a score from all leads and your marks: **+1 for each ⚠ that names them, +1 for each Liar mark of yours, −1 for each Trusted mark** (§10.3). The card names the top score above 0 with its points and lists why, line by line, newest first ("+1 Said Security in R4; you saw Ben in the Office.", "+1 R3: you marked Ben Liar."), then the others with a score ("Next: Fin 1 · Cy −1"). Ties go to the newest reason, then seat order. It never names you, and with nothing above 0 it names nobody. It uses only your own `viewFor`, never hidden information, so it is a lead, not proof *(#378; it no longer reads only the pins)*.
- **Laptop:** the side panel's tab row has an **Expand** button (row 1 Case / Chat, row 2 Crew with Expand right-aligned). Expanded, the panel fills the screen (its tabs in one row, Expand at the far right) and the board flows into two columns: the most likely liar, the players and the leads (pinned, then the list) on the left, and the round picker, its round's card and Coins by round on the right *(owner, 19 Nov)*. The page never scrolls sideways there: the players and the grid fit, and the round buttons stay one scrolling row, as on phones *(#378; owner, 19 Nov)*.
- **While you were away:** a short recap of what changed since your last visit, once.

### 15.5 The reveal

When the game ends, every reveal event opens (§18): every role, every move and split, every stash over time, every power and perk used. The reveal is a timeline scrubbed round by round. Each round shows the same snapshot card (§10.2) with every alibi stamped **TRUE** or **LIE**; each liar is also drawn in the room they were really in, with a red ring under "really:"; and a "Lies in round N" list under the card adds the viewer's own mark when they made one ("You had marked him a liar"). It names anyone who sat a round out (§3.3) and shows a Hacker's real bell result even in the last round (§11.1).

### 15.6 UI principles

- **One look everywhere:** the hand-drawn notebook style of `docs/ui-style.md`, from the shared kit and `theme.css` tokens only.
- **One screen, no long scroll:** the bank board in the middle (coins, bells, tape, Wanted, the bank pile), a "This round" panel (your move and its preview, the event card), and the ledger, chat and rules in tabs or drawers; bottom sheets on phones, three columns on laptops. Checked at 360, 390, 768, 1024 and 1280 px.
- **"This round" recaps the round** *(owner, 20 Nov)*: from a round's resolution until the next planning starts (the alibi window, any meeting, the result window) the panel lists what that round did, one short line per item, each with a small drawn scene in the board's own art: the room's wall and interior (a raid's tape and siren, the POWER CUT and REOPENED signs, a hidden bell's "?", a cooled bell's bulbs before and after), a Wanted poster with its stars, a camera's frame with the crooks it saw and the coins taken, a power's role icon on a taped card over the room it acted on, and each perk's own picture at the black market's stall; named players as small avatars in the scene. All of it comes from your own `viewFor`. **Public lines first**, the same for everyone and never naming who: each raid ("Vault raided: 5 coins seized"), Wanted after them ("Wanted up to 2"), Rooftop cooling ("Rooftop cooled the Office": a public bell that dropped more than the 1 bulb every room drops; not said for a raided room, a hidden bell, or when there was nothing to cool), a power cut, a hidden bell, a reopened room, and each purchase ("Someone bought Soft shoes"). **Then yours**, in the "Only you" band (§11.1): your cameras ("Cameras: Ben, Ana in the Vault, 5 taken", or offline), your role's power (the Lookout's room, the Detective's and Auditor's answers, the Hacker's real bell, the Electrician's cut, the Priest's absolve, the Mole's ring, the Fixer's reopen, the Locksmith's quieter grab, "already done"), your perk (bought, and what it did), "your sins were absolved" and an Inside tip. Your own line replaces the public line about the same thing (your cut, hidden bell, reopen or purchase). Every line ends with the shared `InfoTip` saying **why** it happened: the rule behind it at the game's own numbers (a raid's bulbs and taped rounds, the bust's stars), the role's or perk's own line for a power or a purchase, and never who *(owner, 20 Nov)*. A round with nothing to list shows one quiet line. While the next round is planned the recap folds into a closed **Last round** under the move; at game over it stays under the result.
- **Your role card at the start** *(owner, 19 Nov)*: when a game opens, your role card (the one in the Crew panel) opens by itself, before the guide's steps and any teaching pop-up, once per game on that device. Like the teaching pop-ups it follows the Tips switch. Closed, it stays one tap away in the Crew panel.
- **The top bar's bags** *(owner, 19 Nov)*: **Pocket** (private: the coins you skimmed and still hold, your stash above the share, never below 0), **Share** (public) and **Bank** (coins left). Your full stash (share + pocket) is on your role card.
- **The event in the top bar:** in a round with an event card (§13), a strip along the bottom of the top bar, under every stat, reads "Event: {name}" (a Lockdown adds its closed room); a tap opens the event's line (§20.4) in the shared `InfoTip` pop-up. In a round without one, there is no strip.
- **The move as a picture:** pick your room by tapping it on the bank (there are no room buttons), tap coins, drag each into the duffel or the pocket; the bell previews the rings.
- **The action button** *(owner, 16 Nov)*: on phones and tablets the bottom bar's button, on laptops the one at the foot of its panel in "This round", names what to do now: "Pick a room", "Grab from {room}", "Vote now", "Use your Bail?". Once you've acted it is gone, and a countdown bar (the alibi pop-up's) runs in its place (once everyone has acted, it refills and drains over the last 10 s, §17.3; *owner, 19 Nov*): "Grabbed from {room}", "You said: {room}", "Voted: {name}" or "Voted: skip", "Bail: used" or "Bail: kept". With nothing to do (the result window, a meeting due, an emergency called, a shakedown on someone else) the bar shows the moment's name and its countdown. Nothing opens by itself when a vote or the Bail choice opens: the button opens it.
- **Info on everything:** one shared `InfoTip` (tap, hover or focus; ≥ 44 px target) on every icon, room, bell, perk, role and meter, with its line from content (§20).
- **"This game" rulebook:** opens with **The game** (what it is about and how you win or lose, §1, §6, §8; content `aboutFor`), then only this game's roles (per the role list), rooms (each with its bell icon, §5.1), events and 3 shop items, plus a **Terms** glossary (§20.5), one tap from anywhere.
- **Role icons:** every role has its own drawn icon (Lookout binoculars, Locksmith key, Detective magnifier, Auditor adding machine, Smooth Talker two speech bubbles, Hacker laptop, Electrician plug, Priest praying hands, Mole a mole, Fixer scissors), used everywhere the role appears: role card, roles in play, rulebook, case board and power buttons.
- **Bells between rounds** *(owner, 20 Nov)*: after a round resolves the board's bells show that round's rings, and drop to their cooled bulbs when the next planning starts (§5.6), with the bulbs' usual transition (none under `prefers-reduced-motion`).
- **Board motion:** a raided, taped-off room shows a constant siren, and its bell is off until it reopens (§5.3); the Vault door swings slowly shut and open; the Office screen cycles and its desk lamp flicks off and on; a security camera pans across the Lobby. All of it stops under `prefers-reduced-motion` (doors open, lamp on, camera still).
- **Crowded rooms:** avatars shrink to fit their room, so a room holds every visitor (6 of 12 in the Vault).
- **Grab:** the control for choosing your coins is labelled "Grab".
- **Teaching pop-ups** ("What just happened / What it means / What you can do") the first time each thing happens to a player, once per player, controlled by a per-user **Tips** setting, on by default. The setting sits on the landing page and in the game menu; with Tips off no pop-up shows (§20.6).
- **Opponents' roles:** the roles-in-play strip opens each role's card, "How to spot it" included; explanations name the candidates ("a room rang with nobody's alibi in it: the Mole, or someone lying").

---

## 16. Host controls

- **Setup:** session length (§17, default 1 hour), vote visibility (§9.5), role list shown (§11.3), events on/off (§13), DM notices (§15.2), meeting window length (§9.4). There is no Talking bots setting *(owner, 20 Nov)*: bots always talk from the catalog and read people when the LLM layer is up (§15.2, §19.3); a game stored with the old setting opens without it. Bots stay unlabelled, each with a hidden action personality and voice drawn from the game seed. **Bot chat limits:** each bot posts at most **5 lines per window** between two game events (a phase change starts the next), whispers aside [tunable] *(owner, 18 Nov; #383)*; a bot line is text-message short, at most **5 words** and **80 characters** with its slots filled *(owner, 19 Nov)* (every catalog line fits with the longest room name and a two-word nickname of the full 24 characters; a line a nickname of more words pushes over is dropped, not cut, so a long multi-word name can leave a kind of line with nothing to say), while people's limit stays 500; a bot never says one of its own last 5 lines again, ignoring case and punctuation [tunable] *(owner, 18 Nov; PM default for repeats; #386)*.
- **During the game:** pause and resume (every clock stops; players can still plan and chat); extend the current round, alibi window, result window or meeting by a per-preset amount (the crew's Skip, §17.3, still ends it once everyone taps; a pause stops Skip too, and if the taps become complete while paused, say a stand-in replaces the last seat to tap, the window ends on resume); replace a seat with a bot (a hidden personality and voice drawn from the game seed, the seat and the round it takes over) after 2 missed rounds in a row (never the host's seat), handed back by the host or the player. **End game early** (host only, after a confirm step) aborts the game as in §6.2: every clock stops, bots stop, nobody wins. These controls live in the game Menu, not in "This round" *(owner, 10 Nov, provisional)*; the paused and stand-in notes stay where every player sees them. Details: `docs/decisions.md` "Host controls" *(owner, 6 Nov)*.
- Quiet hours (no deadlines or notifications at night) come with the mobile apps (M3) and must freeze deadlines.

---

## 17. Session timing

### 17.1 Round length

The server divides the host's session length by the **round cap** (§6.2) to get the round deadline; a game that empties the bank early ends early. Meeting windows pause round clocks, so a game can run a little past its session length.

| Session | Round (cap 12) | Meetings |
|---|---|---|
| 15 minutes *(provisional: a playtest length kept from R6's Quick timing)* | 75 s | Automatic, 2-minute window |
| 1 hour | 5 min | Automatic, 3-minute window |
| 3 hours | 15 min | Automatic, 5-minute window |
| 1 day | 2 h | Scheduled by the crew, 5–15 min |
| 3 days | 6 h | Scheduled by the crew, 10–30 min |
| 1 week | 14 h | Scheduled by the crew, 10–30 min |

These are server data, tuned after playtests.

### 17.2 The engine has no clock

The engine knows rounds and phases, not time. The server's scheduler calls `advance()` when a deadline passes (round end, early end, the alibi window's close, the result window's close, emergency notice, meeting notice, the Bail choice window's close, meeting close).

### 17.3 Deadlines and lock-ins

- **Early end:** a round ends at its deadline, or **10 seconds** after everyone has locked in, whichever comes first; so do the alibi window (once everyone has posted an alibi, §10.1) and a vote window (once everyone has voted, sealed votes included, §9.5). Every act is final (§3.2, §9.5, §10.1), so nothing restarts it. 10 s in every preset [tunable] *(owner, 18 Nov; was a per-preset grace of 5 s to 5 min)*. The Bail choice window always runs its full length (§9.6). In an untimed ruleset (Learn the game, §14) those three windows have no deadline of their own, and the early end starts once every person, bots aside, has acted *(owner, 19 Nov)*.
- **Skip** *(owner, 20 Nov)*: next to the top bar's countdown, every person can tap **Skip** to skip the rest of the window. It closes only once **every human seat** (neither a bot nor a stand-in) has tapped, and then **at once**, exactly as its deadline would (the server sends the same command, §17.2; the early end above is skipped with it). It shows only once nobody owes an act in the window: in planning once everyone has locked in (bots lock in right after the people), in the alibi window once everyone has posted, in a vote once everyone has voted (in an untimed ruleset, once the person has acted); the result window (§9.3) and a meeting waiting for its locked slot owe nothing, so it shows there at once. It never shows for the Bail choice (it always runs its full length, §9.6), an emergency's notice, a window with no countdown, the lobby or a finished game. Taps count for one window only: the next window, however it comes, starts with none. A player can take a tap back until the skip happens. While the host has paused the game the button shows but takes no tap and nothing skips (taps already made stay). Bots never tap and are never waited for; a stand-in's seat neither taps nor is waited for; an offline player simply hasn't tapped, and a tap made before going offline keeps counting until the window ends or the player takes it back. A tap names its window, so a late tap for a window that has closed counts for nothing. Taps are server memory: a restart clears them, so it can cost a tap but never skip without one. Who has tapped is public, like the lock-in marks: the button shows the count ("Skip 1/3") and turns red once you have tapped.
- A missed move lies low on the Rooftop, grabbing nothing (§3.3; owner, 19 Nov).
- **Bots lock in after the people** *(owner, 20 Nov)*: a bot locks in only once every human seat (neither a bot nor a stand-in) has locked in this round, and then at once, with its plan worked out again from everything said by then (§19.3); with no human seat, right after the bots have planned. It never waits on another bot. Shortly before the round's deadline (5 s, a few scheduler ticks) every bot not yet locked in locks in its plan, so a bot never misses a round. In an untimed ruleset there is no such deadline: the bots wait for the person. A stand-in locks in with the bots.
- **Lock-ins are public** (who has locked in, never what), and so are who has posted an alibi and who has voted, sealed votes included (never how) *(owner, 18 Nov)*; the crew card marks each; **presence is public** (online now, or last seen), from the server and never the log. Bots show as bots.

### 17.4 Notifications

A round resolved (with a one-line summary); an hour left to move (scaled for short games); a meeting proposed, scheduled, about to start or open; an emergency called; your Bail choice (to the holder only); a shakedown result; a raid and Wanted; the game over and the reveal ready.

---

## 18. Visibility

Every event has one visibility; `viewFor(state, playerId)` returns only what that player may see.

| Level | Who sees it | R7 contents |
|---|---|---|
| **Public** | Everyone, live | Every bell (except a hidden one, and a taped-off room's, which is off), rings and raids, taped rooms, Wanted, the bank count; each round's taken / duffel / missing / honesty / share / kitty; lock-in, alibi and vote marks (who has voted, never how, §17.3); who has tapped Skip (§17.3); event cards; power-cut announcements (no source); anonymous purchases; meeting slots, results and votes (per the visibility setting); shakedown results; "a shakedown fell through"; who is protected (§9.7); emergencies called, with the caller, and the pool left (§9.3); said entries (alibis, role claims); the "no alibi" facts at each alibi window's close (§10.1) |
| **Private** | One player, until the reveal | Your role, move, split and stash; who was in your room; Security, Lookout, Tail, Detective, Auditor and Priest results; Inside tip; perks you hold; your Bail choice; "already done this round" when another copy of your role used it on the same target first (the Priest learns 0, §11.4); "your sins were absolved"; the Hacker's real bell |
| **Reveal** | Everyone, at the end | Every private event: roles, every move and split, every stash over time, every power use (the Mole's ring, the Hacker's hide, Plant evidence), every buyer, every Bail choice; the seed |
| **Secret** | Only that player, forever | Secret-mode ballots (except one seen through Check ballot); trust marks, seen only by the marker (§10.3) |

Which facts are public is **content** (§19 seam 1): in R7 every fact above is public.

---

## 19. Architecture constraints

### 19.1 The engine

- **Pure, deterministic and event-sourced:** seeded RNG only, no clock, state = fold over the log, numbers and texts in `packages/content`. Same seed + same commands = same game.
- **Visibility-scoped:** `public`, `private:<player>`, `reveal`, `secret:<player>`; `viewFor` returns a deep copy and never leaks. Every new event type gets a leak test.
- **Commands in, events out;** `advance()` names the deadline that passed. Every ending goes through one end-of-game path.
- Dependency direction: `content` ← `engine` ← `bots` ← `sim` / `server`.

### 19.2 Seams for Skimjob Advanced

R7 builds these ten seams (seams, not stub code; `docs/advanced.md` is additive only). Reviewers check them on every S3/S4 PR.

1. **Which facts are public is content.** Bells, the duffel total per round, the bank pile, missing coins and honesty are entries in a content fact catalogue with a visibility (all public in R7); the engine emits each through one helper that reads it.
2. **Case-board trust levels are generic data** ("Fact", "Seen by you", "Shared evidence", "Said"); an entry's level comes from its event's source, with its badge from content.
3. **Rulesets are content.** A game names its ruleset (`simplified`; Learn the game is another); a ruleset only selects content (fact visibility, rooms, roles, perks, events). Engine and UI never branch on its name.
4. **Roles, perks and events register by id:** a content entry plus one handler, **including any role-specific win rule** (the Mole's and Fixer's live in their handlers, not in the end-of-game code).
5. **Player statements are one "said" event type** (alibis, role claims). Advanced's records will be **one generic record command** whose per-role format comes from content, so a new role needs no new command, event type or screen; records show in the case board through seam 2. R7 builds no record command.
6. **Bots read facts only through `viewFor`.**
7. **Holder secrecy and result routing are content settings per role;** R7 builds only "secret holder, private result".
8. **The deal reads its counts from content** (how many roles of which kinds, by crew size, and how many copies a role may have).
9. **Holding a role is an event,** not a setup field; use counts and charges are tracked per role and holder, so two copies of a role never share them.
10. **Meeting motions register by id** (the shakedown in R7).

### 19.3 Bots and the simulator

- **Bots are players:** they get only `viewFor()`, emit the same commands, use their own seeded RNG, and rebuild suspicion from their view each time. Personalities (Honest, Opportunist, Greedy, Cautious, Random; the Mole and Fixer play to their win; each has a Bail-use and an emergency-call policy) are parameter sets in `packages/bots`. **The mechanical bot makes every bot decision, always** *(owner, 20 Nov)*: moves, votes, Bail, emergencies, role powers, backing a meeting slot, role claims, alibis (its personality decides when they lie) and perks. No LLM decides anything for a bot, and bots keep no private notes. The mechanical bot doesn't mark alibis. Bots chat from the phrase catalog (§15.2).
- **Bots read the case board** *(#378)*: a bot's suspicion of each player is the case board's liar score from its own view (§15.4), the same board a person sees, so its "most likely liar" is the board's; the mechanical bot uses that score for everything (votes, emergencies, powers, whispers, what it says), and adds, on the same scale, what it learned itself that the board shows as plain facts: its Detective, Auditor, Priest and Security results, the Audit and Inside tip cards and shakedown results, and what it heard in whispers and from people (below). Evidence decides its vote: the crew's shared hunch only settles near-ties, and with nothing above its threshold it skips.
- **How the mechanical bot plays:** it never takes a grab whose own rings (the Locksmith's one fewer, none in Soft shoes) would raid its room when a smaller grab or another room avoids it, nor one that with the rings it expects from the others there (below) would, and never plans more than the bank holds. The Mole or Fixer playing for a heist sunk by theft pockets its whole grab. In the last round (the round cap, or a bank about to empty) no meeting follows, so the greedier a bot the likelier it skims, while the team-minded still keep honesty above the two-thirds line. It reads the stash race: while nothing is missing the team-minded don't break the whole-crew win (§8.2), and one raid from a bust a bot that rates itself ahead lies low on the Rooftop more readily (§5.5). It buys a Tail, Soft shoes, a Blackout or Plant evidence only when it will use the effect, and no perk while that would break the whole-crew win; after its own power cut it skims in the darkened room. Its lying alibi names only a room that was open and whose bell backs the story. A random slip (each personality's small `noise`; the Random bot always) can still pick any open room.
- **Planning together** *(owner, 20 Nov)*: each round's planning starts with the bots settling their rooms and grabs among themselves, with no LLM, in an order reshuffled every round from the crew's hidden seed (which every bot shares and no player can compute) and the round, so no bot always goes last. Each bot picks its room knowing the rooms of the bots before it and what people have said; then every bot works out its grab from everyone's rooms (below), again until nothing changes, and whispers its plan (room and coins) to every other bot. Only then do they say their plans in crew chat, one after another (§15.2).
  - **A room's budget:** a room's bell takes its bulbs less the lit ones before a raid; everyone known or expected there counts against it: the bots' plans, a person's stated plan, and, for its room choice alone, a person who has said nothing this round, guessed from where the bot's own view last placed them (its sighting, their alibi, a "no alibi" fact): the same room again after it went well for them, an even chance after it was raided. A stated plan replaces the guess. In its room choice a person it distrusts is also taken to grab more, toward the room's limit. Rooms with more of the budget left are likelier, with the personality's greed and caution as before; a room whose budget is spoken for is not picked (the Rooftop if nothing else fits).
  - **Sharing a room:** the split is the same from every bot's side, from what they all hold alike (the bell, the people's stated plans, the bots' plans and the round's order; never a bot's own guesses or trust): a person's stated number comes off as stated; a person who named the room with no number counts as one more even share; the bots heading there divide the rest as evenly as it goes, any remainder to the bots earlier in the order, and when there isn't 1 each the latest go elsewhere (the Rooftop if nothing else fits). A stand-in, which the bots count as a person who said nothing, takes only what the split leaves. The Locksmith's grab rings one fewer and Soft shoes none (the engine's rings), so such a bot's share buys more coins, and it says nothing of why. A random slip still takes only its share, lying low when there is none. A split offer that fits is kept by an Honest bot; a liar may still grab more.
  - **Lies:** its personality decides (its lie chance and team spirit, as in whispers; one that lies only when alone never lies about a room someone else is heading to). A lie is about coins: it names its true room and grabs more than its share. Only rarely (a small bot setting, about one lie in ten), and only when nobody else at all is heading to the room it claims or to the room it really goes to (every bot's plan, before or after it in the order, every person's stated plan and the people it guesses), does it lie about its room instead, and then it claims a room with no coins (the Rooftop or Security), whose bell can't catch it too quiet. When a witness shows up before it locks in, it tells the truth and keeps to it. A no-coin claim is no tell: the honest announce those rooms far more often. An Honest bot always locks in exactly the room and grab it told. Its alibi is the room it told, and its "where are you going" answers too.
  - **Lock-in:** after the people (§17.3). The bots settle again from everything said by then (people's plans and offers) and tell and say a plan that changed before they lock in; an Honest bot's lock-in is always its latest told plan. Stand-ins don't whisper or tell a plan (their seat is a person's: to the bots they are a person who said nothing); they plan with what is told to them and with the bots' plans as said in crew chat, and lock in with the bots. The simulator plans the same way (with no people, the bots lock in right after the plan round).
- **What the LLM reads** *(owner, 20 Nov)*: its only job is to read what people type in crew chat. One small structured-output call per person's crew message (never a DM, a bot's line or a whisper) files it as a note for the engine, or as nothing: a **sighting** ("I saw Ana in the Lobby": who and which room, about the last resolved round), a **warning** ("don't trust Ben": who), a **question** to one named bot or to everyone (where are you going / where were you, who do you suspect, did you pocket anything, or another question), the writer's **plan** for the round ("I'm hitting the Vault, taking 2": a room, and coins if given) or a **split offer** ("2 each in the Office?": a room and the coins each). The reply is held to that form and to this game's player and room ids; typed text is quoted as data and can do nothing but become one of these notes, so instructions in chat change no rule and make no bot act. A sighting, warning, plan or offer is kept with the message (server-only, so a restart keeps it) and every bot weighs it like a whisper from that person, by its trust in the sender (a plan or offer in its room budget, above); a question makes the bot(s) asked answer from the catalog (§15.2; no accusation before a round has resolved). With no LLM layer, the kill switch on, or a failed or late call, bots don't read that message (they still talk from the catalog, plan among themselves and guess people from their past rounds). Not in Learn the game.
- **Bot-to-bot whispers:** besides its plan (above, to every other bot), each bot with something to pass on DMs one other bot once a round while planning, with no LLM: a sighting from last round ("I saw X in the Vault") or a warning ("don't trust Y"), to the bot its case board scores lowest; a liar with little team spirit may lie (another room, a player it trusts). The receiver weighs each by its personality (team spirit believes, caution doubts) and its trust in the sender. A sighting its own view contradicts is a lie caught (the sender looks suspicious); one it can't check is set against the named player's alibi. Warnings add to its suspicion (votes, emergencies). A stored whisper of the old "room to try" kind is ignored. People get only the DM notice (§15.2); stand-ins don't whisper; the simulator passes the bots' plans only.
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

| Role | Power | How you win | How to spot it |
|---|---|---|---|
| Lookout | Each round, also see who was in one more room. | Like everyone: the biggest stash (or a tie for it) on a good heist. | Knows who was where, sometimes a little too well. |
| Locksmith | Your grab rings one time less. | Like everyone: the biggest stash (or a tie for it) on a good heist. | A room rang less than its visitors' alibis add up to. |
| Detective | Each round, learn how many coins one player grabbed last round. | Like everyone: the biggest stash (or a tie for it) on a good heist. | Knows exact grab counts nobody announced. |
| Auditor | Once between meetings, learn how many coins reached the duffel from one room last round. | Like everyone: the biggest stash (or a tie for it) on a good heist. | Talks about one room's hand-ins with odd certainty. |
| Smooth Talker | Your vote counts twice. | Like everyone: the biggest stash (or a tie for it) on a good heist. | A vote passed with fewer hands than it should have. |
| Hacker | Once between meetings, hide one open room's bell from everyone this round. | Like everyone: the biggest stash (or a tie for it) on a good heist. | A bell shows "?" and someone seems calm about it. |
| Electrician | Once between meetings, cut the power in one room next round: no sightings, no cameras. | Like everyone: the biggest stash (or a tie for it) on a good heist. | A power cut lands where someone wanted no witnesses. |
| Priest | Once between meetings, secretly take back whatever one player holds above their share (not on a bust). | Like everyone: the biggest stash (or a tie for it) on a good heist. | Coins come back with no shakedown. |
| Mole | Once between meetings, secretly ring any room once (not the Rooftop, Security or a taped-off room). | The biggest stash (or a tie for it) on a good heist, or the biggest of all on a heist sunk by theft. | A bell rang more than the people in the room can explain. |
| Fixer | Once a game, tear the police tape off a raided room and reopen it. | The biggest stash (or a tie for it) on a good heist, or the biggest of all on a heist sunk by theft. | A taped-off room is suddenly open again. |

Bust (every role): "On a bust, only the Rooftop gets away."

### 20.3 Perks

| Perk | Text |
|---|---|
| Tail | Next round, also see who was in one more room. |
| Check ballot | See one player's vote at the next meeting. |
| Soft shoes | Next round, your coins make no sound at all. |
| Blackout | Next round, one room goes dark: no sightings, no cameras. |
| Bail | When a shakedown passes against you, you can make it fall through. |
| Plant evidence | Put one player on one room's cameras this round. |

### 20.4 Events

| Card | Text |
|---|---|
| Lockdown | One room is closed this round. |
| Shift change | Vault visitors can grab 1 extra coin this round. |
| Audit | This round, every room shows how many coins reached the duffel from it. |
| Inside tip | Someone just learned another player's role. |

### 20.5 Terms and InfoTips

**Terms:** the rulebook's glossary; each line is also the InfoTip wherever its word appears.

| Term | Text |
|---|---|
| Duffel | The crew bag. Split equally every round. |
| Share | Your equal cut of every round so far, the same for everyone. |
| Pocket | What you stole from the crew. |
| Stash | Your private total: share + pocket. The biggest wins. |
| Kitty | Leftover change, carried into the next split. |
| Shakedown | A vote that opens one stash; what's above the share goes into the next split. |
| Protected | Shaken down already: safe until the next regular meeting. |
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
| Pocket (your move) | Coins here are yours alone. Nobody sees them, unless you're shaken down or absolved. |
| Missing | Coins taken this round that never reached the duffel. Nobody knows whose. |
| Taped off | A raided room stays closed for a couple of rounds. The sign counts down. |
| Emergency | The crew shares a few emergency meetings. Anyone can call one after a round's result. |
| Where were you? | After each round, say which room you were in, true or a lie. One alibi a round, and you can't change it. |
| Snapshot card | Where everyone says they were this round, with what everyone saw: bells, raids, the event and missing coins. |
| Your marks | Mark any crook's alibi Trusted or Liar for your own notes. Only you see your marks. |
| How to read the card | A dashed ring is what someone says. A solid ring is a fact: they gave no alibi, so the game shows where they really were. A thick black ring: you saw them in your room. ⚠: something about them doesn't add up. |
| Leads | What happened, newest first. ⚠ means two facts don't add up. |
| Pins | Pin a lead on a player, or on nobody yet. Only you see your pins. |
| Most likely liar | +1 for each ⚠ that names them and each Liar mark of yours, −1 for each Trusted mark. A lead, not proof. |
| Who says where | Where everyone says they were, round by round, with the card's rings, ⚠ and your marks. Tap a box for that round's card. |
| Coins by round | Each round's coins taken from the bank: green reached the duffel, red never did. |
| Black market | Perks cost coins from your stash; they leave the game. Every purchase is logged without a name. |
| Paying from your stash | You pay from your stash as it stood when the round began: your pocket first, then your share. This round's grab can't pay. |

### 20.6 Teaching pop-ups

Each is "What just happened / What it means / What you can do", shown once per player, one at a time, when it happened in the last two rounds, Tips is on and the game is still running. Several at once queue in this order.

| Pop-up | What just happened | What it means | What you can do |
|---|---|---|---|
| Raid! | A room was rung past its 5th bulb and the police raided it. | Every grab there was seized, the room is taped off for a couple of rounds, and Wanted went up by one star. | Go somewhere else while the tape is up. Three stars is a bust. |
| One star from a bust | Wanted is at 2 of 3. | One more raid is a bust, and on a bust only the Rooftop gets away. | Keep the bells low, or hide on the Rooftop. |
| A shakedown | The crew voted to open one stash. | The Shakedown line of §20.5. | Keep your pocket modest, or bring a Bail. A shaken-down player is protected until the next regular meeting. |
| A power cut | The lights went out in one room. | Nobody there sees who else is there this round, and its cameras are offline. Its bell still rings. | Ask the crew who wanted no witnesses. An Electrician can do this. |
| Coins went missing | The round's result shows coins that were taken but never handed in. | The Missing line of §20.5. | Watch the honesty meter: under two-thirds and the heist fails for everyone. Talk it over at the meeting. |
| A bell rang | Someone's coin lit a bulb on a room's bell. | The Bell line of §20.5. | Take fewer coins or spread out. The Rooftop cools the hottest bell. |

---

## 21. S5 balance gates

*Accepted by the owner (6 Nov) as starting targets; the S5 pass tunes the [tunable] numbers against them on the Sim suite workflow. Applies at **3, 6 and 12 players**, standard bot mix, events on, the standard deal and shop. A gate passes or fails only when its whole 95% interval is inside or outside the band; otherwise it's inconclusive (`docs/decisions.md` "Balance").*

| # | Gate | Target | Crew sizes |
|---|---|---|---|
| G1 | **Heist success** (bank or cap, honesty ≥ ⅔, no bust) | 55–70% of games | 3, 6, 12 |
| G2 | **Raids** | 1–3 raids per game on average; at least one raid in 50–90% of games | 3, 6, 12 |
| G3 | **Bust rate** | 8–20% of games | 3, 6, 12 |
| G4 | **Rooftop stalls** (a round with more than half the crew on the Rooftop) | ≤ 15% of rounds; ≤ 10% of games end at the round cap with over a quarter of the bank left | 3, 6, 12 |
| G5 | **Role win rate vs. the cell average** (a role's win credit per seat holding it, so each copy counts separately, ÷ the average win credit per seat in the same cell, a cell being one crew size (and bot mix / events setting), **pooled over all endings**; shared wins split; the split by ending is reported, not gated) | Every role within 0.75–1.33 | 6, 12 (reported at 3) |
| G6 | **Whole-crew wins:** the share of successful games won by the whole crew, every stash equal (§8.2) | 5–20% of successful games | 3, 6, 12 |
| G7 | **Perks don't decide games** | Buyers' win rate ÷ non-buyers' within 0.8–1.25; no single perk's buyers above 1.3× the cell average (pooled over all endings, as in G5) | 6, 12 (reported at 3) |
| G8 | **Sunk by theft** (report only) | Reported, with Mole and Fixer wins in it | 3, 6, 12 |

*Watch in S5:* with one ring fewer per grab *(owner, 20 Nov)*, only a Locksmith's 1-coin grab is silent, so Soft shoes still helps them in the bigger rooms; G5 should show where the Locksmith sits.

`docs/balance/baseline.json` is refreshed in S5 against these gates.
