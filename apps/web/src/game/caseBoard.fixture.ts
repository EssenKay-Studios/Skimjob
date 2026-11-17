// A hand-made case board for /dev/gallery and tests (design §15.4), the mockups' story:
// round 4 of 12, six players, you are Ana (p1). You were in the Office with Cy and Ben;
// Cy says Office, Ben says Security. The Vault rang with nobody claiming it.
import type { CaseData, GridCell, GridRow, Lead, RoomId } from "@skimjob/engine";

export const FIXTURE_LEADS: readonly Lead[] = [
  {
    id: "r4.room.office",
    kind: "room",
    round: 4,
    title: "Office",
    summary: "rang 2 · seen Ben, Cy · claimed you, Cy",
    bell: true,
    names: ["p2", "p3"],
    warnings: [{ kind: "seenElsewhere", names: ["p2"], text: "Said Security in R4; you saw Ben in the Office." }],
    facts: [
      { id: "r4.room.office:41", text: "Round 4: in the Office, you saw Ben and Cy.", trust: "seen", seq: 41 },
      { id: "r4.room.office:44", text: "Cy says they were in the Office in round 4.", trust: "said" },
      { id: "r4.room.office:42.bell", text: "The bell rang 2 times (2 lit).", trust: "fact" },
    ],
  },
  {
    id: "r4.room.vault",
    kind: "room",
    round: 4,
    title: "Vault",
    summary: "rang 3 · claimed nobody",
    bell: true,
    names: [],
    warnings: [{ kind: "tooLoud", names: [], text: "The Vault rang 3 times in R4; who was there can ring at most 0." }],
    facts: [{ id: "r4.room.vault:42.bell", text: "The bell rang 3 times (3 lit).", trust: "fact" }],
  },
  {
    id: "r4.haul",
    kind: "missing",
    round: 4,
    title: "3 coins went missing",
    summary: "11 taken · 8 reached the duffel",
    bell: false,
    names: [],
    warnings: [],
    facts: [{ id: "r4.haul:43", text: "Round 4: 11 taken, 3 coins went missing, 44 coins left in the bank.", trust: "fact" }],
  },
  {
    id: "r3.room.security",
    kind: "room",
    round: 3,
    title: "Security",
    summary: "claimed Ben",
    bell: false,
    names: ["p2"],
    warnings: [{ kind: "notSeen", names: ["p2"], text: "Said Security in R3; you watched Security and didn't see Ben." }],
    facts: [
      { id: "r3.room.security:30", text: "Ben says they were in Security in round 3.", trust: "said" },
      { id: "r3.room.security:mark.p2", text: "Ben lied about Security, round 3", trust: "mark" },
    ],
  },
  {
    id: "r3.market",
    kind: "market",
    round: 3,
    title: "Black market",
    summary: "Someone bought Soft shoes · 2",
    bell: false,
    names: [],
    warnings: [],
    facts: [{ id: "r3.market:28", text: "🛒 Someone bought Soft shoes (2 coins).", trust: "fact" }],
  },
  {
    id: "r3.room.vault",
    kind: "room",
    round: 3,
    title: "Vault",
    summary: "rang 2 · claimed Fin",
    bell: true,
    names: ["p6"],
    warnings: [{ kind: "tooQuiet", names: ["p6"], text: "The Vault rang 0 times in R3; Fin there should ring at least 1 with you." }],
    facts: [{ id: "r3.room.vault:31", text: "Fin says they were in the Vault in round 3.", trust: "said" }],
  },
];

const ROOMS: Readonly<Record<string, readonly (RoomId | null)[]>> = {
  p1: ["lobby", "office", "vault", "office"],
  p2: ["lobby", "vault", "security", "security"],
  p3: ["office", "office", "lobby", "office"],
  p4: ["vault", "lobby", "lobby", "lobby"],
  p5: ["serverRoom", "serverRoom", "rooftop", "serverRoom"],
  p6: ["rooftop", "rooftop", "vault", "rooftop"],
};
const cell = (player: string, i: number, extra: Partial<GridCell> = {}): GridCell => ({
  round: i + 1,
  room: ROOMS[player]![i]!,
  kind: player === "p5" && i % 2 === 1 ? "fact" : "says",
  withYou: false,
  warned: false,
  mark: null,
  ...extra,
});
const TAKES = [
  { room: "lobby", took: 1, duffel: 1, pocket: 0, seized: 0 },
  { room: "office", took: 2, duffel: 2, pocket: 0, seized: 0 },
  { room: "vault", took: 3, duffel: 2, pocket: 1, seized: 0 },
  { room: "office", took: 2, duffel: 2, pocket: 0, seized: 0 },
] as const;
const EXTRA: Readonly<Record<string, readonly Partial<GridCell>[]>> = {
  p1: TAKES.map((take) => ({ take })),
  p2: [{ withYou: true }, {}, { warned: true, mark: "liar" }, { warned: true, withYou: true }],
  p3: [{}, { withYou: true }, {}, { withYou: true, mark: "trusted" }],
  p6: [{}, {}, { warned: true }, {}],
};

const FIXTURE_GRID: readonly GridRow[] = Object.keys(ROOMS).map((player) => ({ player, cells: [0, 1, 2, 3].map((i) => cell(player, i, EXTRA[player]?.[i])) }));

export const FIXTURE: CaseData = {
  leads: FIXTURE_LEADS,
  scores: [
    {
      player: "p2",
      points: 3,
      reasons: [
        { round: 4, points: 1, text: "Said Security in R4; you saw Ben in the Office." },
        { round: 3, points: 1, text: "Said Security in R3; you watched Security and didn't see Ben." },
        { round: 3, points: 1, text: "R3: you marked Ben Liar." },
      ],
    },
    { player: "p6", points: 1, reasons: [{ round: 3, points: 1, text: "The Vault rang 0 times in R3; Fin there should ring at least 1 with you." }] },
    { player: "p4", points: 0, reasons: [] },
    { player: "p5", points: 0, reasons: [] },
    { player: "p3", points: -1, reasons: [{ round: 4, points: -1, text: "R4: you trust Cy's alibi." }] },
  ],
  grid: FIXTURE_GRID,
  coins: [
    { round: 1, taken: 6, reached: 6 },
    { round: 2, taken: 9, reached: 8 },
    { round: 3, taken: 10, reached: 8 },
    { round: 4, taken: 11, reached: 8 },
  ],
  bank: { start: 80, now: 44 },
  roundCap: 12,
  played: 4,
};
