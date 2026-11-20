// What your power does or did, private to you (owner, 19 Nov; design §11.1, §15.6): the case board's
// "only you" look (ui-style "Ledger / case board"): a clay highlighter band, a small lock, the bolt.
// The round recap puts its own line's sticker in the bolt's place and says whose line it is (`who`).
import type { ReactNode } from "react";
import { Bolt, Lock } from "./icons";
import "./power-note.css";

export function PowerNote({ children, art, who = "your power" }: { readonly children: ReactNode; readonly art?: ReactNode; readonly who?: string | null }) {
  return (
    <div className="power-note">
      {art ?? (
        <span className="power-note__icon" aria-hidden="true">
          <Bolt />
        </span>
      )}
      <div className="power-note__body">
        <span className="power-note__who">
          <Lock /> Only you{who ? ` · ${who}` : ""}
        </span>
        <span>{children}</span>
      </div>
    </div>
  );
}
