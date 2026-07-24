# Removing videos from Watch Later in a Chrome MV3 extension

Ticket: choose a mechanism to remove one / all videos from the signed-in user's
Watch Later (WL) playlist (`youtube.com/playlist?list=WL`). There is **no
supported public API** — the YouTube Data API v3 explicitly cannot touch `WL`
(WL is not a normal editable playlist for the Data API), so both viable paths
are unofficial.

## TL;DR recommendation

**Use the internal InnerTube `browse/edit_playlist` endpoint, called with
`fetch()` from a content script running in the `youtube.com` page origin.**
Fall back to DOM automation only if InnerTube proves too brittle in testing.

Rationale:
- InnerTube is what the page itself calls when you click "Remove from Watch
  Later", so it is the *authoritative* path and is dramatically faster and more
  reliable for "remove all" (one HTTP POST per video vs. open-menu → find-item →
  click → wait-for-reflow per video).
- It does not depend on rendered DOM, localized menu strings, or Polymer
  component internals that YouTube reshuffles frequently.
- The two hard inputs it needs — `setVideoId` per item and the auth/context —
  are both freely available from the WL page's own initial data and cookies, so
  a content script in the youtube.com origin can produce everything.

The one real cost: you must compute the `SAPISIDHASH` Authorization header
yourself (a `fetch()` from a content script does **not** auto-attach it, even
though cookies attach). That's ~15 lines of SubtleCrypto. See below.

---

## Mechanism 1 — DOM automation

Approach: on `playlist?list=WL`, for each item open the `⋮` action menu and
click "Remove from Watch Later".

### Selectors / ARIA hooks (current Polymer)
- Item container: `ytd-playlist-video-renderer`
- Per-item overflow menu button (three dots): inside the item,
  `ytd-menu-renderer yt-icon-button`, or the more resilient ARIA form
  `button[aria-label="Action menu"]` (label is **localized** — "Menu de ações",
  etc.).
- The menu is rendered **once, globally** (`ytd-popup-container` / a shared
  `tp-yt-iron-dropdown`), not per-item. After clicking `⋮` you query the popup
  for the removal item, e.g. iterate `tp-yt-paper-item` / `ytd-menu-service-item-renderer`
  and match text, or XPath `//span[contains(text(),"Remove from")]`. Text match
  is **localized and fragile**; the position of "Remove from Watch Later" in the
  menu is not stable either.
- Confirmation: removal is reflected by the item disappearing and the list
  re-flowing (client-side); there is no toast you can reliably depend on. You
  confirm by re-reading the DOM.

Sources for these selectors:
- https://gist.github.com/astamicu/eb351ce10451f1a51b71a1287d36880f
- https://github.com/gabenasci/yt-remove-watched-videos
- https://greasyfork.org/en/scripts/419655-youtube-add-playlist-remove-video-button/code

### Remove-one vs. remove-all
The list re-flows after each deletion, so the durable pattern is **"always act
on index [0]"**: repeatedly grab
`document.getElementsByTagName('ytd-playlist-video-renderer')[0]`, remove it,
wait, repeat. Do **not** cache a NodeList and iterate it — nodes get detached/
recycled by Polymer. WL also lazy-loads (~100 at a time), so remove-all must
`scrollIntoView()` / scroll to force more items to render as the top drains.
Community scripts drive this on a timer: `setInterval(..., 500–2000ms)`.

### Risks
- Breaks whenever YouTube renames a component, moves the menu item, or changes
  ARIA labels — historically frequent.
- Localization-dependent (aria-label + menu text).
- Slow: bounded by animation/reflow, ~0.5–2 s per video → minutes for a large
  WL.
- Timing races: click the menu before it's mounted, or remove before reflow
  settles, and you skip/desync. Community scripts are full of `setInterval`
  tuning precisely because of this.
