# Mockups for #240 (owner-approved, 15 Nov 2026)

The top bar's money bags. Reference only: this branch is never merged.

- `1-bags-and-states.png`: the three drawings, each from empty to full.
  - **Stash:** a coin pouch.
  - **Share:** a duffel.
  - **Bank:** a safe with a see-through door.
- `2-top-bar-phone-390.png`: the phone top bar in two rows, early (round 1) and late (round 8).
  - Row 1: Stash, Share, Bank.
  - Row 2: Honesty (the bar about 29% longer) and Wanted.
- `3-top-bar-laptop-1280.png`: one row, with wider gaps between the three bags.
- `source/*.html`: standalone HTML for exact sizes and the SVG shapes. Pangolin and Inter load only if you copy them next to the files from `apps/web/src/fonts`; otherwise system fonts stand in. Build the real thing from `SketchFrame`, the shared kit and theme tokens, not from this inline CSS.

The issue (#240) is the spec. Where a board and the issue disagree, the issue wins.

    git fetch --depth 1 origin mockups/240
    git show FETCH_HEAD:mockups/240/1-bags-and-states.png > /tmp/240-1.png
