# Decide MV3 architecture & message flow

Type: grilling
Status: resolved

## Question

Lock the Manifest V3 structure now that both research tickets have settled *where* the work runs (all InnerTube reads/writes happen in a content script on the youtube.com origin, for cookie/`SAPISIDHASH` auth).

Settle:
- **Component split** — content script does all InnerTube fetches (enumerate via continuation paging, remove via `edit_playlist`, read progress/title); does the UI live in a toolbar **popup** that messages the content script, or purely in on-page injected controls? (Coordinate with the #05 UI prototype.)
- **Lifting page globals** — how the content script obtains `ytcfg` (API key + context) and `ytInitialData`/`setVideoId`: a `world:"MAIN"` injected script posting back, vs. regex over the page HTML. Pick one and note the fallback.
- **Manifest** — `manifest_version: 3`, `host_permissions: ["https://www.youtube.com/*"]`, `content_scripts` match on the WL playlist page, any `web_accessible_resources` needed for the MAIN-world injector, and whether a service worker is needed at all (likely not).
- **Shape resilience** — decide the strategy for handling both the legacy Polymer and the newer view-model DOM/JSON shapes flagged in #02.

Graduated from the map's "MV3 architecture & manifest wiring" fog once #01 and #02 resolved. This decision, plus #03 (threshold), #04 (CSV) and #05 (UI), is the last gate before the build tickets graduate.

## Answer

**Surface:** toolbar **popup** (chosen by the user over on-page injection — deliberate invocation, no page clutter, robust to YouTube reflows, safer for destructive bulk actions).

**Component split — three parts, no service worker needed:**
1. **`engine.js` — content script, ISOLATED world**, declared on `https://www.youtube.com/playlist*`. Owns the whole InnerTube client: enumerate the WL list via continuation paging, compute `SAPISIDHASH` (reads `SAPISID` from `document.cookie`, hashes with SubtleCrypto), remove via `browse/edit_playlist`, read progress/title. Exposes a `chrome.runtime.onMessage` API: `{listAll, removeWatched(threshold), removeAll, exportCsv}`.
2. **`extract.js` — content script, MAIN world**, same match. Reads page globals `window.ytcfg` (INNERTUBE_API_KEY + context) and `ytInitialData` (first page items + `setVideoId` tokens + first continuation), and `window.postMessage`s them to `engine.js`. Regex over page HTML is the documented fallback if MAIN-world injection is ever blocked.
3. **`popup.{html,js}`** — the toolbar action UI (threshold input + three buttons + status area). Holds no YouTube logic; on click it finds the active tab and `chrome.tabs.sendMessage`s the engine, rendering progress/results it sends back. Exact look is #05's job.

**Manifest (MV3):**
```jsonc
{
  "manifest_version": 3,
  "action": { "default_popup": "popup.html" },
  "host_permissions": ["https://www.youtube.com/*"],
  "content_scripts": [
    { "matches": ["https://www.youtube.com/playlist*"], "js": ["engine.js"],  "world": "ISOLATED", "run_at": "document_idle" },
    { "matches": ["https://www.youtube.com/playlist*"], "js": ["extract.js"], "world": "MAIN",     "run_at": "document_start" }
  ]
}
```
No `service_worker` (the popup talks to the content script directly); no `web_accessible_resources` (MAIN-world content script needs none). `downloads` permission is **not** required — CSV export uses an in-page `Blob` + anchor `download` click from the popup.

**Shape resilience:** a small normalization layer maps either JSON shape — legacy `playlistVideoRenderer` or the newer `lockupViewModel` — to one internal record `{videoId, setVideoId, title, percentWatched}`. Prefer JSON; DOM scraping (handling both the legacy `#progress` overlay and the new `.ytThumbnailOverlayProgressBarHost…` view-model) is the fallback path.

**Popup precondition:** if the active tab isn't a YouTube WL page, the popup shows "Open your Watch Later list first" instead of the controls.
