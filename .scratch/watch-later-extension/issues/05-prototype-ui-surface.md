# Prototype — extension control surface

Type: prototype
Status: resolved
Blocked by: 01

## Question

What should the extension's controls look like and where do they live? Produce a cheap, concrete prototype to react to.

Compare at least:
- **Toolbar popup** — a small popup with three buttons (Remove watched, Remove all, Export CSV) plus a threshold input and a status/progress area.
- **Injected on-page controls** — a bar of buttons injected onto the WL page itself, next to YouTube's own playlist header.

Decide the surface, the button set, and where bulk-action progress/feedback appears. Blocked on the removal-mechanism research because whether actions run in a content script (on the page) vs. the popup shapes which surface is natural. Link the prototype as an asset from this ticket.

## Answer

**Winner: Variant B — "Count-first".** Chosen by the user after reacting to a live prototype of three structurally different popups.

Prototype asset (all three variants preserved as the primary source): [`../prototypes/popup-variants.html`](../prototypes/popup-variants.html) · published at https://claude.ai/code/artifact/8a571a68-fd0d-44df-82b8-d819bf7c8a04

**The design to build (popup, 320px, system font):**
- **Header** — 🕒 mark + "Watch Later" + subtitle "youtube.com · Watch Later".
- **Two stat tiles** at the top — `In list <N>` and `Watched ≥ <T>% <M>` (the watched tile uses the accent colour). Summary-before-detail: you see the impact before acting.
- **Threshold slider** whose label shows the live `%`; dragging it **live-updates** the watched count and the primary button label.
- **Primary button** `Remove <M> watched` (disabled when `M = 0`).
- **Secondary row** — `Export CSV` (ghost) + `Remove all…` (danger text button).
- **Remove all** opens an **overlay confirm sheet** inside the popup (satisfies the earlier "confirmation dialog" guard decision).
- **Bulk-run feedback** — an inline progress bar plus a status line (`Removing 12/47…` → `Removed 47 videos.`) rendered in the popup; buttons disable during a run. This settles the map's "bulk-action feedback UI" fog.
- **Precondition** — when the active tab isn't a YouTube Watch Later page, show "Open your Watch Later list first" instead of the controls.

Deferred to their own tickets: the exact threshold default/range → #03; the CSV columns/filename → #04. The prototype's slider (50–100, default 90) and CSV (`url,title`) are placeholders pending those.
