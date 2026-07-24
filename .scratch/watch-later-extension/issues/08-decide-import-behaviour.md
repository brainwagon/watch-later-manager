# Decide CSV import behaviour

Type: grilling
Status: resolved
Blocked by: 04, 07

## Question

Define what "import a CSV back into Watch Later" does, end to end.

- **Parsing** — read the same schema #04 defines for export: `videoId,url,title,percentWatched` with a header row. Identity comes from the `videoId` column (fall back to parsing `url` if blank/invalid); the trailing `percentWatched` column is **ignored** on import. Handle a header row, quoted fields, and blank lines.
- **Dedup** — skip videos already in the current WL list, or add regardless? (Depends on #07's finding on whether YouTube itself dedups.)
- **Malformed / unresolvable rows** — a row with no parseable video id, or an unavailable/private video: skip silently, skip-and-report a count, or abort the whole import?
- **Ordering & scale** — WL adds go to a position; does order matter? Batch size per POST for large files.
- **UI (extends Variant B)** — an `Import CSV` control in the popup (file picker), plus a pre-import summary ("Add 214 videos?") and the same inline progress/status treatment used for removals. Confirm before writing.

Deliverables: the import algorithm and the UI addition to the Variant B popup. Blocked by #04 (the CSV schema it must read) and #07 (the add mechanism + dedup semantics it relies on).

## Answer

**Import algorithm:**
1. **Pick file** — `Import CSV` button in the popup opens a file picker (`<input type="file" accept=".csv,text/csv">`).
2. **Parse** — RFC 4180: detect and skip the header row (first line containing `videoId`); handle quoted fields and blank lines. Read the `videoId` column as identity; if blank/invalid, parse the id out of the `url` column (`v=` param or `youtu.be/` path). **Ignore `percentWatched`.** Validate each id against `^[A-Za-z0-9_-]{11}$` → invalid rows go to a **skipped(invalid)** count.
3. **Dedup** — enumerate the current WL list (same continuation-paged browse call used elsewhere), build a set of existing videoIds, and **drop rows already present** → **skipped(duplicate)** count.
4. **Confirm** — pre-import summary sheet: "Add `<N>` videos?" with the breakdown (`M` rows read · `X` already in list · `Y` invalid). User confirms before any write.
5. **Add** — `ACTION_ADD_VIDEO` with bare `addedVideoId`, **batched 20–50 per POST**, requests serialized with a short delay, exponential backoff on 429/401/403. Inline progress bar + status (`Adding 40/210…`), reusing Variant B's treatment.
6. **Reconcile** — re-fetch WL afterward; ids that didn't take (private/deleted/unavailable) become **skipped(unavailable)**.
7. **Report** — final status line, e.g. `Added 204, skipped 4 (already in list), 2 (unavailable).` Nothing silently lost.

**Decisions:**
- **Duplicates:** skip videos already in WL (diff-then-add) — since YouTube's own dedup is unconfirmed (#07).
- **Bad rows:** skip and report a count (never abort the whole import).
- **Ordering:** preserve file order best-effort; WL may land adds at the top, so exact final order isn't guaranteed (acceptable).

**UI (extends Variant B):** add an `Import CSV` control to the secondary action area (alongside `Export CSV`); the pre-import confirm reuses the overlay sheet, and the add run reuses the progress bar + status line.
