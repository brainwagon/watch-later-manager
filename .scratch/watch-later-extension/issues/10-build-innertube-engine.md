# Build — InnerTube engine (auth, enumerate, normalize)

Type: task
Status: resolved
Blocked by: 09

## Question

Implement the core `engine.js` InnerTube client that every feature builds on.

- **Auth** — compute `SAPISIDHASH <ts>_SHA1("<ts> <SAPISID> https://www.youtube.com")` via SubtleCrypto from `document.cookie`; attach `Authorization`, `Origin`, `X-Origin`, `X-Goog-AuthUser`. Same-origin `fetch()` from the content script so cookies attach.
- **Enumerate** — read `ytInitialData` (via `extract.js`) for page 1, then loop `continuationCommand.token` against `POST /youtubei/v1/browse` until no continuation remains; collect all `playlistVideoRenderer` (and new `lockupViewModel`) rows.
- **Normalize** — map either shape to one record `{videoId, setVideoId, title, percentWatched}`; `percentWatched` from `thumbnailOverlayResumePlaybackRenderer.percentDurationWatched`, absent = 0.
- Expose `listAll()` returning the normalized array; surface counts (`total`, `watched(threshold)`) to the popup.

Done when the popup's stat tiles show the real "In list N / Watched ≥T% M" counts for the signed-in user's WL, and the slider recomputes the watched count live. Depends on the #01/#02 findings.

## Answer

Real InnerTube read path implemented in `watch-later-manager/engine.js` (+ `extract.js` handshake):

- **Auth** — `authHeader()` computes `SAPISIDHASH <ts>_SHA1("<ts> <SAPISID> https://www.youtube.com")` via SubtleCrypto, reading `SAPISID` (fallback `__Secure-3PAPISID`) from `document.cookie`. `innertube(endpoint, body)` POSTs same-origin with `credentials:"include"` and `Authorization`/`X-Origin`/`X-Goog-AuthUser`.
- **Config handshake** — `extract.js` (MAIN world) now posts `ytcfg` (apiKey + INNERTUBE_CONTEXT) both proactively and on demand; `engine.js` `getCfg()` requests + waits (4s timeout) so it works regardless of load order.
- **Enumerate** — `listAll()` POSTs `browse {browseId:"VLWL"}`, then follows `continuationCommand.token` through `browse {continuation}` up to `MAX_PAGES=300`.
- **Shape-resilient harvest** — `harvest()` recursively walks the response collecting `playlistVideoRenderer` (legacy) **and** `lockupViewModel` (new) rows plus the continuation token; `normalize()` maps either to `{videoId, setVideoId, title, percentWatched}`; `findPercent()` pulls `percentDurationWatched` (absent = 0). Cross-page dedup by videoId.

**Verified:** all scripts pass `node --check`; a standalone logic test (synthetic 2-page response, both shapes, a cross-page duplicate) passes all assertions — 5 unique videos in order, correct percents, watched-≥90 count = 2, legacy `setVideoId` kept, lockup `setVideoId` null.

**⚠️ Gap handed to #11:** the new `lockupViewModel` rows don't expose a `setVideoId` (the token removal needs), so `normalize()` sets it `null` for that shape. Legacy `playlistVideoRenderer` rows carry it. **#11 must resolve removal for lockup-shape rows** (e.g. find the per-row remove `serviceEndpoint`/`setVideoId` elsewhere in the lockup menu, or fall back to the DOM path). For most accounts YouTube still serves the legacy shape on the WL playlist page, so this is a resilience gap, not a day-one blocker.

**Pending live verification (yours):** with the extension loaded and signed in, open the WL page and reopen the popup — the tiles should show your real counts and the slider should recompute live.

### Live fix — continuation paging (only 100 videos returned)

First live test enumerated exactly 100 (one page), no error → `harvest` found no continuation token and stopped. Cause: it only recognized the **modern** `continuationItemRenderer.continuationCommand.token`, but the WL playlist serves the **legacy** `continuations[].nextContinuationData.continuation` shape. Fix: extracted a `tokenFrom(node)` that recognizes all known shapes (modern nested, bare `continuationCommand`, legacy `nextContinuationData`, `reloadContinuationData`); added a repeated-token loop guard and a `console.debug("[WLM] page N …")` trace. Logic test updated to page via the legacy shape — passes. Re-test in the browser: the popup console should show `[WLM] page 1, 2, 3…` and the full count.
