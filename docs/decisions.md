# Decisions

The decisions that hold today, one short entry each with its why, grouped by topic. Each is **confirmed** (the owner decided or accepted it) or **provisional** (a PM or builder call, owner to confirm; open questions are GitHub issues). The rules are `docs/design.md`, the single spec; this file records the choices behind them.

Update in place: change or delete an entry when a decision changes; never add "was X" notes. History lives in git.

## Architecture and engine

- **One pnpm monorepo** (engine, content, bots, sim, server, web) so rule changes and their callers land together. *Confirmed.*
- **The engine is pure, deterministic and event-sourced:** seeded RNG only, no clock, state = fold over the log, content as data. It enables replays, the reveal, recaps, fair bots and mass simulation. *Confirmed.*
- **Visibility is fixed per event type in the type system** (`public`, `private`, `reveal`). Private and reveal events open at the end of the game. The seed is only in a reveal-only `rngSeeded`. *Confirmed.*
- **`viewFor()` returns a deep copy, and a view's `seq` counts only what that player can see**, so nothing a client or bot holds can change the game or count hidden events. *Confirmed.*
- **Bots are players:** they get only `viewFor()`, emit normal commands, use their own seeded RNG (never the game seed) and rebuild suspicion from the view each time. Personalities are parameter sets in `packages/bots`, not content. *Confirmed.*
- **`GameConfig` holds only settings that change the rules;** deadlines, pauses and bot replacement are the server's. Only resting phases are modelled; `advance` names the deadline that passed. *Confirmed.*
- **Player ids** match `/^[A-Za-z0-9_-]{1,32}$/` and are never `__proto__`/`constructor`/`prototype` (they are record keys). *Confirmed.*
- **Commands are untrusted JSON:** refusal reasons print values with `show()` (never throws, cuts long strings). *Confirmed.*
- **Content overrides** replace numbers only, validated as untrusted JSON; they can't add rooms. `gameCreated` carries the content version and overrides. *Confirmed.*
- **No new runtime dependencies in the engine** without an entry here; `fast-check` is a test-only devDependency. *Confirmed.*
- **A move carries both bags** (`submitMove`: `duffel` and `pocket`, one atomic move, final once sent; the grab is their sum, design §3.2). The bank's start count is a public `bankFilled` event, carried on `roundResolved.bank`. Coin-room overrides keep coins ≥ 1; Security and Rooftop coins can't be overridden. *Provisional (#156, accepted in review).*
- **Randomness is drawn only when a rule needs it:** the short-bank seat, a cooling tie (§5.6), an event draw (§13). A game that never needs them draws nothing extra. *Provisional (#156, #159, #173, accepted in review).*
- **One `said` event carries every player statement** (`statement`: `alibi`; the command stays `postAlibi`), as seam 5 asks. It is public, and holds nothing private. *Provisional (#179, accepted in review).*
- **The alibi window is an engine phase** (`{kind: "alibi", round}`, design §10.1), closed by `advance {kind: "alibi"}` when the server's `alibi:<n>` deadline passes, like a round, so a host pause works on it. Its close emits one public `alibiWindowClosed {round, noAlibi}` naming everyone who played the round without an alibi, each in their real room. *Provisional (#294, accepted in review).*
- **The getaway car is an outcome field** (`getaway` on the success and theft outcomes), not an event. A bust loses the kitty and that round's hand-ins (§5.5, §6.3). *Provisional (#169, accepted in review).*
- **Bot judgement is settings, not rules:** Rooftop chance = caution × bustDanger², room weight falls with raid risk², team-minded bots keep honesty ≥ 1.1 × the line; in the alibi window a bot posts from its own view and its personality decides when it lies. Tuned in S5. *Provisional (#159, #166, #175, #294, accepted in review).*

## R7 rules (agreed with the owner, 4 Nov 2026)

Full text: `docs/design.md` (the rules spec, frozen in S1); the A-numbers below are the plan's sections in `docs/simplified.md` Part A. Numbers marked [tunable] are simulator starting values. *All confirmed* unless marked provisional.

- **Design principle:** nothing pays anyone to be nice. Every player faces the same temptation (hand in or pocket); the crew's attitude decides how well everyone does.
- **A1, a round:** pick a room, grab 1 coin up to its limit (fewer coins, less noise), split the coins in secret between the crew duffel and your pocket, lock in. Rooms with player-count minimums: Deposit boxes and Server room 5+, Manager's office 9+.
- **A2, bells, raids, Wanted:** every room has a public 5-bulb [tunable] alarm bell (except a taped-off room, whose bell is off: *provisional*, see below) that coins light up as they ring. The 5th bulb raids the room: the visitors' grabs are seized, the room is taped off for 2 rounds, Wanted +1. Wanted 3 is a bust. Cooling: every room −1, then each Rooftop player cools the hottest room by 1. No room has a visitor limit (it would leak secret moves and reward fast lock-ins).
- **A3, the bank:** about 16 coins per player. The game ends when the bank is empty, at a round cap of about 12, or on a bust.
- **A4, equal shares:** each round the duffel (hand-ins and the kitty) is split equally; the leftover change is the kitty, carried into the next split, and at the end the kitty and any unsplit duffel pay for the getaway car. The share and "N coins went missing" are public, never who. Stashes are private.
- **A5, honesty and winning:** honesty = coins that reached the duffel ÷ coins taken (a coin counts once: see "Honesty" below). Below two-thirds at the end the heist fails (sunk by theft: nobody wins). Otherwise the biggest stash wins; if every stash is equal, the whole crew wins together. On a bust only the players on the Rooftop that round escape and the biggest stash among them wins; if nobody was up there, nobody wins. Everyone tied at the top wins (see "Owner decisions, 6 Nov").
- **A7, alibis and the snapshot card** *(owner, 13 Nov)*: there is no shared board for planning. After every round that doesn't end the game, a 20-second alibi window [tunable] opens before planning; each player may post one alibi (a room, true or a lie) in its pop-up, and anyone without one is shown in their real room as a public fact. The round's snapshot card, built only from alibis and public facts, appears as the window ends.
- **A10, what goes away from R6:** tokens, the R6 shop and role list, temperament tags, acts and checkpoint targets, fixed 9 rounds, Heat 0-100 and hidden police moments, the gap box, the clean line and payout (6/8).
- **A11, also decided:** the event deck is Lockdown, Shift change and Audit, with a 4-in-10 chance of a card from round 2 (drawn at random every time, see "Owner decisions, 6 Nov"); the host can turn events off. Duel is removed (3+ players, bots fill seats). "Learn the game" replaces Quick: single-player, about 5 minutes, scripted, its own PR in S4. The Server room is an ordinary 2-coin room.
- **A12, seams:** the seams kept are facts public by content, rulesets as content, events by id, one "said" event and bots reading `viewFor` only; the trust-level, role and motion seams went with the 30 Dec cleanup. No stub code.

### Owner decisions, 4 Nov

- **Raid seizure happens before the split:** seized coins are never pocketed or handed in, so stash = share received + coins pocketed. *Confirmed (owner, 4 Nov).*
- **End-of-round order:** moves resolve → rings light bulbs → raid check (5th bulb: seize that room's grabs, tape 2 rounds, Wanted +1) → bust check (Wanted 3: the game ends at once, that round's duffel is not split, escapees keep only the stash they already had, the biggest among them wins) → split of the duffel and kitty (only if no bust) → cooling (−1 every room, then each Rooftop player cools the hottest). Raids come before cooling, so the Rooftop can't save a room in the same round and the bell preview stays exact. *Confirmed (owner, 4 Nov).*
- **Every bell is always visible** (a taped-off room's is off). **Loot stays "coins".** *Confirmed (owner, 4 Nov).*
- **A taped-off room's bell is off** (design §5.3): reset to 0, not shown, nothing can ring it, it reappears at 0 when the room reopens. From the owner's S2 note "its bell is hidden until it reopens". *Provisional (PM reading, 7 Nov).*

- **Honesty:** a coin counts toward honesty once, when it first reaches the duffel: when it is handed in. Coins carried in the kitty or re-split are never counted again. Seized coins count neither as "taken" nor as "missing". *Confirmed (owner, 4 Nov).*

- **No backward compatibility:** R7 builds don't replay older game logs; the S5 deploy backs up and clears old games. *Confirmed (owner, 4 Nov).*

### Owner decisions, 6 Nov

- **Everyone tied at the top wins** (design §8): no tie-break, so a game can have any number of winners; on a successful heist the whole crew wins when every stash is equal The same holds among escapees on a bust. *Confirmed (owner, 6 Nov).*
- **Event cards are drawn at random every time** (design §13): any card of the deck, repeats allowed, so the deck never runs out. *Confirmed (owner, 6 Nov).*
- **The remaining design readings are accepted as written** (design §3–§14: short bank, missed move, raids and Wanted, the bust, events, Learn the game) and §21's targets as starting targets for S5. *Confirmed (owner, 6 Nov).*

### Owner decisions, 7 Nov (S2 mockups)

The approved S2 mockups (linked from `docs/STATUS.md`) are the S4 reference.

- **Money words** (design §2, §20.5): **Duffel** (the crew bag being split), **Share** (your equal cut of every split so far, the fair share; one round's split is "this round's cut"), **Pocket** (coins you skimmed), **Stash** (your private total; the biggest wins), **Kitty** (leftover change carried into the next split), in the spec and on every screen. "Table" is gone: honesty = coins that reached the duffel ÷ coins taken; at the end the kitty and unsplit duffel pay for the getaway car. Wording only; no rule changed. *Confirmed (owner, 7 Nov).*
- **The snapshot card** (design §10.2): "After the alibis" over "Round N, as told"; rooms filled with their wall colour; a dashed ring is "says", a solid ring "no alibi"; a raided room shows a "raided −N" chip in place of its bell; the event card is a gold tag; room names break only at spaces. The latest card sits in "This round", and the reveal stamps each alibi TRUE or LIE. *Confirmed (owner, 13 Nov).*
- **UI** (design §15.6): board motion (siren on a taped room with its bell hidden, Vault door, Office screen and lamp, Lobby camera), all off under reduced motion; avatars shrink to fit their room; a Terms glossary in the "This game" rulebook; "Grab" is the coin control's label. Captions on the mockup artboards and the icon key under the rulebook artboard are review notes, not product UI. *Confirmed (owner, 7 Nov).*

### Owner decisions, 7 to 9 Nov (S3a)

- **A missed move lies low on the Rooftop** (design §3.3): no coins and no rings; it cools the hottest bell and escapes a bust like any Rooftop move. *Confirmed (owner, 19 Nov, #411).* The old sit-out path (a taped-off default room) was removed on 29 Dec, since nothing can tape the Rooftop.
- **A drawn event card that can't apply is redrawn,** seeded, from the cards that can apply (Lockdown with no room to close, Shift change with the Vault taped off), so a flip always lands a card and the 4-in-10 chance holds (§13, #174). *Confirmed (owner, 8 Nov).*
- **Alibis** (design §10.1): an alibi is posted only in its round's alibi window, never for an older round, and can't be changed: one alibi per player per round. *Confirmed (owner, 13 Nov).*

### Owner decisions, 10 to 14 Nov (the S4 test-deploy playtest)

- **Rings** (design §3.1, §5): every coin rings once, the Lobby included (owner, 19 Nov, #411). Bells have 5 bulbs [tunable], all lit is still safe, and a raid comes when a ring goes past the last bulb (owner, 19 Nov, #411). Security has no bell: the Rooftop and Security show an icon, not bulbs (#414). *Confirmed (owner, 11 Nov, #259; updated 19–20 Nov).*
- **The move** (§3.2): tap a coin to pick it up and tap or drag it into either bag; the room's last coin can be taken. *Confirmed (owner, 11 Nov, #232).* Every coin starts in the Grab row and both bags start empty; a coin room still needs at least 1 coin in a bag to lock in. *Confirmed (owner, #288; 15 Nov).*
- **Seat colours:** every player in a game has their own avatar colour, the same on every client for the whole game. *Confirmed (owner, 11 Nov, #261).*
- **Bots are not labelled:** a bot seat is named `<Name>B` (e.g. RiyaB), with no "Bot" word. *Confirmed (owner, 11 Nov, #260, #247).*
- **Every lock-in is final** (§3.2, §10.1): the engine refuses a second move or alibi in a round. The action button names the next step and turns into the window's countdown. *Confirmed (owner, 16 Nov, #344).*
- **Bots: the engine decides, a phrase catalog talks, the LLM only reads people** (design §15.2, §16, §19.3). *Confirmed (owner, 20 Nov, #443, #445); this replaces the LLM-led talking-bots plan of 16 Nov (#340), which was built on 16–18 Nov and then reworked.*
  - The mechanical bot makes every bot decision, always. No LLM decides anything for a bot, and bots keep no private notes.
  - Bots always talk in crew chat from pre-written catalog lines (`packages/content`) by kind and voice; no LLM writes a bot line. Every line is a game fact from the bot's own view (facts only, no trash talk: owner, 18 Nov, #401). No accusation before a round has resolved.
  - The LLM's only job is reading people's crew messages: one small structured call per message files it as a sighting, warning, question, plan or split offer for the bots, or as nothing. Without an LLM set up, bots still play and talk.
  - DMs are not for bots: a person can't DM a bot and bots never DM people; bots whisper only to each other. There is no Talking bots setting.
  - Bots plan rooms together before speaking, share a room's rings by an even split, and lock in after the people.
  - One **Add bot** button with a hidden random personality × voice; stand-ins talk from the catalog too. Bots stay unlabelled. The sim and CI never call an LLM.
- **Landing:** no top-bar Sign in button (it duplicated "Sign in with Google"). *Confirmed (owner, #264).*
- **Laptops** use the full width, capped at about 1920 px. *Confirmed (owner, #234).*
- **The game Menu** holds the host controls, a new host action **End game early** (the game stops with no winners), and a Rulebook entry. *Confirmed (owner, #239, #233).*
- **Which panel shows first** (§15.6): no sheet opens on entry; the phone tabs and the laptop's first panel come from one ordered list (the owner's, #238, less the Case tab removed 30 Dec). *Confirmed (owner, 14 Nov, #238).*

### Owner decisions, 18 to 20 Nov (the second playtest, merged by hand)

- **Early end** (§4, §10.1, §17.3): once everyone has acted, the round and alibi windows drop to **10 s** unless less is left. *Confirmed (owner, 18 Nov, #397).*
- **Skip** (§17.3): every player can tap to skip the rest of a timer once nobody owes an act in the window; a tap can be taken back until the skip happens; the button is hidden while an act is pending and disabled while paused. *Confirmed (owner, 20 Nov, #446).*
- **The crew card** shows who has locked in and who has posted an alibi. *Confirmed (owner, 18 Nov, #399).*
- **The countdown bar** keeps its real rate, with a marching hatch to show it is running, and an early end refills it over its 10 s. *Confirmed (owner, 18–19 Nov, #395, #406).*
- **The top bar shows your Pocket** (stash above the share), not your stash. *Confirmed (owner, 19 Nov, #422).*
- **Security's cameras** count the coins taken from the watched room, seized ones included, privately to the watcher (§3.1). *Confirmed (owner, 19 Nov, #416).*
- **Learn the game has no clock** on the windows the player acts in (planning, alibi). *Confirmed (owner, 19 Nov, #424).*
- **Crew chat** shows players' actions only from an allowlist (now only the end of the job); bells, raids, events and round lines are off the feed. *Confirmed (owner, 19 Nov, #432).*
- **The board's bells show the cooldown** when the next round starts. *Confirmed (owner, 20 Nov, #444).*
- **This round** shows a short recap of what the round did (raids, Wanted, Rooftop cooling) and what only you saw (your cameras), in full until the next planning, then as a closed "Last round" block. *Confirmed (owner, 20 Nov, #447).*

### Owner decisions, 30 Dec (cleanup for the redesign)

- **Removed:** roles and powers, perks and the black market, the Inside tip card, meetings, votes, shakedowns, emergencies, Bail and protection, trust marks, notes and pins, the case board (leads, ⚠ checks across rounds, liar score, alibi grid, Coins by round), "While you were away", and the secret visibility level. The other event cards stay. *Confirmed (owner, 30 Dec).* The redesign may bring some back; until then the code holds none of it.
- **One live pace:** a game is one sitting; every game uses the 1-hour timings (round 5 min, early end 10 s, alibi 20 s, extend 2 min). No session-length setting. *Confirmed (owner, 30 Dec).*
- **The round's card keeps one check:** a room that rang this round with nobody on the card "doesn't add up" (a dashed clay glow). It reads only that round. *Confirmed (owner, 30 Dec).*
- **Learn the game is trimmed to match** (no role, black market or vote steps); the redesign rewrites it later. *Confirmed (owner, 30 Dec).*
- **Kept until the final rules:** sightings, the round cap, cooling and one ring per coin. *Confirmed (owner, 30 Dec).*
- **The sim suite report is format 2:** no role or perk gates (G5, G7) and no shakedown accuracy. *Provisional (30 Dec).*
- **Stored games from before the cleanup can't be opened** (their logs hold `roleDealt` and `shopDealt`, which no longer fold), per "No backward compatibility": the deploy backs up and clears them (`docs/deploy.md`). *Confirmed (owner, 4 Nov rule).*
- **Deleted docs:** `docs/archive/`, `docs/advanced.md`, `docs/balance/baseline.json`. *Confirmed (owner, 30 Dec).*

### Readings (PM and reviewers, 4 to 9 Nov)

- **Missing:** "N coins went missing" = coins taken (excluding seized) − coins handed in that round, never negative. *Confirmed (owner, 6 Nov).*
- **Events** (§13): Lockdown picks only open rooms; the 4-in-10 chance is a content constant, not a `ContentOverrides` key, until the S5 suite needs to sweep it. *Provisional (#174, accepted in review).*

## Balance

- **Targets are set in S1 (`docs/design.md` §21, accepted by the owner, 6 Nov, as starting targets) and tuned once in S5** on the Sim suite workflow, never babysat in chat: heist success, raid and bust rates and Rooftop stalls, and the share of whole-crew wins. The S5 pass writes a fresh baseline; re-run after any rule, number or bot change. *Confirmed.*
- **A check passes or fails only when its whole 95% interval is in or out of the target;** otherwise it is inconclusive. *Confirmed.*

## Social layer

- **Lock-in marks and presence are public** (who has locked in or posted an alibi, never what; online dot and last seen). **Windows end early once everyone has acted:** 10 s later (owner, 18 Nov, #397). *Confirmed.*
- **Discussion can happen anywhere** (in-app chat and DMs, WhatsApp, in person); verified evidence cards keep facts trustworthy. *Confirmed.*
- **No player elimination;** nobody loses their seat. *Confirmed.*

## Server and timing

- **Node + Fastify + Postgres (`pg`), PGlite** for tests and zero-setup dev; plain SQL, add-only numbered migrations, no ORM. Replay inputs are `json`, not `jsonb` (key order must survive). *Confirmed.*
- **One server process** (per-game lock, in-memory rate limits, scheduler). *Confirmed.*
- **Sign-in:** invite link + nickname (guests may host), plus Google for a persistent identity (on when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set). *Confirmed.* Also confirmed (owner, 6 Nov): the redirect URI from env (`GOOGLE_REDIRECT_URL`, else `PUBLIC_ORIGIN` + `/api/auth/google/callback`), never the Host header; the account's seat is kept on a same-game clash; display name `name` → `given_name` → "Crook"; scopes `openid profile` (no email: a player is keyed by Google's stable `sub`, which is enough for game history and future leaderboards; email only if notifications need it later); `prompt=select_account`.
- **Scheduler reconciles, never schedules by events:** `planDeadlines` lists what the state calls for, one rule per kind in `DEADLINE_RULES`; a restart changes no due time; refused deadlines are dropped, other failures retried with backoff. *Confirmed.*
- **No timing leaks:** a view is pushed only when it changed; bots act only when their own view changed. *Confirmed.*
- **Bots act inside the game lock,** before the new view reaches anyone. *Provisional (owner, 10 Nov).*
- **E2E game seeds:** outside production a start request may name the game's seed (`POST /games/:id/start {seed}`, server dep `seedFromRequest = !config.production`); production ignores it, so no host can choose a seed. Every e2e game starts on one shared default seed unless a spec pins its own. *Provisional (#226, #283, accepted in review).*
- **Host controls** (#54), *confirmed (owner, 6 Nov)*: players can still act while paused (only the clocks stop); Extend adds 2 minutes to planning, no cap; replace a seat with a bot only after 2 missed rounds in a row, never the host's seat, a random hidden personality and voice (owner, 16 Nov, #346), handed back by the host or the seat's player; lobby kick of any non-host seat. The controls live in the game Menu (owner, #239). **End game early** is an `aborted` phase and a `gameAborted` event, not an Outcome, so no ending code sees winners; the host confirms by tapping twice; ending an already-ended game changes nothing (200), a lobby game is refused (409). *End game early: provisional (#239, accepted in review).*
- **Bot names:** the reserved names are the generated set (the themed list plus `<digits>B`), not "ends in B", so a human Bob or Caleb is fine and a human may be called "Bot". The lobby's bot chip shows no personality (owner, 16 Nov, #346). Bots already seated in stored games keep their old names. *Provisional (#260, accepted in review).*
- **Bot suspicion** (§19.3): from the bot's own view, one point a doubt (alibis against what it saw, the Audit card, Security's count), plus whispers and people's notes on the same scale. *Provisional (owner, 30 Dec: no longer the case board's score).*
- **Bot chat limits** (§16): each bot posts at most **5 lines per window** between two game events, whispers aside; a bot line is at most **5 words and 80 characters** with its slots filled, dropped rather than cut; a bot never repeats one of its last 5 lines. The per-window count is in memory (a restart mid-phase restarts it). A question to everyone is answered by at most 2 bots, in an order drawn from the secret seed. *Confirmed (owner, 18–19 Nov, #383, #386); the details are provisional (#443).*
- **Planning together** (§15.2, §19.3): the bots settle rooms and grabs among themselves before anyone speaks, in an order drawn from the hidden crew seed and the round; they whisper their plans to every other bot, then say them in crew chat 1–4 s apart. People's stated plans and split offers count against a room's budget; only a person's told number is padded by distrust. A room lie is rare (about one lie in ten) and claims a no-coin room; with a witness the liar tells the truth. Bots lock in after the people, with a hard stop 5 s before the deadline; stand-ins plan with what they're told and are never waited for. *Confirmed (owner, 20 Nov, #445); the details are provisional (#445, accepted in review).*
- **What the LLM reads** (§19.3): one structured-output call per person's crew message (never a DM, a bot's line or a whisper), held to this game's player and room ids; typed text is quoted as data and can only become a note. Notes are kept with the message, server-only. *Confirmed (owner, 20 Nov, #443).*
- **Bot-to-bot whispers** (§19.3): each bot's plan goes to every other bot; besides that, a bot with something to pass on sends one sighting or warning a round to the bot it suspects least, and a liar may lie. People see only the DM notice (n·(n−1) a round when notices are on). Stand-ins never whisper. *Provisional (#352, #445, accepted in review).*
- **Bot identity** (§15.1, §16): Add bot takes no personality, and no lobby or game response names a bot's personality or voice; both are drawn at the start by `drawBotIdentity(seed, seat)`. A stand-in draws from the seed, its seat and the round it takes over. Voices are content (`voices.ts`), facts only, with banned words in `BOT_BANNED_WORDS` (#401). There is no Talking bots setting; a game stored with it opens without it (#443). *Provisional (#346, #443, accepted in review).*
- **The LLM layer** (§19.4, `apps/server/src/llm/`): one interface with Anthropic, OpenAI (and DeepSeek through it) and Gemini adapters over plain `fetch`; one model, `LLM_PROVIDER` and `LLM_MODEL`, with keys only in server env (`docs/deploy.md`). An unpriced model stops the server starting (`prices.ts`). `LLM_OFF=1` is the kill switch. One cost total per game in `llm_costs` (migration 023 dropped the sub-totals). Anthropic calls run with thinking off on Haiku (#402). The adapters still carry tool-call and cache-prefix support that no caller uses. *Provisional (#345, #443, accepted in review).*
- **Chat** is server-only, plain text, random UUID ids, 500 characters, 8 per 10 s; DM notices on by default. *Confirmed.* Bots talk in crew chat from the catalog and whisper to each other; DMs are for people only (owner, 20 Nov, #443).
- **One origin:** the server serves the built web app, the API (a leading `/api` is stripped) and the sockets, so a client route must not equal an API `GET` route. `NODE_ENV=production` means secure cookies, trusted proxy and no dev stub. *Confirmed.*

## Web and UI

- **Web-first launch:** the browser app is the product, responsive from 360 to 1280 px, ≥ 44 px targets for mouse and touch, no hover-only interaction, safe-area insets, installable as a PWA. Native apps come later in **Flutter** as thin clients. *Confirmed.*
- **One look everywhere:** the hand-drawn notebook style (`docs/ui-style.md`) from the shared kit and `theme.css` tokens only; style from CityRT, never its logo, name or art. *Confirmed.*
- **React + Vite, no router, state or UI library;** committed woff2 fonts (Pangolin, Inter); our own sketch-frame generator; `/dev/gallery` shows every component and is dev-only. *Confirmed.*
- **Art:** our own SVG bank cutaway in side view, stacked layout on phones, gumdrop crooks. *Confirmed.*
- **The web app imports engine and content for types, names and numbers only;** no game logic runs in the browser beyond reading the view. *Confirmed.*
- **Part B presentation** (one screen, info on everything, "This game" rulebook, Tips on by default per user; the case board went 30 Dec) is agreed in `docs/simplified.md` Part B; the S2 mockups are approved (see "Owner decisions, 7 Nov" above). *Confirmed.*
- **Layout shell** (design §15.6): phones and tablets (below 1024 px) share one layout, and 1024 px is the laptop breakpoint. The live game runs in `GameShell`: laptops show one left panel at a time (side tabs; switching unmounts it, so the chat keeps drafts, read marks and the unread count in `useGameChat` but not thread or scroll); Both layouts take their order from the one `panels` list in `Game.tsx`, so that one list decides the phone tabs and the laptop's first panel; the order itself is the owner's (#238). Laptops fill the width up to a 1920 px layout token; the side columns keep 296 and 326 px and the extra goes to the board. *Provisional (#153, #200, #234, accepted in review).*
- **Board art** (§5, §15.6): a taped room shows no bell and counts down the rounds still closed, the round being planned included; the bell preview (`ringsOf`) shows only on your picked room during planning; the bank pile is `bank ÷ (coinsPerPlayer × crew)`; the bell colour ramp spreads over however many bulbs content sets. *Provisional (#199, accepted in review).*
- **The move** (§3.2): the share preview reads "Your N duffel coins add about X to each share" (N ÷ crew, one decimal); cutting the grab removes pocket coins first; the room buttons stay in the move panel as the tap path when a sheet covers the board. The Grab row is the room's coin pile, and a tap on a coin in another pile drops the held coin there. *Provisional (#201, #232, accepted in review).*
- **The alibi window and card UI** (§4.2, §10, §15.5): after a round comes the alibi window; the last round has no window and the reveal shows where everyone was. The pop-up can't be dismissed (no other way to post) and closes on posting or when the window ends; its countdown bar runs on `ALIBI_WINDOW_MS`. On the card, avatars sit 28 px apart, a room's wall colour is mixed 60% with paper, a room "rang" when it has more lit bulbs than after the previous round's cooling and a room that rang with nobody on the card gets the round-only "doesn't add up" glow (owner, 30 Dec). The reveal's card is read-only. *Provisional (#294, accepted in review).*
- **Seat colours** (owner, #261): the seat number fixes the colour (no database column), so a reused free seat stays unique. One palette, `--crew-1` to `--crew-12`, colours the avatar and the crook's body alike, with cream initials readable on all 12; `seatOf` reads engine ids as `p<n>`. *Provisional (#261, accepted in review).*
- **The honesty meter** is the fourth stat in the top strip, on its own row at 960 px and below. *Provisional (#291, accepted in review).*
- **Teaching pop-ups** (§15.6, §20.6): seen lessons are stored per player id in the browser (a new device re-shows a lesson once); lessons fire only for about the last two rounds; four lessons (raid, one star from a bust, missing coins, bell); none after the game ends; "Turn tips off" in the pop-up saves Tips off. *Provisional (#217, accepted in review).*
- **The action button and countdown** (§15.6): the countdown bar shows the share of the window really left: every deadline the server sends carries its length (`length_ms`), so a screen opened mid-window or after a reload is right, and the alibi pop-up uses the same bar (#361). "Grab from <Room>" and "Pick a room" open the This round sheet. A coin-free locked move reads "Grabbed from Rooftop: no coins here." The HUD stats are one centred block, keeping their shared baseline. *Provisional (#344, #361, accepted in review).*
- **The rulebook layout:** every section is boxed; one full-width column at 768 px, two at 1024, three only from 1200 px. *Provisional (#356, accepted in review).*
- **Tips** are a per-user setting (default on) toggled on the landing page, which now always calls `/me`; `PATCH /me` updates the user's one field. An open InfoTip follows its "i" on scroll and resize, and closes when the "i" is fully out of view. *Provisional (#157, #158, accepted in review).*
- **Day, dusk and night** follow thirds of the round cap, not acts. *Provisional (#172, accepted in review).*
- **Learn the game** (§14): 10 coins a player and a 6-round cap [tunable], on the one live pace (§17.1). `POST /games/learn` creates and starts the game in one call (no lobby). `ruleset` is optional in the config, absent meaning `simplified`, so running games' logs still replay. The guide shows whatever the Tips setting is and has no "Turn tips off". Its scripted bot chat lines are static client-side text, not facts from the game, shown at their guide steps and not stored (they show again after a reload); no LLM call. Its 3 bots are fixed Opportunists, kept when Add bot went random so the scripted lessons stay predictable. No clock runs on the windows the player acts in (owner, 19 Nov, #424). *Provisional (#111, #346, #353, accepted in review).*

## Ops and deploy

- **Hosting: AWS Lightsail,** https://skimjob.duckdns.org, on the owner's box, shared with another app (Arcway) that no Skimjob step may touch. systemd service, releases with a `current` symlink, nginx, Postgres, weekly `pg_dump`. Built on the Mac and uploaded by hand; nothing deploys from CI. Runbook: `docs/deploy.md`. *Confirmed.*
- **The repo is public,** so nothing secret or connection detail is ever committed. *Confirmed.*
- **GitHub Actions is shut down** (owner, 18 Dec): no workflow runs on GitHub, after the EssenKay-Studios organization was flagged for bot activity on 18 Nov. The checks run locally: `pnpm precheck` (static checks, `test:scoped` and changed e2e specs), `pnpm test` for the full unit suite and the e2e suite on the Mac. `scripts/scope.mjs` still picks the scoped tests and e2e tags. *Confirmed.*
- **The test suite** (owner, 28 Dec): one unit-test file per feature, with no separate QA files (the 159 `.qa.` test and spec files were deleted), and e2e cut to three full-game runs: `game.spec.ts`, `game.responsive.spec.ts` and `learn.spec.ts`. Feature tags, `features.json`, `scope.mjs --check` and the e2e shards are gone: any app or package source change runs the whole e2e suite. *Confirmed.*
- **Legacy tests cleared** (owner, 29 Dec): the unreachable sit-out path (a missed move whose default room is taped off) is gone from the engine, the case board, the reveal and the move panel, with its tests: a missed move always lies low on the Rooftop and `defaultMoveAssigned.move` is never null. The unused background-command helper (`scripts/bg.sh`) and the e2e seed check are deleted. The two pinned-number kits are merged into `numbers.testkit.ts` (`PINNED_NUMBERS`, `NO_RAIDS`): scripted rule tests keep pinned numbers so balance changes don't break them; moving them onto today's numbers broke 19 scenarios. *Confirmed.*
- **R7 is built straight on `main`** with no integration branch, flags or kept R6 path; the live game has no real players. Replace, don't add; docs say only what is true now; no placeholders for later versions. *Confirmed.*
- **Out of scope for R7:** Skimjob Advanced, M3 and M4, the parked M2-14 and M2-15. *Confirmed.*

## Pipeline and git

- **The agent pipeline is shut down** (owner, 18 Dec): no runner, no labels starting work, no cloud jobs. Pipeline v3 (the label-driven runner, the merge gate and the cloud runner, 12 Nov to 18 Nov) is in git history. Since 18 Nov work runs by hand from the Mac: a Claude Code session builds a change, the local checks run, an independent agent reviews it, and it is squash-merged into `main`. *Confirmed (owner, 18 Nov and 18 Dec).*
- **Ticket tracking is moving to Notion** (owner, 18 Dec); until it has moved, the open GitHub issues are the list. Rules and decisions stay in the repo. *Planned.*
- **Commits are authored as karthik24iyer <karthik24iyer@gmail.com>, with no AI attribution lines.** *Confirmed (owner; #267).*
- **Testing:** run the static checks, the unit tests a change needs and the e2e specs it adds or changes (×3) while building, and the full suite before a merge; long commands run in the foreground, with at most 3 e2e runs per machine; never skip or disable a test. *Confirmed (owner, 10 Nov; unchanged by the shutdown).*
- **`openPanel` waits for the sheet's slide-up** in every e2e spec (the one place all callers go through), so a target is never measured mid-transform. *Provisional (#226, accepted in review).*
- **Theme lint is a frozen baseline** (`pnpm lint:theme`): a file's raw colours, fonts, shadows and radii may only fall; named colours count too, but only on colour-taking properties (so `animation: white-flash` passes). Playwright always starts its own servers, so a port clash fails loudly. *Provisional (#161, #168, #190, accepted in review).*
- **Vitest yields after every test** (`vitest.setup.ts`), so a long file of CPU-bound tests can't hit the 60 s "onTaskUpdate" timeout; fewer workers or ignoring the error were rejected. *Provisional (#171, accepted in review).*
