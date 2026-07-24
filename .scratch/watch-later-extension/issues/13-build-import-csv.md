# Build — Import CSV

Type: task
Status: resolved
Blocked by: 10, 12

## Question

Implement CSV import per the #08 algorithm.

- **Parse** the #04 schema: skip header, RFC 4180 fields; key on `videoId` (fall back to parsing `url`), ignore `percentWatched`; validate `^[A-Za-z0-9_-]{11}$` → skipped(invalid).
- **Dedup** against the current WL (from #10's `listAll`) → skipped(duplicate).
- **Confirm** — "Add N videos?" summary sheet (`M` read · `X` already in list · `Y` invalid) before any write.
- **Add** via `ACTION_ADD_VIDEO` + bare `addedVideoId`, batched 20–50, serialized with a short delay, exponential backoff on 429/401/403; progress bar + status.
- **Reconcile** — re-fetch WL; ids that didn't take → skipped(unavailable).
- **Report** — `Added 204, skipped 4 (already in list), 2 (unavailable).`
- **UI** — `Import CSV` control in the popup's secondary action area (file picker).

Blocked by #12 as well so there's a real exported file to round-trip against. Done when importing an exported CSV re-adds the missing videos to Watch Later, with duplicates/bad rows handled and reported per #08.

## Answer

Implemented across `popup.js` (parse/plan/UI) and `engine.js` (add):

- **Parse** — `parseCsv()` is a full RFC 4180 reader (quoted fields, doubled quotes, embedded commas/newlines, blank-line skip). `planImport()` skips a `videoId` header, keys on the `videoId` column, falls back to `parseVideoId(url)` (`watch?v=` / `youtu.be`), validates `^[A-Za-z0-9_-]{11}$`, and classifies each row into **toAdd / duplicate / invalid**. Ignores `percentWatched`.
- **Dedup** — diffs against the current WL (`list`) and against already-seen ids within the file.
- **Confirm** — `confirmSheet()` overlay: "Add N videos?" with `read · already in list · invalid` breakdown; nothing writes until confirmed.
- **Add** — `engine.addVideos` POSTs `ACTION_ADD_VIDEO` (bare `addedVideoId`) to `browse/edit_playlist` with `playlistId:"WL"`; the popup drives **batches of 50** for progress; `innertube(..., retries=4)` does exponential backoff on 429/401/403/5xx.
- **Reconcile + report** — re-reads the list after adding; `Added <landed>` and `skipped <missed> (unavailable)` for ids that didn't land. Failures surface with the error message.
- **UI** — the `Import CSV` button (already in the Variant B popup) now opens a file picker; progress bar + status reused from the shared treatment.

**Verified:** `node --check` clean; a persistent test suite now lives at `watch-later-manager/test/` and runs against the **real module code** (engine.js made Node-requirable by guarding its browser-only top-level and exporting `harvest/normalize/tokenFrom/findPercent`; popup.js exports the CSV + import helpers). All three files pass — enumeration (incl. legacy continuation + dedup), CSV export (quoting/schema/filename), and import (round-trip, dedup, url-fallback, invalid/blank/headerless handling). Run: `for t in test/*.test.js; do node "$t"; done`.

**Pending live verification (yours):** the actual `ACTION_ADD_VIDEO` network call and the confirm/progress UI. Export a CSV, delete a few videos, then import that CSV and confirm they return.

### Follow-up — stale page after import

Live test showed the add works but the visible playlist looked wrong/unchanged: an API write doesn't re-render the already-loaded YouTube page. Fix: after a successful import the popup now **reloads the Watch Later tab** (`reloadActiveTab()` → `chrome.tabs.reload`, 1.2s delay so the result is readable) so the real list shows. Note YouTube inserts new WL items at the **top**, so re-imported videos don't return to their original slots — a YouTube limitation, accepted as best-effort in #08. The same reload applies to #11's removals.

### Follow-up — CSV order preserved (first row on top)

Per user request, import now adds in **reverse order** (`toAdd.slice().reverse()`) so that — given YouTube's insert-at-top behavior — the CSV's first row is added last and ends up highest, yielding CSV order top→bottom. Caveat: this relies on adds being applied sequentially-to-top; if YouTube instead inserts a multi-action batch as an order-preserving block, ordering could scramble *within* a 50-item batch. To verify live; if intra-batch scrambling shows up, drop `IMPORT_BATCH` to 1 (one add per request) at the cost of speed.
