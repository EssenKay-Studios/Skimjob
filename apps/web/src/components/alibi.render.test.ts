// Render checks for the alibi pop-up, the snapshot card, its key and the trust-mark pop-over. design §10
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SeatLook } from "../game/board";
import type { Snapshot } from "../game/snapshot";
import { AlibiPopup } from "./AlibiPopup";
import { CardKey, MarkPopover, SnapshotCard } from "./SnapshotCard";

const rooms = [
  { id: "vault", name: "Vault" },
  { id: "lobby", name: "Lobby" },
];
const popup = (round: number | null) => renderToStaticMarkup(createElement(AlibiPopup, { round, rooms, left: { text: "0:14", share: 0.5 }, onPost: async () => {} }));

describe("the alibi pop-up (design §10)", () => {
  it("asks where you were, with the countdown and a tile per room, and waits for a pick", () => {
    const out = popup(3);
    expect(out).toContain("Psst. Where were you?");
    expect(out).toContain("Round 3 alibi");
    expect(out).toContain("closes in <b class=\"num\">0:14</b>");
    expect(out).toContain("--left:50%");
    expect(out.match(/class="alibi__tile"/g)).toHaveLength(2);
    expect(out).toContain("Up to 3 coins"); // the room's note, from content
    expect(out).toMatch(/disabled=""[^>]*>.*Pick a room/);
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
    [{ id: "lobby", name: "Lobby", bell: 1, kind: "rings", raided: null, quiet: true, mark: null, crooks: [] }],
    [
      { id: "vault", name: "Vault", bell: 5, kind: "rings", raided: 4, quiet: false, mark: null, crooks: [{ player: "p1", kind: "says" }, { player: "p2", kind: "says" }, { player: "p3", kind: "fact" }] },
      { id: "office", name: "Office", bell: "hidden", kind: "rings", raided: null, quiet: false, mark: null, crooks: [{ player: "p4", kind: "says" }] },
    ],
  ],
  card: "shiftChange",
  taken: 11,
  missing: 4,
  powers: [],
};
const card = (marks = new Map<string, "trusted" | "liar">()) => renderToStaticMarkup(createElement(SnapshotCard, { snap, crew, me: "p1", marks, bulbs: 5, onMark: () => {} }));

describe("the snapshot card (design §10)", () => {
  it("puts one row per floor and each room's icon, name and bell (a raid chip in its place on a raided room)", () => {
    const out = card();
    expect(out.match(/class="snap__floor"/g)).toHaveLength(2);
    expect(out).toContain("Bell: 1 of 5 lit");
    expect(out).not.toContain("Bell: 5 of 5 lit");
    expect(out).toContain("Bell: hidden");
  });

  it("rings a said crook dashed and a no-alibi crook solid, and never offers a mark on you", () => {
    const out = card();
    expect(out).toContain('class="snap__crook snap__crook--says" aria-label="Ava says the Vault. Mark Ava"');
    expect(out).toContain('class="snap__crook snap__crook--fact" aria-label="Ben gave no alibi: in the Vault. Mark Ben"');
    expect(out).toMatch(/<span class="snap__crook snap__crook--says">/);
    expect(out).not.toContain("Mark Sam");
  });

  it("shows the raid, a quiet ring, the event and the missing coins", () => {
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

  it("rings who was with you thick black, puts ⚠ on anyone a check names, and shows your own take, private to you (§10.2, #378)", () => {
    const cell = (extra: object) => ({ round: 2, room: "vault", kind: "says" as const, withYou: false, warned: false, mark: null, ...extra });
    const cells = new Map([
      ["p1", cell({ take: { room: "vault", took: 3, duffel: 2, pocket: 1, seized: 0 } })],
      ["p2", cell({ withYou: true })],
      ["p4", cell({ room: "office", warned: true, withYou: true })],
    ]);
    const out = renderToStaticMarkup(createElement(SnapshotCard, { snap, crew, me: "p1", marks: new Map(), bulbs: 5, onMark: () => {}, cells }));
    expect(out).toContain('class="snap__crook snap__crook--says is-with" aria-label="Ava says the Vault, was with you. Mark Ava"');
    expect(out).toContain('aria-label="Cleo says the Office, was with you, doesn&#x27;t add up. Mark Cleo"');
    expect(out.match(/class="snap__warn"/g)).toHaveLength(1);
    const text = (h: string) => h.replace(/<[^>]+>/g, "");
    expect(text(out)).toContain("You: Vault · took 3 · 2 to the duffel, 1 in your pocket");
    // Without the board (the reveal), none of it.
    expect(card()).not.toMatch(/is-with|snap__warn|snap__mine/);
    const sat = renderToStaticMarkup(createElement(SnapshotCard, { snap, crew, me: "p1", marks: new Map(), bulbs: 5, cells: new Map([["p1", cell({ take: "satOut" })]]) }));
    expect(text(sat)).toContain("You: sat out");
  });

  it("badges a crook you marked", () => {
    const out = card(new Map([["2/p2", "liar"], ["2/p4", "trusted"]]));
    expect(out).toContain("Ava says the Vault, marked Liar");
    expect(out).toContain("snap__badge--liar");
    expect(out).toContain("snap__badge--trusted");
  });
});

describe("the card told true at the reveal (design §18)", () => {
  // Sam (you) told the truth; Ava said the Vault but was in the Office; Ben gave no alibi.
  const truth = new Map([["p1", "vault"], ["p2", "office"], ["p3", "vault"], ["p4", "office"]]);
  const out = renderToStaticMarkup(createElement(SnapshotCard, { snap, crew, me: "p1", marks: new Map([["2/p2", "liar" as const]]), bulbs: 5, title: "Round 2, the truth", truth }));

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

  it("is read-only: no mark buttons, no mark badges", () => {
    expect(out).not.toMatch(/<button[^>]*snap__crook/);
    expect(out).not.toContain("snap__badge");
  });
});

describe("the card's key (design §10)", () => {
  it("is closed by default, with its chevron button", () => {
    const out = renderToStaticMarkup(createElement(CardKey));
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("How to read the card");
    expect(out).not.toContain("was with you");
  });

  it("open: the rings, ⚠, your mark in one row and the tip, word for word (§10.2)", () => {
    const out = renderToStaticMarkup(createElement(CardKey, { defaultOpen: true }));
    expect(out).toContain('aria-expanded="true"');
    for (const t of ["says", "no alibi", "was with you", "doesn&#x27;t add up", "your mark (or"]) expect(out).toContain(t);
    expect(out.match(/<li>/g)).toHaveLength(5);
    expect(out).toContain("Tap a crook to mark them Trusted or Liar. Only you see your marks, and they go in your case board.");
  });
});

describe("the trust-mark pop-over (design §10)", () => {
  const pop = (mark: "trusted" | "liar" | null) => renderToStaticMarkup(createElement(MarkPopover, { name: "Ava", mark, anchor: null, onPick: () => {}, onClose: () => {} }));
  const labels = (out: string) => [...out.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);

  it("offers the two states it isn't in", () => {
    expect(labels(pop(null))).toEqual(["Mark Ava Trusted", "Mark Ava Liar"]);
    expect(labels(pop("trusted"))).toEqual(["Clear your mark on Ava", "Mark Ava Liar"]);
    expect(labels(pop("liar"))).toEqual(["Mark Ava Trusted", "Clear your mark on Ava"]);
  });

  it("adds one hint line when you saw them in your room but their alibi says elsewhere; nothing is marked until you tap (§10.3)", () => {
    const out = renderToStaticMarkup(createElement(MarkPopover, { name: "Ben", mark: null, anchor: null, onPick: () => {}, onClose: () => {}, hint: "You saw Ben in the Office." }));
    expect(out.replace(/<[^>]+>/g, "")).toContain("You saw Ben in the Office. Liar?");
    expect(pop(null)).not.toContain("markpop__hint");
  });

  it("names the crook in a tag, as a light-dismiss popover", () => {
    const out = pop(null);
    expect(out).toContain('popover="auto"');
    expect(out).toContain('<span class="markpop__name">Ava</span>');
  });
});

describe("alibi styles", () => {
  const code = readFileSync(new URL("./alibi.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("keep every crook, mark button, tile and the key's button a 44 px target", () => {
    for (const sel of ["snap__crook", "markpop__btn"]) expect(code, sel).toMatch(new RegExp(`\\.${sel}\\s*\\{[^}]*width: 44px;[^}]*height: 44px`));
    for (const sel of ["alibi__tile", "cardkey__btn"]) expect(code, sel).toMatch(new RegExp(`\\.${sel}\\s*\\{[^}]*min-height: 44px`));
  });

  it("break room names only at spaces: a room is never narrower than its longest word", () => {
    expect(code).toMatch(/\.snap__room\s*\{[^}]*min-width: min-content/);
    expect(code).not.toMatch(/overflow-wrap|word-break/);
  });

  it("draw the key in one size, with 16 px icons", () => {
    for (const sel of ["cardkey__chev", "cardkey__ring", "cardkey__mark"]) expect(code, sel).toMatch(new RegExp(`\\.${sel}\\s*\\{[^}]*width: 16px;[^}]*height: 16px`));
    expect(code).toMatch(/\.cardkey\s*\{[^}]*font-size: var\(--fs-key\)/);
  });
});
