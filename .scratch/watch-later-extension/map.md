# Wayfinder map — YouTube Watch Later manager (Chrome extension)

Label: wayfinder:map

## Destination

A working, **load-unpacked** Manifest V3 Chrome extension that, on the YouTube Watch Later page, can:
1. remove videos watched **past a threshold**,
2. remove **all** videos (behind a confirmation dialog),
3. **export the whole list as CSV** (url + title), and
4. **import a CSV** (same format as the export) back into Watch Later, adding its videos to the list.

Reaching the end of this map means the extension is built and loadable via `chrome://extensions` Developer Mode.

## Notes

- **Execution override:** this map is plan-*and-build*, not plan-only. The final tickets actually build and load the extension; earlier tickets resolve the decisions those builds depend on.
- **Domain:** Chrome MV3 extension driving the YouTube Watch Later ("WL") web page. There is **no supported API** for deleting from Watch Later (the Data API dropped WL access years ago), so removal must drive the page or its internal endpoints.
- **Skills:** `/research` for the YouTube-internals tickets; `/prototype` for the control-surface ticket; `/grilling` + `/domain-modeling` for the rest.
- **Standing preferences (already decided):** played rule = "watched past a threshold" (exact % TBD, default ~90%); delete-all requires a confirmation dialog; CSV export covers the *whole* list with url + title columns; distribution is load-unpacked only.

## Decisions so far

<!-- one line per closed ticket -->

- [Research — Watch Later removal mechanism](issues/01-research-removal-mechanism.md) — use the InnerTube `browse/edit_playlist` endpoint (`ACTION_REMOVE_VIDEO`, batchable) via `fetch()` from a **content script** in the youtube.com origin; needs a self-computed `SAPISIDHASH` auth header and `setVideoId` tokens lifted from `ytInitialData`. DOM-clicking is the fallback only.
- [Research — Per-video progress & metadata source](issues/02-research-progress-and-metadata.md) — read everything from InnerTube JSON in the content script: `percentDurationWatched` (integer %, absent = 0%) for the threshold, `title`/`videoId` for CSV, and continuation-token paging of `/youtubei/v1/browse` to enumerate the whole virtualized list. DOM scrape is fallback; handle both legacy and new view-model shapes.
- [Decide MV3 architecture & message flow](issues/06-decide-mv3-architecture.md) — **toolbar popup** UI messaging a content-script "engine"; three parts (`engine.js` ISOLATED = InnerTube client, `extract.js` MAIN = lifts `ytcfg`/`ytInitialData`, `popup` = thin client). No service worker, no `downloads` perm (Blob-anchor CSV), `host_permissions` youtube.com. Normalization layer handles legacy + new page shapes.
- [Prototype — extension control surface](issues/05-prototype-ui-surface.md) — user picked **Variant B ("Count-first")**: two stat tiles (In list / Watched ≥T%), a live threshold slider, one primary `Remove N watched`, secondary Export + Remove-all (overlay confirm), inline progress bar + status line for bulk runs. Prototype asset: `prototypes/popup-variants.html`.
- [Decide the CSV export schema](issues/04-decide-csv-schema.md) — **`videoId,url,title,percentWatched`** with a header row; whole list; RFC 4180 quoting (only `title` ever needs it); filename `watch-later-YYYY-MM-DD.csv`; Blob-anchor download. `percentWatched` (int 0–100) is informational for external scripts. Import reads `videoId` as authoritative, skips the header, ignores `percentWatched`.
- [Decide the "already played" threshold](issues/03-decide-played-threshold.md) — user-adjustable slider, **range 50–100, default 90**, persisted via `chrome.storage.local`. Compare integer `percentWatched >= threshold`; no-progress entries = 0% → always kept.
- [Research — Add-to-Watch-Later mechanism](issues/07-research-add-mechanism.md) — add mirrors remove: `ACTION_ADD_VIDEO` + bare `addedVideoId` on the same batchable `edit_playlist` endpoint, same auth. Dedup/failure-modes/rate-limits unconfirmed → import should **diff-then-add**, small batches (20–50), validate ids, reconcile after, backoff on errors.
- [Decide CSV import behaviour](issues/08-decide-import-behaviour.md) — parse #04 schema (key on `videoId`, ignore `percentWatched`, validate `[A-Za-z0-9_-]{11}`); **diff against current WL and skip duplicates**; **skip bad rows and report a count**; batch adds 20–50 with backoff; reconcile after; pre-import "Add N?" confirm. Adds an `Import CSV` control to the Variant B popup. **Last decision — the way to the destination is now clear.**
- [Build — scaffold](issues/09-build-scaffold.md) — MV3 extension stood up at **`watch-later-manager/`**: manifest + Variant B popup + `engine.js`/`extract.js` with stub data. Popup↔engine messaging and threshold persistence work; statically validated (`node --check`, JSON parse). Live load-unpacked smoke test pending the user.
- [Build — InnerTube engine](issues/10-build-innertube-engine.md) — real read path in `engine.js`: SAPISIDHASH auth, continuation-paged `browse VLWL` enumeration, shape-resilient harvest/normalize (legacy + lockup) to `{videoId,setVideoId,title,percentWatched}`. Logic unit-tested green; live verification pending. **Gap for #11:** lockup-shape rows lack `setVideoId` (removal token).
- [Build — Export CSV](issues/12-build-export-csv.md) — `exportCsv` in `popup.js`: `videoId,url,title,percentWatched` header + RFC 4180 quoting + CRLF, Blob-anchor download `watch-later-YYYY-MM-DD.csv`. 15-assertion unit test green.
- [Build — Import CSV](issues/13-build-import-csv.md) — `popup.js` RFC 4180 parse + plan (key on `videoId`, url fallback, validate, dedup vs current WL, skip+count bad rows), `confirmSheet` "Add N?", batched (50) `engine.addVideos` → `ACTION_ADD_VIDEO` with backoff, reconcile + report, reverse-order adds (CSV first row on top), page reload. Persistent test suite at `watch-later-manager/test/` — all green.
- [Build — Remove watched + all](issues/11-build-remove-features.md) — `engine.removeVideos` → batched `ACTION_REMOVE_VIDEO` by `setVideoId`; `removeWatched` (≥ threshold, no modal) + `removeAll` (`confirmSheet` guard); progress/reconcile/report/reload; lockup rows without a token are skipped-and-counted. **Destination reached — all four features built; extension at v1.0.0.**

## Not yet specified

<!-- Empty: the map is fully charted AND fully built. Every decision (#03–#08) is
     resolved and every build ticket (#09–#13, #11) is done. Destination reached. -->
_None — the extension is complete (v1.0.0). Only live browser verification of the
network write paths (#11 remove, #13 add) remains, which can't be done from here._

## Out of scope

- Chrome Web Store packaging, listing, and review.
- Managing any playlist other than Watch Later.
- Browsers other than Chrome (Firefox/Edge/etc.).
