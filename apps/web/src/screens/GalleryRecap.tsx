// /dev/gallery: "This round"'s recap (design §15.6), filled with every line kind on a hand-made round
// (no server), the quiet round, and each perk's picture.
import type { ReactNode } from "react";
import { BANK_JOB, PERK_IDS, type InfoRef, type PerkId, type RecapTipId, type RoleId } from "@skimjob/content";
import { perkName } from "@skimjob/engine";
import { PerkArt } from "../art/RecapArt";
import { RoundRecap } from "../components/RoundRecap";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import type { SeatLook } from "../game/board";
import type { RecapLine } from "../game/recap";

const NAMES = ["Ana", "Ben", "Cy", "Dee", "Eve", "Fin", "Gus", "Hal", "Ivy", "Jo", "Kit", "Lou"];
const CREW: ReadonlyMap<string, SeatLook> = new Map(NAMES.map((name, i) => [`p${i + 1}`, { name, look: i, bot: false, tag: name.slice(0, 2) }]));
/** A 12-seat game's fullest frame: you in Security, the other 11 in the Vault. */
const ELEVEN = NAMES.slice(1).map((_, i) => `p${i + 2}`);

const why = (id: RecapTipId): InfoRef => ({ kind: "recap", id, alarm: BANK_JOB.alarm });
const role = (id: RoleId): InfoRef => ({ kind: "role", id });
const perk = (id: PerkId): InfoRef => ({ kind: "perk", id });

/** Public lines, then one of each "Only you" kind: every line the recap can draw. */
const PUBLIC: readonly RecapLine[] = [
  { id: "raid", info: why("raid"), art: "raid", room: "vault", text: "Vault raided: 5 coins seized" },
  { id: "wanted", info: why("wanted"), art: "wanted", from: 1, to: 2, text: "Wanted up to 2" },
  { id: "cool", info: why("cool"), art: "cool", room: "office", from: 4, to: 2, text: "Rooftop cooled the Office" },
  { id: "cut", info: why("cut"), art: "cut", room: "vault", text: "Power cut in the Vault" },
  { id: "hidden", info: why("hidden"), art: "hidden", room: "lobby", text: "Bell hidden in the Lobby" },
  { id: "reopen", info: why("reopen"), art: "reopen", room: "office", text: "Office reopens next round" },
  ...(["tail", "ballot", "softShoes", "blackout", "bail", "plantEvidence"] as const).map((perk): RecapLine => ({ id: `sold.${perk}`, art: "perk", perk, info: { kind: "perk", id: perk }, text: `Someone bought ${perkName(perk)}` })),
];
const YOURS: readonly RecapLine[] = [
  { id: "cams", info: why("security"), art: "camera", room: "vault", only: "cameras", players: ["p2", "p3"], taken: 5, text: "Cameras: Ben, Cy in the Vault, 5 taken" },
  { id: "crowd3", info: why("security"), art: "camera", room: "office", only: "cameras", players: ["p2", "p3", "p4"], taken: 6, text: "Cameras: Ben, Cy, Dee in the Office, 6 taken" },
  { id: "crowd", info: why("security"), art: "camera", room: "vault", only: "cameras", players: ELEVEN, taken: 21, text: `Cameras: ${NAMES.slice(1).join(", ")} in the Vault, 21 taken` },
  { id: "off", info: why("security"), art: "offline", room: "vault", only: "cameras", text: "Cameras offline in the Vault" },
  { id: "look", info: role("lookout"), art: "camera", room: "office", role: "lookout", only: "power", players: ["p4"], text: "Lookout: Dee in the Office" },
  { id: "lock", info: role("locksmith"), art: "role", role: "locksmith", only: "power", text: "Your grab rang 1 fewer" },
  { id: "det", info: role("detective"), art: "role", role: "detective", only: "power", players: ["p2"], text: "Ben grabbed 3 coins in round 2" },
  { id: "aud", info: role("auditor"), art: "role", role: "auditor", room: "office", only: "power", text: "Audit: 2 coins to the duffel from the Office, round 2" },
  { id: "hack", info: role("hacker"), art: "role", role: "hacker", room: "lobby", only: "power", text: "You hid the Lobby's bell: really 3 lit" },
  { id: "elec", info: role("electrician"), art: "role", role: "electrician", room: "vault", only: "power", text: "Cutting the power in the Vault next round" },
  { id: "myCut", info: role("electrician"), art: "cut", room: "vault", only: "power", text: "Your power cut in the Vault" },
  { id: "pri", info: role("priest"), art: "role", role: "priest", only: "power", players: ["p5"], text: "You absolved Eve: 2 coins set aside" },
  { id: "mole", info: role("mole"), art: "role", role: "mole", room: "office", only: "power", text: "Your tip-off rang the Office" },
  { id: "fix", info: role("fixer"), art: "role", role: "fixer", room: "office", only: "power", text: "You tore the tape off the Office" },
  { id: "done", info: why("alreadyDone"), art: "role", role: "hacker", only: "power", text: "Already done by another copy: not spent" },
  { id: "tailFeed", info: perk("tail"), art: "camera", room: "lobby", only: "perk", players: ["p3"], text: "Tail: Cy in the Lobby" },
  { id: "tail", info: perk("tail"), art: "perk", perk: "tail", only: "perk", text: "Tail on the Lobby next round" },
  { id: "ballot", info: perk("ballot"), art: "perk", perk: "ballot", only: "perk", players: ["p2"], text: "You'll see Ben's next vote" },
  { id: "shoes", info: perk("softShoes"), art: "perk", perk: "softShoes", only: "perk", text: "Soft shoes on for next round" },
  { id: "quiet", info: perk("softShoes"), art: "perk", perk: "softShoes", only: "perk", text: "Soft shoes: your grab rang nothing" },
  { id: "black", info: perk("blackout"), art: "perk", perk: "blackout", only: "perk", text: "Blackout: the Vault dark next round" },
  { id: "myBlack", info: perk("blackout"), art: "cut", room: "office", only: "perk", text: "Your blackout in the Office" },
  { id: "bail", info: perk("bail"), art: "perk", perk: "bail", only: "perk", text: "Bail held for a shakedown" },
  { id: "plant", info: perk("plantEvidence"), art: "camera", room: "vault", only: "perk", players: ["p4"], text: "Planted Dee on the Vault's feeds" },
  { id: "sins", info: why("absolved"), art: "role", role: "priest", only: "you", text: "Your sins were absolved: 2 coins taken" },
  { id: "tip", info: why("insideTip"), art: "tip", only: "you", players: ["p3"], text: "Inside tip: Cy is the Mole" },
];
const { bulbs, bustStars } = BANK_JOB.alarm;