- Notably, the *native* "Remove watched videos" bulk button is unreliable and
  often 502s — which is exactly why these per-item DOM scripts exist
  (https://github.com/gabenasci/yt-remove-watched-videos).

---

## Mechanism 2 — Internal InnerTube `edit_playlist` (recommended)

This is the endpoint the page fires on a real removal click.

### Endpoint
```
POST https://www.youtube.com/youtubei/v1/browse/edit_playlist?key=<INNERTUBE_API_KEY>
```
(`prettyPrint=false` is commonly appended.) The `key` query param is the web
client's `INNERTUBE_API_KEY`.

### Request body
```json
{
  "context": { ...INNERTUBE_CONTEXT... },
  "playlistId": "WL",
  "actions": [
    { "action": "ACTION_REMOVE_VIDEO", "setVideoId": "<per-item setVideoId>" }
  ]
}
```
- `action`: `ACTION_REMOVE_VIDEO`. (For adds it's `ACTION_ADD_VIDEO` with
  `addedVideoId`; there is also a `removeVideoParams` variant, but the
  `setVideoId` form is the one the WL/playlist page uses.)
- `setVideoId` is **not** the 11-char video ID. It is the playlist-item's
  position/identity token, unique to *this row in this playlist*. You must read
  it from the playlist data (see below). This is confirmed by the YouTube.js
  removal discussion:
  https://github.com/LuanRT/YouTube.js/issues/36
- You can batch multiple `{action, setVideoId}` objects in the `actions` array
  to remove several videos in **one** request — a big advantage for remove-all.

### Getting `setVideoId` (and the API key / context)
Everything needed is already on the WL page — no extra network calls strictly
required:
- `INNERTUBE_API_KEY`, `INNERTUBE_CONTEXT` (client name `WEB`, `clientVersion`,
  etc.): read from `window.ytcfg` (`ytcfg.get('INNERTUBE_API_KEY')`,
  `ytcfg.get('INNERTUBE_CONTEXT')`) or regex them out of the page HTML /
  `ytcfg.set(...)` script. See
  https://github.com/tombulled/innertube and
  https://medium.com/@aqib-2/extract-youtube-transcripts-using-innertube-api-2025-javascript-guide-dc417b762f49
- `setVideoId` per item: present in the WL initial data
  (`ytInitialData`) under each `playlistVideoRenderer.setVideoId`, and in
  continuation responses when you scroll/paginate. So the extension can enumerate
  every WL item's `{videoId, setVideoId}` by walking `ytInitialData` +
  `browse` continuations, without touching the DOM at all.

Note `ytcfg`/`ytInitialData`/`ytInitialPlayerResponse` live on the page's
**main-world** `window`. A content script runs in an **isolated world**, so
either (a) inject a small main-world script (`world: "MAIN"` in the manifest, or
`chrome.scripting.executeScript({world:'MAIN'})`) to read them and postMessage
back, or (b) regex them out of the page HTML text, which the isolated world can
read via the DOM. Cookies and `fetch` still work from the isolated world.

### Auth headers (the part you must build)
A `fetch()` issued from the youtube.com origin auto-attaches the login cookies
(`SID/HSID/SSID/APISID/SAPISID`). But InnerTube authenticated writes also
require an **`Authorization: SAPISIDHASH ...`** header, which the browser does
**not** add for you. Compute it:

```
now = floor(Date.now()/1000)
origin = "https://www.youtube.com"
hash = SHA1( now + " " + SAPISID + " " + origin )        // hex
Authorization: "SAPISIDHASH " + now + "_" + hash
```
Also send `Origin: https://www.youtube.com` and
`X-Origin: https://www.youtube.com` (both feed the same-origin/CSRF check), and
`X-Goog-AuthUser: 0` (or the correct multi-login index). The SAPISID value: read
`document.cookie` (or the `__Secure-3PAPISID` variant) — available to a
youtube.com content script. SHA-1 via `crypto.subtle.digest('SHA-1', ...)`.

Sources for the auth scheme:
- https://github.com/tombulled/innertube/issues/11
- https://gist.github.com/tangoabcdelta/acb591abc0f66c97750a79a89ab0d7cb
- https://yusufusta.github.io/ytstudio/

### Remove-one vs. remove-all
- Remove-one: one POST with a single `actions[0]`.
- Remove-all: enumerate every `setVideoId` from `ytInitialData` + continuations,
  then either send them **batched** in a single `actions` array, or chunk into
  groups (safer — very large single batches risk a 400/timeout). No DOM reflow,
  no scrolling-to-render dance is needed for the *removal* itself; you only
  paginate to *collect* the ids. Far faster and more deterministic than the DOM
  loop.

### Risks
- Unofficial/undocumented → YouTube can change body shape, param names, or the
  `SAPISIDHASH` scheme with no notice. Historically the `edit_playlist` shape has
  been stable for years, more stable than the DOM.
- `clientVersion` drift: if you hardcode it, it goes stale — always read it live
  from `ytcfg`.
- Rate limiting / anti-abuse: rapid bulk edits can draw 429/403 or transient
  502s (the native bulk button already 502s at scale). Chunk batches, add
  backoff, and don't hammer.
- If cookies/`SAPISID` are absent (logged out, cookie partitioning), the write
  401/403s.

---

## MV3-specific constraints (both mechanisms)

- **`host_permissions`**: `"https://www.youtube.com/*"` (add
  `https://www.youtube.com/youtubei/*` is covered by the wildcard).
- **Where fetch must originate**: issue the InnerTube `fetch` from a **content
  script running in the youtube.com tab**, so the request is same-origin and the
  auth cookies attach. A **service worker** fetch is cross-origin to the cookie
  jar's SameSite context; with MV3 the SW has no ambient page cookies and
  SameSite=Lax/Strict + partitioning make cookie attachment unreliable — prefer
  the content script. (If you must use the SW, you still have to build
  SAPISIDHASH yourself and cannot rely on the page's context.)
- Content script runs in an **isolated world**: it can `fetch`, read
  `document.cookie`, and read the DOM, but cannot see `window.ytcfg` /
  `ytInitialData` directly. Use a `world:"MAIN"` injected script or HTML regex to
  lift the API key, context, and `setVideoId`s, then do the authenticated
  `fetch` from the (isolated-world) content script where cookies attach.
- No remote code, no `eval` — everything above is plain `fetch` + SubtleCrypto,
  MV3-compliant.
- The SW is only needed for lifecycle/orchestration (e.g. messaging), not for
  the network call itself.

---

## Sources
- https://github.com/LuanRT/YouTube.js/issues/36 (ACTION_REMOVE_VIDEO / setVideoId; edit_playlist)
- https://developers.google.com/youtube/v3/docs/playlistItems/delete (official API — cannot edit WL)
- https://github.com/tombulled/innertube (INNERTUBE_API_KEY, context, client=WEB extraction)
- https://github.com/tombulled/innertube/issues/11 (SAPISIDHASH auth)
- https://gist.github.com/tangoabcdelta/acb591abc0f66c97750a79a89ab0d7cb (SAPISIDHASH format, required cookies/headers)
- https://yusufusta.github.io/ytstudio/ (InnerTube auth headers in practice)
- https://medium.com/@aqib-2/extract-youtube-transcripts-using-innertube-api-2025-javascript-guide-dc417b762f49 (reading ytcfg/key/context from page)
- https://gist.github.com/astamicu/eb351ce10451f1a51b71a1287d36880f (DOM: ytd-playlist-video-renderer, act-on-[0] loop)
- https://github.com/gabenasci/yt-remove-watched-videos (DOM per-item removal, native bulk 502 problem)
- https://greasyfork.org/en/scripts/419655-youtube-add-playlist-remove-video-button/code (menu/aria selectors)
