# Research — Watch Later removal mechanism

Type: research
Status: resolved

## Question

How can a Chrome MV3 extension remove a video from the signed-in user's Watch Later list, given there is no supported public API?

Determine and compare the viable mechanisms:
- **DOM automation** — click the per-item "⋮" menu → "Remove from Watch Later" on the WL page (`youtube.com/playlist?list=WL`). What selectors/ARIA hooks are stable? How is the action confirmed?
- **Internal InnerTube API** — the `browse`/`playlist/edit` (`playlistEditEndpoint`, action `ACTION_REMOVE_VIDEO`) endpoints the page itself calls. What request shape, headers (SAPISIDHASH auth), and tokens are required, and can they be issued from a content script running in the page origin?

Deliverables: a recommendation (DOM vs InnerTube) with the concrete call/selectors, how "remove all" differs from "remove one", and the main fragility/rate-limit risks. Capture findings in `../research/01-removal-mechanism.md`.

## Answer

**Recommendation: InnerTube `browse/edit_playlist`, called via `fetch()` from a content script running in the youtube.com page origin.** It's the authoritative path the page itself fires on a real removal click — faster and more deterministic than DOM clicking (batches many removals per POST), and independent of localized menu strings / fragile Polymer internals.

Concrete facts:
- **Request:** `POST https://www.youtube.com/youtubei/v1/browse/edit_playlist?key=<INNERTUBE_API_KEY>`, body `{context, playlistId:"WL", actions:[{action:"ACTION_REMOVE_VIDEO", setVideoId:<...>}]}`. Multiple actions batch in one POST → remove-all is a single (or chunked) call.
- **`setVideoId` is the per-row playlist-item token, NOT the video id** — read from `ytInitialData → playlistVideoRenderer.setVideoId` (+ continuations). API key + `context` come from `window.ytcfg`.
- **Auth gotcha:** a content-script fetch attaches login cookies but you must add the `Authorization: SAPISIDHASH <ts>_SHA1("<ts> <SAPISID> https://www.youtube.com")` header yourself (SubtleCrypto), plus `Origin`/`X-Origin`/`X-Goog-AuthUser`.
- **MV3:** `host_permissions: https://www.youtube.com/*`; fetch from the **content script** (same-origin, cookies attach), not the service worker. Content script is isolated-world, so lift `ytcfg`/`ytInitialData`/`setVideoId` via a `world:"MAIN"` injected script (or HTML regex), then fetch from the isolated world.
- **DOM fallback** documented: iterate `ytd-playlist-video-renderer[0]` repeatedly (list re-flows) + scroll-to-load on a 500–2000ms timer. Slow, localized-string-dependent, breakage-prone. Native "Remove watched videos" button is itself unreliable (502s).

Full findings + citations: `../research/01-removal-mechanism.md`.
