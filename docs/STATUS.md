# Status

_Last updated: 30 Dec 2026._

## Where things stand
- **Specs:** `docs/design.md` is the single rules spec (R7 Simplified); `docs/simplified.md` is the plan. Current decisions: `docs/decisions.md`. A game redesign is under way in another chat; the 30 Dec cleanup cleared the code for it.
- **Content** 0.30.0.
- **Live** (`docs/deploy.md`): deployed by hand from the Mac. The last recorded deploy is commit fc5768c (10 Nov 2026); later hand deploys of `main` weren't recorded here, so note the commit after each deploy. Google sign-in on; no real players, so R7 is built straight on `main`.
- **Mockups:** the [approved S2 mockups](https://claude.ai/artifact/QtmuUsTX9aFxiESdDQHzEp) (owner, 7 Nov) are the S4 reference for wording and behaviour; their artboard captions and the icon key are review notes, not product UI. Agents can't open claude.ai artifacts, so a UI ticket carries its mockups on a never-merged `mockups/<issue>` branch (PNGs, a README and the source HTML; e.g. `mockups/245`), with the fetch commands in its Mockup field.
- **S4 is merged,** S4.10 Learn the game included (14 Nov). So are the owner's playtest tickets from the 10 Nov test deploy that have landed since:
  - the move's tap and drag, and 5-bulb bells where every coin rings;
  - one colour per seat and `<Name>B` bot names;
  - host controls, End game early and the Rulebook in the game Menu, and the full laptop width;
  - which panel shows first on phones and laptops.

  The live game runs in `GameShell`.
- **Alibis** (owner, 13 Nov; #294 and #258 merged): there is no shared board while planning. Alibis come only from the pop-up in the 20-second alibi window after each round, and each round has a snapshot card (design §10).
- **Every lock-in is final** (owner, 16 Nov, #344): a move or alibi can't be changed once sent, and the action button turns into the window's countdown.
- **Second playtest (18–20 Nov, merged by hand):** windows end 10 s after everyone has acted, and every player can Skip the rest of a timer; the crew card ticks alibis; the Lobby rings, a raid comes past the last bulb and a missed move lies low on the Rooftop; the top bar shows your Pocket; Security's cameras count coins; room bell icons and the round recap. Details: `docs/decisions.md` "Owner decisions, 18 to 20 Nov".
- **Bots** (owner, 20 Nov): the engine makes every bot decision, a phrase catalog talks (facts only, 5 lines a window, 5 words a line), and the LLM's only job is reading people's crew messages as notes for the bots. Bots plan rooms together, share a room's rings and lock in after people. DMs are for people only. This replaced the LLM-led talking-bots plan (#340) built on 16–18 Nov.
- **Cleanup (28–30 Dec):** the tests were cut to one file per feature and three e2e runs; legacy paths went; then, for the redesign, roles, perks and the black market, the Inside tip card, meetings, votes, shakedowns, emergencies, Bail, trust marks, notes and pins, the case board, "While you were away" and the multi-day sessions were removed, and every game runs at one live 1-hour pace. Sightings, the round cap, cooling and one ring per coin wait for the final rules. Deploying it needs the older games backed up and cleared first (`docs/deploy.md`). Details: `docs/decisions.md` "Owner decisions, 30 Dec".
- **GitHub** (owner, 18 Dec): the EssenKay-Studios organization was flagged for bot activity on 18 Nov. GitHub Actions and the agent pipeline are shut down (git history keeps the old one); checks run locally (`docs/testing.md`). Ticket tracking is moving to Notion.
- **Open:** 17 GitHub issues until the move to Notion: the balance pass (#162) and baseline, quiet hours, whisper tuning, the LLM live check, the talking-bots umbrella (#340, superseded) and 11 older UI and polish tickets.
- **S5** is closed (owner, 16 Nov): the final dead-code sweep is done, the balance pass is parked, and the owner deploys and playtests by hand.

## Tasks, follow-ups and owner questions
- **Until the move to Notion:** the open GitHub issues in [R7 Simplified](https://github.com/EssenKay-Studios/Skimjob/milestone/1). The private board (project 2) and the agent labels are no longer used.
- Rules and decisions stay in the repo: `docs/design.md`, `docs/decisions.md`, `docs/simplified.md`. A change's own decisions are folded into `docs/decisions.md` when it merges.

Record: M1 (engine, simulator, bots), M2-1 to M2-13 (server, web, chat, Google sign-in, host controls) and R6 are built and live; M2-14 and M2-15 are parked. History: git and the PRs.

## Engineering notes (standing rules)
- **Engine:** handlers draw randomness only through the `Draw` that `handleCommand` passes them (`withRng` appends `rngAdvanced`); never read `state.rng`. New commands go in `HANDLERS` (`handle.ts`) and return a reason string to refuse; `applyEvent` throws on unfolded event types, so add cases in `reduce.ts`. Every ending goes through `gameEnded` (`end.ts`); any new place that starts a round uses `startRound`. Draw only when a rule needs it, so games that skip the rule keep their stream. `deck.ts` has one `applies()` seam for "this card can apply now"; a new event card adds its case there, and the redraw rule (§13) uses it.
- **Public statements and notices:** every player statement is one `said` event (`statement` of kind `alibi`); a new kind goes in that union, not in a new event type. Alibis are accepted only in their round's alibi window (an engine phase the server closes like a round, no wall time). Any future anonymous public notice must be released in an order that carries no information, never the order players acted.
- **Views and leaks:** clients and bots get only `viewFor()` (a deep copy). A view's `seq` counts only what that player can see; never send a full-log index, `games.config` (has the seed) or `game_events.idx`. A new state field a view shows is added to `viewFor` by hand, and `view.leak.test.ts`'s scrub must hide it if private. `samples.ts` needs one sample per event and command type (the compiler enforces it).
- **Server:** `command.player` always comes from the session. Run commands as `store.withGameLock(id, …load → handleCommand → append…)`. Deadlines go through `app.live.system` and the scheduler's `reconcile`; never write `deadlines` by hand. A new deadline kind gets one entry in `DEADLINE_RULES`. A view is pushed only when it changed and bots act only when their own view changed (no timing leaks). A command's `{ ok }` reply goes out before its pushes, so tests reading views right after need a barrier. The server must stay one process (per-game lock, scheduler). Migrations are add-only. Outside production `POST /games/:id/start {seed}` names the game's seed; e2e pins one with `startGame({ seed })` when a spec needs a known path.
- **Tests:** scripted rule tests pin their numbers through `numbers.testkit.ts`; tests of the shipped numbers read `@skimjob/content`. seed-swept tests (`view.leak`'s `scrub-…` seeds) must be re-picked whenever a change adds or removes an RNG draw, and must still reach every event. `vitest.setup.ts` yields a macrotask after every test, so long files of CPU-bound tests don't hit vitest's 60 s `onTaskUpdate` timeout (#171); keep it, and keep each test well under 60 s.
- **Chat:** stored and sent exactly as typed; render as text only (never `dangerouslySetInnerHTML` or markdown). Message ids are random UUIDs. The rate limit is in memory per process, and so are the bots' per-window line counts. Bot lines come only from the content catalog (`voices.ts`); no LLM writes chat. DMs to or from bots are refused.
- **LLM:** every provider call goes through `apps/server/src/llm/` (one interface, one model, env-only keys, a price for every model, one cost total per game). Its only caller reads people's crew messages into notes (`read.ts`); typed text is data and can only become a note. Tests use the fake client and never call a real provider; the sim never calls an LLM. A bot's personality and voice come only from `drawBotIdentity` at the start and never reach a lobby or game response.
- **Database:** no `DATABASE_URL` = PGlite in `.pglite/` (`PGLITE_DIR=memory` for in-memory); tests share one PGlite per file; `pnpm test:pg` runs them on real Postgres.
- **Content:** numbers live in `packages/content`; tunables that should be overridable go in `ContentOverrides` and `validateOverrides`. After any rule, number or bot change, run the sim suite (`docs/testing.md`); there is no committed baseline until the S5 pass writes one.
- **Web:** frames use `<SketchFrame>` with a stable `seed`; new components go in `/dev/gallery`; e2e responsive specs cover 360–1280 px (add new screens to their route lists). A client route must not equal an API `GET` route (the server serves both on one origin).
- **Game layout:** the game screen is `GameShell` (`components/GameShell.tsx`): a new panel is one `ShellPanel` entry in `Game.tsx` with a `place` (`left` side tab, `centre`, `right`, or `sheet` for phones only) and, for phones, a `tab`. From 1024 px the panels are columns and side tabs; below it each is a bottom sheet from the tab bar, one open at a time. e2e reaches a panel with `openPanel` / `closePanel` (`e2e/setupGame.ts`; `openPanel` waits for the sheet's slide-up), never by clicking tabs directly, and whole-game loops on phones call `keepRoundOpen`.
- **Teaching pop-ups** (`TeachingPopup.tsx`) step aside for dialogs that need the player: none shows once the game has ended. e2e games switch Tips off for their humans (`startGame`); only the teaching specs opt in.
- **Player ids** match `/^[A-Za-z0-9_-]{1,32}$/` and are never `__proto__`/`constructor`/`prototype`.

## Upcoming milestones
- **The redesign** (another chat): its final rules land as their own changes.
- **M3** — mobile apps (Flutter), push notifications, quiet hours.
- **M4** — more content (museum, casino, events).
