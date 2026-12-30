// /dev/gallery: "This round"'s recap (design §15.6), filled with every line kind on a hand-made round
// (no server), and the quiet round.
import type { ReactNode } from "react";
import { BANK_JOB, type InfoRef, type RecapTipId } from "@skimjob/content";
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

/** Public lines, then your cameras': every line the recap can draw. */
const PUBLIC: readonly RecapLine[] = [
  { id: "raid", info: why("raid"), art: "raid", room: "vault", text: "Vault raided: 5 coins seized" },
  { id: "wanted", info: why("wanted"), art: "wanted", from: 1, to: 2, text: "Wanted up to 2" },
  { id: "cool", info: why("cool"), art: "cool", room: "office", from: 4, to: 2, text: "Rooftop cooled the Office" },
];
const YOURS: readonly RecapLine[] = [
  { id: "cams", info: why("security"), art: "camera", room: "vault", only: "cameras", players: ["p2", "p3"], taken: 5, text: "Cameras: Ben, Cy in the Vault, 5 taken" },
  { id: "crowd3", info: why("security"), art: "camera", room: "office", only: "cameras", players: ["p2", "p3", "p4"], taken: 6, text: "Cameras: Ben, Cy, Dee in the Office, 6 taken" },
  { id: "crowd", info: why("security"), art: "camera", room: "vault", only: "cameras", players: ELEVEN, taken: 21, text: `Cameras: ${NAMES.slice(1).join(", ")} in the Vault, 21 taken` },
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
      <Section id="recap" title="This round: the recap" note="design §15.6 · public lines, then your cameras' in the Only you band; every line kind">
        <RoundRecap round={4} lines={[...PUBLIC, ...YOURS]} crew={CREW} bulbs={bulbs} bustStars={bustStars} />
      </Section>
      <Section id="recap-quiet" title="A quiet round" note="nothing to list: one quiet line">
        <RoundRecap round={2} lines={[]} crew={CREW} bulbs={bulbs} bustStars={bustStars} />
      </Section>
    </>
  );
}
