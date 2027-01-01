// Render checks for the alibi pop-up, the snapshot card and its key. design §10
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SeatLook } from "../game/board";
import type { Snapshot } from "../game/snapshot";
import { AlibiPopup, type AlibiPopupProps } from "./AlibiPopup";
import { CardKey, SnapshotCard } from "./SnapshotCard";
import { Scoreboard, VoteLines, VotePanel } from "./VotePanel";

const rooms = [
  { id: "vault", name: "Vault", coins: 3 },
  { id: "lobby", name: "Lobby", coins: 1 },
];
const popup = (round: number | null, mine: AlibiPopupProps["mine"] = null) => renderToStaticMarkup(createElement(AlibiPopup, { round, rooms, mine, left: { text: "0:14", share: 0.5 }, onPost: async () => {} }));

describe("the alibi pop-up (design §10)", () => {
  it("asks where you were, with the countdown and a tile per room, and waits for a pick", () => {
    const out = popup(3);
    expect(out).toContain("Psst. Where were you?");
    expect(out).toContain("Round 3 alibi");
    expect(out).toContain("closes in <b class=\"num\">0:14</b>");
    expect(out).toContain("--left:50%");
    expect(out.match(/class="alibi__tile"/g)).toHaveLength(2);
    expect(out).toContain("3 coins");
    expect(out).toMatch(/disabled=""[^>]*>.*Pick a room/);
  });

  it("reminds you, privately, what you did, starts on your real room and marks the rooms that fit your hand-in (core §3.2)", () => {
    const out = popup(3, { room: "vault", took: 3, putIn: 1 });
    expect(out.replace(/<[^>]+>/g, "")).toContain("Only youYou were in the Vault: took 3, put 1 in the duffel.");
    expect(out).toContain("I was in the Vault");
    expect(out.match(/fits your/g)).toHaveLength(1);
    expect(out).toMatch(/Lobby<\/span><span class="alibi__note">1 coin<b class="alibi__fits">/);
  });

  it("has no close button: its only buttons are the tiles, the post and the InfoTip's own", () => {
    const buttons = [...popup(3).matchAll(/<button[^>]*class="([^"]*)"/g)].map((m) => m[1]!.split(" ")[0]!);
    expect(buttons.filter((c) => !c.startsWith("infotip"))).toEqual(["alibi__tile", "alibi__tile", "btn"]);
  });

  it("shows nothing while no window is open", () => {
    expect(popup(null)).not.toContain("Where were you");
  });
});

const crew = new Map<string, SeatLook>(["Sam", "Ava", "Ben", "Cleo"].map((name, i) => [`p${i + 1}`, { look: i, name, bot: false, tag: name.slice(0, 2) }]));
const snap: Snapshot = {
  round: 2,
  floors: [
    [{ id: "lobby", name: "Lobby", bell: 1, kind: "rings", raided: null, quiet: true, crooks: [] }],
    [
      { id: "vault", name: "Vault", bell: 5, kind: "rings", raided: 4, quiet: false, crooks: [{ player: "p1", kind: "says" }, { player: "p2", kind: "says" }, { player: "p3", kind: "fact" }] },
      { id: "office", name: "Office", bell: 2, kind: "rings", raided: null, quiet: false, crooks: [{ player: "p4", kind: "says" }] },
    ],
  ],
  card: "shiftChange",
  taken: 11,
  missing: 4,
  mine: { room: "vault", took: 3, duffel: 2, pocket: 1, seized: 0 },
};
const card = () => renderToStaticMarkup(createElement(SnapshotCard, { snap, crew, me: "p1", bulbs: 5 }));

