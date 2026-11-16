# Mockups for #339 (owner-approved option C, 16 Nov 2026)

The round's event as a tappable strip along the bottom of the top bar. Reference only: this branch is never merged.

- `1-event-strip-phone.png`: a phone, 390 px. Left: a round with an event. Right: after tapping it.
- `2-event-strip-laptop.png`: a laptop, 1280 px. Top: a round with an event. Bottom: a Lockdown after clicking it.
- `source/*.html`: standalone HTML. In the app the pop-up is `InfoTip`'s existing popover, not this inline copy.

The issue (#339) is the spec. Where a board and the issue disagree, the issue wins.

    git fetch --depth 1 origin mockups/339
    git show FETCH_HEAD:mockups/339/1-event-strip-phone.png > /tmp/339-1.png
