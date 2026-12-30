// Dialogs (ui-style "Dialogs"): a taped note (the banner), and the dialog
// sheet the pop-ups open in.
import type { ReactNode } from "react";
import { Modal } from "./Modal";
import { SketchFrame } from "./SketchFrame";

export type BannerTone = "bad" | "info";

const BANNER_FILL: Record<BannerTone, string> = { bad: "var(--bad-l)", info: "var(--card-sand)" };

/** A taped note: a bot playing your seat. */
export function Banner({ tone = "info", seed, title, children }: { tone?: BannerTone; seed: string; title: ReactNode; children?: ReactNode }) {
  return (
    <SketchFrame seed={seed} radius={12} shadow={0.35} fill={BANNER_FILL[tone]} className={`banner banner--${tone}`} role="status">
      <p className="banner__title">{title}</p>
      {children && <div className="banner__body">{children}</div>}
    </SketchFrame>
  );
}

export interface DialogSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly seed: string;
  /** Id of the dialog's heading. */
  readonly labelledBy: string;
  readonly children: ReactNode;
}

/**
 * A centred modal sheet, min(520px, 100%) wide, tilted -0.5°, springing in
 * from above (ui-style "Dialogs"), on the shared Modal base.
 */
export function DialogSheet({ open, onClose, seed, labelledBy, children }: DialogSheetProps) {
  return (
    <Modal open={open} onClose={onClose} className="dialog" labelledBy={labelledBy}>
      <SketchFrame seed={seed} radius={20} shadow={0.55} tape className="dialog__sheet">
        {children}
      </SketchFrame>
    </Modal>
  );
}