describe("the snapshot card (design §10)", () => {
  it("puts one row per floor and each room's icon, name and bell (a raid chip in its place on a raided room)", () => {
    const out = card();
    expect(out.match(/class="snap__floor"/g)).toHaveLength(2);
    expect(out).toContain("Bell: 1 of 5 lit");
    expect(out).not.toContain("Bell: 5 of 5 lit");
    expect(out).toContain("Bell: 2 of 5 lit");
  });

  it("rings a said crook dashed and a no-alibi crook solid; nobody can be tapped", () => {
    const out = card();
    expect(out).toMatch(/<span class="snap__crook snap__crook--says">.*?aria-label="Ava says the Vault"/);
    expect(out.match(/snap__crook--says is-me/g)).toHaveLength(1);
    expect(out).toMatch(/<span class="snap__crook snap__crook--fact">.*?aria-label="Ben gave no alibi: in the Vault"/);
    expect(out).not.toContain("<button class=\"snap__crook");
  });

  it("shows the raid, a quiet ring (the round's \"doesn't add up\" check), the event and the missing coins", () => {
    const out = card();
    expect(out).toContain("After the alibis");
    expect(out).toContain("Round 2, as told");
    expect(out).toContain("raided −4");
    expect(out).toContain("rang, nobody says they were here");
    expect(out).toMatch(/class="snap__room is-raided"[^>]*data-room="vault"/);
    expect(out).toMatch(/class="snap__room is-quiet"[^>]*data-room="lobby"/);
    expect(out).toContain("Shift change");
    // design §10.2: the coins taken, then how many reached the duffel and how many never did.
    expect(out).toContain("11 coins</b> taken from the bank");
    expect(out).toMatch(/7<\/span> reached the duffel · <b class="num snap__lost">4 coins<\/b> never did/);
  });

  it("shows each room's head-count and flags only a room more players claim than were inside (core §3.3)", () => {
    const counted = (inside: number) => renderToStaticMarkup(createElement(SnapshotCard, { snap: { ...snap, floors: [[{ ...snap.floors[1]![1]!, inside }]] }, crew, me: "p1", bulbs: 5 }));
    expect(counted(1)).toContain("1 inside");
    expect(counted(1)).not.toContain("add up");
    expect(counted(0)).toContain("doesn&#x27;t add up");
  });

  it("shows your own grab, private to you (§10.2, #378)", () => {
    expect(card().replace(/<[^>]+>/g, "")).toContain("You: Vault · took 3 · 2 to the duffel, 1 in your pocket");
    // core §8: your hired hands' rooms too, when you have any.
    const hands = renderToStaticMarkup(createElement(SnapshotCard, { snap: { ...snap, mine: { ...snap.mine!, hands: ["office"] } }, crew, me: "p1", bulbs: 5 }));
    expect(hands).toContain("Your hired hand: Office");
  });
});

describe("the card told true at the reveal (design §18)", () => {
  // Sam (you) told the truth; Ava said the Vault but was in the Office; Ben gave no alibi.
  const truth = new Map([["p1", "vault"], ["p2", "office"], ["p3", "vault"], ["p4", "office"]]);
  const out = renderToStaticMarkup(createElement(SnapshotCard, { snap, crew, me: "p1", bulbs: 5, title: "Round 2, the truth", truth }));

  it("stamps each alibi TRUE or LIE, and none on a no-alibi fact", () => {
    expect(out).toContain("Every alibi, checked");
    expect(out).toContain("Round 2, the truth");
    expect(out.match(/snap__stamp--true/g)).toHaveLength(2);
    expect(out.match(/snap__stamp--lie/g)).toHaveLength(1);
    expect(out).toContain("Ava says the Vault: LIE");
  });

  it("draws each liar again, ringed under \"really:\" in the room they were really in", () => {
    expect(out).toMatch(/data-room="office".*?really:<\/span><span class="snap__liar">.*?Ava was really in the Office/);
    expect(out.match(/class="snap__liar"/g)).toHaveLength(1);
  });

  it("leaves out your own grab: the truth is everyone's", () => {
    expect(out).not.toContain("snap__mine");
  });
});

