// /dev/gallery: "This round"'s recap (design §15.6), filled with every line kind on a hand-made round
// (no server), the quiet round, and each sticker on its own.
import type { ReactNode } from "react";
import { RecapSticker } from "../art/RecapArt";
import { RoundRecap } from "../components/RoundRecap";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import type { SeatLook } from "../game/board";
import type { RecapArt, RecapLine } from "../game/recap";

const CREW: ReadonlyMap<string, SeatLook> = new Map(["Ana", "Ben", "Cy", "Dee", "Eve"].map((name, i) => [`p${i + 1}`, { name, look: i, bot: false, tag: name.slice(0, 2) }]));

/** Public lines, then one of each "Only you" kind: every line the recap can draw. */
const PUBLIC: readonly RecapLine[] = [
  { id: "raid", art: "raid", text: "Vault raided: 5 coins seized" },
  { id: "wanted", art: "wanted", stars: 2, text: "Wanted up to 2" },
  { id: "cool", art: "cool", text: "Rooftop cooled the Office" },
  { id: "cut", art: "cut", text: "Power cut in the Vault" },
  { id: "hidden", art: "hidden", text: "Bell hidden in the Lobby" },
  { id: "reopen", art: "reopen", text: "Office reopens next round" },
  { id: "sold", art: "sold", text: "Someone bought Soft shoes" },
];
const YOURS: readonly RecapLine[] = [
  { id: "cams", art: "camera", only: "cameras", players: ["p2", "p3"], text: "Cameras: Ben, Cy in the Vault, 5 taken" },
  { id: "off", art: "offline", only: "cameras", text: "Cameras offline in the Vault" },
  { id: "look", art: "role", role: "lookout", only: "power", players: ["p4"], text: "Lookout: Dee in the Office" },
  { id: "lock", art: "role", role: "locksmith", only: "power", text: "Your grab rang 1 fewer" },
  { id: "det", art: "role", role: "detective", only: "power", players: ["p2"], text: "Ben grabbed 3 coins in round 2" },
  { id: "aud", art: "role", role: "auditor", only: "power", text: "Audit: 2 coins to the duffel from the Office, round 2" },
  { id: "hack", art: "role", role: "hacker", only: "power", text: "You hid the Lobby's bell: really 3 lit" },
  { id: "elec", art: "role", role: "electrician", only: "power", text: "Cutting the power in the Vault next round" },
  { id: "myCut", art: "cut", only: "power", text: "Your power cut in the Vault" },
  { id: "pri", art: "role", role: "priest", only: "power", players: ["p5"], text: "You absolved Eve: 2 coins set aside" },
  { id: "mole", art: "role", role: "mole", only: "power", text: "Your tip-off rang the Office" },
  { id: "fix", art: "role", role: "fixer", only: "power", text: "You tore the tape off the Office" },
  { id: "done", art: "role", role: "hacker", only: "power", text: "Already done by another copy: not spent" },
  { id: "tailFeed", art: "camera", only: "perk", players: ["p3"], text: "Tail: Cy in the Lobby" },
  { id: "tail", art: "camera", only: "perk", text: "Tail on the Lobby next round" },
  { id: "ballot", art: "sold", only: "perk", players: ["p2"], text: "You'll see Ben's next vote" },
  { id: "shoes", art: "shoes", only: "perk", text: "Soft shoes on for next round" },
  { id: "quiet", art: "shoes", only: "perk", text: "Soft shoes: your grab rang nothing" },
  { id: "black", art: "cut", only: "perk", text: "Blackout: the Vault dark next round" },
  { id: "bail", art: "sold", only: "perk", text: "Bail held for a shakedown" },
  { id: "plant", art: "camera", only: "perk", players: ["p4"], text: "Planted Dee on the Vault's feeds" },
  { id: "sins", art: "role", role: "priest", only: "you", text: "Your sins were absolved: 2 coins taken" },
  { id: "tip", art: "tip", only: "you", players: ["p3"], text: "Inside tip: Cy is the Mole" },
];
const ARTS: readonly RecapArt[] = ["raid", "wanted", "cool", "cut", "reopen", "hidden", "sold", "camera", "offline", "shoes", "tip"];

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
        <RoundRecap round={4} lines={[...PUBLIC, ...YOURS]} crew={CREW} />
      </Section>
      <Section id="recap-quiet" title="A quiet round" note="nothing to list: one quiet line">
        <RoundRecap round={2} lines={[]} crew={CREW} />
      </Section>
      <Section id="recap-art" title="Recap stickers" note="the kit's drawings on a wobbly tile; new: the raid, the torn tape, Soft shoes, the hidden bell's ?, cameras offline">
        <div className="g-row g-row--center">
          {ARTS.map((a) => (
            <span key={a} className="meta g-recap-art">
              <RecapSticker art={a} />
              {a}
            </span>
          ))}
          <span className="meta g-recap-art">
            <RecapSticker art="role" role="detective" />
            role
          </span>
          <span className="meta g-recap-art">
            <RecapSticker art="quiet" />
            quiet
          </span>
        </div>
      </Section>
    </>
  );
}
