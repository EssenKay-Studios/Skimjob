// The Skip (design §17.3): every person taps it to skip the rest of the window's timer. One control for
// the top bar and, below 1024 px, the open bottom sheet's head (a sheet makes the page behind it inert).
import { sentence } from "../api";
import type { SkipInfo } from "../game/hud";
import type { Reply } from "../game/useGame";
import { Button } from "./Button";
import { useToast } from "./Toast";

export function SkipButton({ skip, onSkip }: { skip: SkipInfo; onSkip: (tap: boolean, window: string) => Promise<Reply> }) {
  const toast = useToast();
  return (
    <Button
      variant="small"
      seed="skip"
      className={`skip-btn${skip.mine ? " is-mine" : ""}`}
      aria-pressed={skip.mine}
      aria-label={skip.name}
      disabled={skip.disabled}
      onClick={() => void onSkip(!skip.mine, skip.window).then((r) => r.ok || toast(sentence(r.reason), "bad"))}
    >
      <span className="num">{skip.label}</span>
    </Button>
  );
}