describe("the card's key (design §10)", () => {
  it("is closed by default, with its chevron button", () => {
    const out = renderToStaticMarkup(createElement(CardKey));
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("How to read the card");
    expect(out).not.toContain("cardkey__rows");
  });

  it("open: the two rings and the tip, word for word (§10.2)", () => {
    const out = renderToStaticMarkup(createElement(CardKey, { defaultOpen: true }));
    expect(out).toContain('aria-expanded="true"');
    for (const t of ["says", "no alibi"]) expect(out).toContain(t);
    expect(out.match(/<li>/g)).toHaveLength(2);
    expect(out).toContain("A room that rang with nobody saying they were there doesn&#x27;t add up.");
  });
});

describe("the scoreboard and the vote (core §3.3, §3.4)", () => {
  it("lists the highest share first, ties in seat order, with what the round did to each share", () => {
    const out = renderToStaticMarkup(createElement(Scoreboard, { crew, me: "p1", scores: [{ player: "p1", share: -1, change: -2 }, { player: "p2", share: 5, change: 3 }, { player: "p3", share: 5 }] }));
    expect(out.replace(/<title>.*?<\/title>|<[^>]+>/g, " ")).toMatch(/This round\s+Share\s.*Ava\s+\+3\s+5\s.*Ben\s+–\s+5\s.*You\s+−2\s+-1/);
  });

  it("offers every other player and Skip, never you, says what a miss costs and ticks who has voted", () => {
    const out = renderToStaticMarkup(createElement(VotePanel, { crew, me: "p1", claims: new Map([["p2", { room: "vault" as const, coins: 3 }]]), done: ["p2"], cost: 2, left: { text: "0:38", share: 0.5 }, onVote: () => {} }));
    expect(out.match(/class="alibi__tile vote-tile/g)).toHaveLength(crew.size);
    expect(out).toContain("Skip");
    expect(out.replace(/<[^>]+>/g, "")).toContain("Right: you take what they pocketed.Wrong: you pay them 2 coins.");
    expect(out).toContain('aria-label="says Vault, put 3 in the duffel"');
    expect(out).toMatch(/>3<\/text>.*?>\?<\/text>/);
    expect(out).toContain("1 of 4 voted");
    expect(out.match(/crook-avatar--ready/g)).toHaveLength(1);
  });
});

describe("the votes revealed (core §3.4)", () => {
  it("draws one line per vote, green and ticked when right, red and crossed when wrong, none for a skip", () => {
    const out = renderToStaticMarkup(createElement(VoteLines, { crew, me: "p1", votes: [{ voter: "p2", target: "p1", right: true }, { voter: "p1", target: "p3", right: false }] }));
    expect(out.match(/stroke="var\(--good\)"/g)).toHaveLength(1);
    expect(out.match(/stroke="var\(--bad\)"/g)).toHaveLength(1);
    expect(out).toContain("voted for You: right");
    expect(out).toContain("voted for Ben: wrong");
    expect(out.match(/>skip</g)).toHaveLength(2);
  });
});

describe("alibi styles", () => {
  const code = readFileSync(new URL("./alibi.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("keep every tile and the key's button a 44 px target", () => {
    for (const sel of ["alibi__tile", "cardkey__btn"]) expect(code, sel).toMatch(new RegExp(`\\.${sel}\\s*\\{[^}]*min-height: 44px`));
  });

  it("break room names only at spaces: a room is never narrower than its longest word", () => {
    expect(code).toMatch(/\.snap__room\s*\{[^}]*min-width: min-content/);
    expect(code).not.toMatch(/overflow-wrap|word-break/);
  });

  it("draw the key in one size, with 16 px icons", () => {
    for (const sel of ["cardkey__chev", "cardkey__ring"]) expect(code, sel).toMatch(new RegExp(`\\.${sel}\\s*\\{[^}]*width: 16px;[^}]*height: 16px`));
    expect(code).toMatch(/\.cardkey\s*\{[^}]*font-size: var\(--fs-key\)/);
  });
});
