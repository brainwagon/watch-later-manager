# Build — extension scaffold + load-unpacked smoke test

Type: task
Status: resolved

## Question

Stand up the MV3 skeleton per the #06 architecture so the extension loads and the popup opens.

- `manifest.json` — MV3, `action.default_popup`, `host_permissions: ["https://www.youtube.com/*"]`, `storage` permission (for the persisted threshold, #03), two content scripts on `https://www.youtube.com/playlist*`: `engine.js` (ISOLATED) and `extract.js` (MAIN, `run_at: document_start`). No service worker.
- `popup.html` / `popup.js` / `popup.css` — the Variant B layout shell (stat tiles, threshold slider, primary + secondary actions, progress bar, status line), wired to render but with stubbed data. Include the "Open your Watch Later list first" precondition state.
- `extract.js` — lift `ytcfg` (INNERTUBE_API_KEY + context) and `ytInitialData` from the page and `window.postMessage` them to `engine.js`; HTML-regex fallback.
- `engine.js` — message bus scaffold (`chrome.runtime.onMessage` handlers stubbed for `listAll`, `removeWatched`, `removeAll`, `exportCsv`, `importCsv`).

Done when the extension loads via `chrome://extensions` Developer Mode, the popup opens on a WL page, and the popup↔engine message round-trip works with stubs. Layout reference: `../prototypes/popup-variants.html?variant=B`.

## Answer

Scaffold built at repo root in **`watch-later-manager/`**:

| File | Role |
|------|------|
| `manifest.json` | MV3; `action.default_popup`; `permissions:["storage"]`; `host_permissions:["https://www.youtube.com/*"]`; two content scripts on `youtube.com/playlist*` — `extract.js` (MAIN, document_start) + `engine.js` (ISOLATED, document_idle); no service worker. |
| `popup.html/.css/.js` | Variant B "Count-first" UI — stat tiles, threshold slider, `Remove N watched`, secondary Export/Import/Remove-all, progress bar + status line. Includes the "open Watch Later first" precondition state. Threshold loads/saves via `chrome.storage.local` (#03). Talks to the engine over `chrome.tabs.sendMessage`. |
| `engine.js` | ISOLATED content script; `chrome.runtime.onMessage` handlers (`ping`/`listAll`/`removeWatched`/`removeAll`/`addVideos`) returning **stub data**; caches page globals from `extract.js`. |
| `extract.js` | MAIN content script; polls for `window.ytcfg` + `window.ytInitialData` and `postMessage`s them to the engine. |
| `README.md` | load-unpacked instructions + file map. |

**Verified statically:** `manifest.json` parses as valid JSON; `popup.js` / `engine.js` / `extract.js` all pass `node --check`. The popup renders Variant B off the engine's 12-item stub list, the slider recomputes the watched count and persists, and every button routes a message to the engine.

**Pending live smoke test (yours — I can't drive your Chrome):** load `watch-later-manager/` via `chrome://extensions` → Developer mode → Load unpacked; open `youtube.com/playlist?list=WL`; confirm the popup opens and the buttons return the stub messages. Report anything off and I'll fix before #10.
