// A bot's commands in each step, and its vote against the cost of a miss. core §3
import { describe, expect, it } from "vitest";
import { viewFor, type PlayerView } from "@skimjob/engine";
import { chooseVote, createBot } from "./bot";
import { PERSONALITIES } from "./personalities";
import { botRandom } from "./random";
import { game, reveal, run, type Turns } from "./testkit";

const honest: Turns = { ana: { room: "vault" }, ben: { room: "office" }, carl: { room: "office" }, dee: { room: "lobby" }, eve: { room: "serverRoom" }, fay: { room: "rooftop" } };
const bot = (player: string, seed = "b") => createBot({ player, personality: PERSONALITIES.greedy, seed });

describe("a bot acts once in each step — core §3", () => {
  it("moves, posts its alibi and votes, and waits once it has", () => {
    const start = game(6);
    const [move] = bot("ana").act(viewFor(start, "ana"));
    expect(move).toMatchObject({ type: "submitMove", player: "ana" });
    expect(bot("ana").act(viewFor(run(start, move), "ana"))).toEqual([]);

    const others = Object.keys(honest).filter((id) => id !== "ana");
    const alibiStep = run(start, move, ...others.map((player) => ({ type: "submitMove", player, move: { room: honest[player]!.room, pocket: 0 } })));
    const [alibi] = bot("ana").act(viewFor(alibiStep, "ana"));
    expect(alibi).toMatchObject({ type: "postAlibi", player: "ana", round: 1 });

    const voteStep = reveal(start, honest);
    expect(bot("ana").act(viewFor(voteStep, "ana"))).toEqual([{ type: "castVote", player: "ana", round: 1, target: null }]);
  });

  it("a raided bot does not vote, and is never voted for — core §3.4", () => {
    const state = reveal(game(6, "raid", { alarm: { bulbs: 1 } }), { ...honest, eve: { room: "vault", pocket: 2, alibi: "serverRoom" }, ana: { room: "office" } });
    const view = viewFor(state, "ana");
    expect(view.raided).toEqual(["ana", "ben", "carl"]);
    expect(bot("ana").act(view)).toEqual([]);
    for (let i = 0; i < 20; i++) expect(chooseVote(viewFor(state, "dee"), botRandom(`${i}`))).toBe("eve");
  });

  it("is deterministic, and refuses another player's view", () => {
    const view = viewFor(game(6), "ana");
    expect(bot("ana").act(view)).toEqual(bot("ana").act(view));
    expect(() => bot("ben").act(view)).toThrow(/ana's view/);
  });
});

describe("the vote — core §3.4", () => {
  /** Carl skimmed the Vault and claims the Office, where Ben really was. */
  const skim = reveal(game(6), { ...honest, carl: { room: "vault", pocket: 1, alibi: "office" } });
  const vote = (view: PlayerView, i = 0) => chooseVote(view, botRandom(`v${i}`));
  const missed = (view: PlayerView, missStreak: number): PlayerView => ({ ...view, me: { ...view.me, missStreak } });

  it("votes when certain, whatever a miss would cost", () => {
    expect(vote(missed(viewFor(skim, "ben"), 5))).toBe("carl");
  });

  it("guesses at even odds while a miss costs 1, and skips once it costs more", () => {
    const view = viewFor(skim, "fay");
    expect(new Set(Array.from({ length: 30 }, (_, i) => vote(view, i)))).toEqual(new Set(["ben", "carl"]));
    expect(vote(missed(view, 1))).toBeNull();
  });

  it("skips when nobody is suspect", () => {
    expect(vote(viewFor(reveal(game(6), honest), "ana"))).toBeNull();
  });
});