function Section({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) {
  return (
    <SketchFrame as="section" seed={`g-${id}`} radius={16} shadow={0.5} className="g-section" aria-labelledby={`g-${id}`}>
      <header className="g-section__head">
        <h3 id={`g-${id}`}>
          <Underline seed={id}>{title}</Underline>
        </h3>
        <p className="meta">{note}</p>
      </header>
      {children}
    </SketchFrame>
  );
}

export function RecapSection() {
  return (
    <>
      <Section id="recap" title="This round: the recap" note="design §15.6 · public lines, then yours in the Only you band; every line kind">
        <RoundRecap round={4} lines={[...PUBLIC, ...YOURS]} crew={CREW} bulbs={bulbs} bustStars={bustStars} />
      </Section>
      <Section id="recap-quiet" title="A quiet round" note="nothing to list: one quiet line">
        <RoundRecap round={2} lines={[]} crew={CREW} bulbs={bulbs} bustStars={bustStars} />
      </Section>
      <Section id="recap-perks" title="Perk pictures" note="each perk's own drawing: the recap's perk lines and the black market's &quot;Someone bought …&quot;">
        <div className="g-row g-row--center">
          {PERK_IDS.map((p) => (
            <span key={p} className="meta g-recap-art">
              <span className="g-icon g-recap-perk">
                <PerkArt perk={p} />
              </span>
              {perkName(p)}
            </span>
          ))}
        </div>
      </Section>
    </>
  );
}
