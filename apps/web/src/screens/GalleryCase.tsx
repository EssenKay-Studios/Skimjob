// /dev/gallery sections: the "While you were away" recap with its raccoon
// narrator, and the case board (design §15.3, §15.4): the board, expanded as on
// a laptop, Who says where and Coins by round, on the mockups' hand-made board (no server).
import { useState, type ReactNode } from "react";
import { RaccoonNarrator } from "../art/Raccoon";
import { AlibiGrid } from "../components/AlibiGrid";
import { AwayRecap } from "../components/AwayRecap";
import { Button } from "../components/Button";
import { BottomSheet } from "../components/BottomSheet";
import { CaseBoard, kindStyle } from "../components/CaseBoard";
import { CoinsByRound } from "../components/CoinsByRound";
import { PanelExpanded } from "../components/GameShell";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import type { SeatLook } from "../game/board";
import { LEAD_KIND_NAMES, NO_LEADS, setPin } from "../game/caseBoard";
import { FIXTURE } from "../game/caseBoard.fixture";
import type { PinsChannel } from "../game/notes";
import type { LeadKind } from "@skimjob/engine";

const CREW: ReadonlyMap<string, SeatLook> = new Map(
  ["Ana", "Ben", "Cy", "Dot", "EvB", "Fin"].map((name, i) => [`p${i + 1}`, { name, look: i, bot: name.endsWith("B"), tag: name.slice(0, 2) }]),
);
const HONESTY = { reached: 30, taken: 36, line: 2 / 3 };

/** The case board with pins kept in the page (no server), on the fixture board. */
export function CaseBoardDemo({ empty = false, seed = "g-case" }: { empty?: boolean; seed?: string }) {
  const [list, setList] = useState<readonly string[]>(["r4.room.office:p2", "r3.room.security:p2", "r4.room.vault"]);
  const pins: PinsChannel = { pins: list, ready: true, error: null, set: (lead, on) => setList((l) => setPin(l, lead, on)) };
  return <CaseBoard seed={seed} data={empty ? NO_LEADS : FIXTURE} me="p1" crew={CREW} pins={pins} honesty={HONESTY} shareable={new Set([41])} share={async () => null} />;
}

function Section({ id, title, note, span = false, children }: { id: string; title: string; note?: string; span?: boolean; children: ReactNode }) {
  return (
    <SketchFrame as="section" seed={`g-${id}`} radius={16} shadow={0.5} className={span ? "g-section g-section--span" : "g-section"} aria-labelledby={`g-${id}`}>
      <header className="g-section__head">
        <h3 id={`g-${id}`}>
          <Underline seed={id}>{title}</Underline>
        </h3>
        {note && <p className="meta">{note}</p>}
      </header>
      {children}
    </SketchFrame>
  );
}

export function CaseSections() {
  const [away, setAway] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [round, setRound] = useState<number | null>(null);
  return (
    <>
      <Section id="away" title="While you were away" note="M2-10 · §13 recap as feed chirps, raccoon narrator">
        {away ? (
          <AwayRecap
            seed="g-away"
            lines={["Rounds 1–2: 21 taken, 7 coins went missing, 51 coins left in the bank.", "Only you: Round 1: in the Vault, you saw Ben.", "Now: round 3. Pick your room before the deadline."]}
            onDismiss={() => setAway(false)}
          />
        ) : (
          <Button variant="secondary" seed="g-away-again" onClick={() => setAway(true)}>
            Show the recap again
          </Button>
        )}
        <div className="g-row">
          <RaccoonNarrator size={48} />
          <RaccoonNarrator size={72} />
        </div>
      </Section>
      <Section id="caseboard" title="Case board" note="Issue 378 · §15.4 most likely liar with its reasons, player chips (tap one for their alibis and your case on them), Who says where, Pinned by player, Coins by round, Leads; the engine's board, pins kept in the page">
        <CaseBoardDemo />
        <Button variant="secondary" seed="g-case-sheet-open" onClick={() => setSheet(true)}>
          Open as a phone sheet
        </Button>
        <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Case board" seed="g-case-sheet">
          <CaseBoardDemo seed="g-case-in-sheet" />
        </BottomSheet>
        <CaseBoardDemo empty seed="g-case-empty" />
      </Section>
      <Section id="caseboard-wide" span title="Case board, expanded" note="Issue 378 · the laptop side panel's Expand: two columns, the grid fits and the round buttons wrap">
        <PanelExpanded.Provider value>
          <CaseBoardDemo seed="g-case-wide" />
        </PanelExpanded.Provider>
      </Section>
      <Section id="alibi-grid" title="Who says where" note="Issue 378 · §15.4 rows of players, columns of rounds; rings, ⚠ and your marks as on the card; your own take in your row">
        <AlibiGrid rows={FIXTURE.grid} me="p1" crew={CREW} roundCap={12} latest={4} picked={round} onPick={setRound} label="Who says where" />
        <AlibiGrid rows={FIXTURE.grid.slice(1, 2)} me="p1" crew={CREW} roundCap={4} latest={4} onPick={setRound} label="Ben's alibis" bare />
      </Section>
      <Section id="coins-by-round" title="Coins by round" note="Issue 378 · §15.4 green reached the duffel, red never did; the honesty bar and the bank">
        <CoinsByRound coins={FIXTURE.coins} bank={FIXTURE.bank} honesty={HONESTY} latest={4} />
        <CoinsByRound coins={Array.from({ length: 12 }, (_, i) => ({ round: i + 1, taken: 4 + (i % 5) * 2, reached: Math.min(4 + (i % 5) * 2, 3 + (i % 4) * 2) }))} bank={{ start: 120, now: 6 }} honesty={{ reached: 60, taken: 100, line: 2 / 3 }} latest={12} />
      </Section>
      <Section id="lead-kinds" title="Lead kinds" note="§15.4 per kind: the strong --lead-* swatch (hatched), the row's dot, and the name">
        <ul className="g-lead-kinds">
          {(Object.keys(LEAD_KIND_NAMES) as LeadKind[]).map((k) => (
            <li key={k} className="g-lead-kind" style={kindStyle(k)}>
              <span className="g-lead-kind__swatch" />
              <span className="cb__dot" />
              {LEAD_KIND_NAMES[k]}
              <code>--lead-{k}</code>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
