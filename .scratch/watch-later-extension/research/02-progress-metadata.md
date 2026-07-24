# Ticket 02 — Reading watch-progress %, title, and URL for Watch Later entries

**Question.** For each entry on `youtube.com/playlist?list=WL`, where can a Chrome MV3 extension read (a) the **watch-progress percentage** (to apply a "watched ≥ threshold", default 90%, rule) and (b) the **title + watch URL** (to export the whole list)? Two surfaces investigated: the rendered **DOM** and the **InnerTube JSON** (`ytInitialData` + `/youtubei/v1/browse` continuations).

---

## TL;DR / Recommendation

- **Progress percentage is only exposed at integer (whole-percent) granularity, and only for videos that have actual resume progress.** Both surfaces derive it from the same field:
  - DOM: `#progress` div's inline `style="width: N%"` inside `ytd-thumbnail-overlay-resume-playback-renderer` (legacy) or the `.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment` view-model element (new UI).
  - JSON: `playlistVideoRenderer.thumbnailOverlays[].thumbnailOverlayResumePlaybackRenderer.percentDurationWatched` — an integer 0–100.
- **A video with zero progress simply has no resume-playback overlay at all** (no `#progress` element, no `thumbnailOverlayResumePlaybackRenderer` node). Treat "no overlay" as **0%**, not as missing data.
- **Fully-watched videos**: the overlay tends to report a high percent (often 100, sometimes capped just under). There is no separate boolean "watched" flag on the WL playlist renderer — you infer "watched" from the percent crossing your threshold.
- **Recommendation: use the InnerTube JSON surface as the source of truth, with the DOM as a fallback.** JSON gives you the *entire* list via continuation tokens without having to scroll the page, gives clean `videoId`/`title` strings, and gives the same integer percent. Read `ytInitialData` already present on the WL page, then page through `/youtubei/v1/browse` continuations. Use the DOM only if you specifically want to reflect exactly what the user currently sees, or as a resilience fallback when the JSON schema shifts.

---

## Surface 1 — DOM

### 1a. Progress bar

Each entry that has resume progress renders (legacy Polymer DOM):

```html
<ytd-thumbnail-overlay-resume-playback-renderer ...>
  <div id="progress"
       class="style-scope ytd-thumbnail-overlay-resume-playback-renderer"
       style="width: 10%;"></div>
</ytd-thumbnail-overlay-resume-playback-renderer>
```

- The numeric percent is the inline `style` `width`. Read it and parse:
  ```js
  const bar = row.querySelector('ytd-thumbnail-overlay-resume-playback-renderer #progress');
  const pct = bar ? parseFloat(bar.style.width) : 0;   // e.g. "10%" -> 10
  ```
- The value is a **whole-number percent string** (`"10%"`, `"47%"`, …). It is reliable *as a number* but only as granular as YouTube renders it (integer).
- **No bar element ⇒ no progress.** Videos that were never started don't get a `ytd-thumbnail-overlay-resume-playback-renderer` at all, so `querySelector` returns `null`; coalesce to `0`.
- Source: real captured YouTube markup showing `<div id="progress" ... style="width: 10%;">` and the read pattern `querySelector('ytd-thumbnail-overlay-resume-playback-renderer #progress').style.width` — https://github.com/yuzexia/sample-collection/blob/master/getYoutubeTemp.html

**Caveat — the UI is mid-migration to a view-model DOM.** On newer YouTube the resume bar is no longer the Polymer `#progress` div; it renders as view-model classes:
`.ytThumbnailOverlayProgressBarHostWatchedProgressBar` and `.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment`. Here the percentage is expressed by the segment element's width rather than a stable `#progress id`. An extension that scrapes the DOM must handle **both** shapes. Source: youtube-watchmarker issue #183, which documents needing these new class selectors in addition to `ytd-thumbnail-overlay-resume-playback-renderer` to catch progress bars in playlists/history/channels — https://github.com/sniklaus/youtube-watchmarker/issues/183

### 1b. Title + URL

Each row is a `ytd-playlist-video-renderer` containing:

```html
<a id="video-title"
   class="yt-simple-endpoint style-scope ytd-playlist-video-renderer"
   title="Full Video Title Here"
   href="/watch?v=VIDEOID&list=WL&index=N">…</a>
```

```js
const a = row.querySelector('#video-title');
const title = a.getAttribute('title') || a.textContent.trim();
const url   = new URL(a.getAttribute('href'), location.origin).href; // /watch?v=... -> absolute
const videoId = new URL(url).searchParams.get('v');
```

- `title` attribute holds the full (untruncated) title; `textContent` may be visually clipped.
- `href` is a relative `/watch?v=…` link (often carrying `&list=WL&index=`). Extract `v` for the canonical `https://www.youtube.com/watch?v=VIDEOID`.
- Source: same captured markup showing `<a id="video-title" ... title="…" href="/watch?v=…">` — https://github.com/yuzexia/sample-collection/blob/master/getYoutubeTemp.html

### DOM limitation: lazy loading

The WL list is **virtualized / lazy-loaded** — only rows near the viewport exist in the DOM. To export the *whole* list from the DOM you must programmatically scroll to the bottom repeatedly (and, with modern virtual scrolling, rows can also be *recycled out*), which is fragile. This is the main reason to prefer the JSON surface for a full export.

---

## Surface 2 — InnerTube JSON

### 2a. Where the data lives

The WL page ships an inlined `ytInitialData` object (a `<script>` global). The playlist rows arrive as a list of `playlistVideoRenderer` nodes. For each node:

- **Title:** `playlistVideoRenderer.title` (a "runs"/"simpleText" text object — take `.runs[0].text` or `.simpleText`).
- **Video ID:** `playlistVideoRenderer.videoId`.
- **Watch URL:** build from `videoId` → `https://www.youtube.com/watch?v=<videoId>`  (also available as `navigationEndpoint.watchEndpoint.videoId` / `commandMetadata.webCommandMetadata.url`).
- **Progress percent:** walk `playlistVideoRenderer.thumbnailOverlays[]`, find the element whose key is `thumbnailOverlayResumePlaybackRenderer`, and read `.percentDurationWatched`.

Field-path confirmation from the YouTube.js (LuanRT) parser — the canonical open-source InnerTube parser:

- `PlaylistVideo` parses `title` (`new Text(data.title)`), `id` (`data.videoId`), and `thumbnail_overlays` (`Parser.parseArray(data.thumbnailOverlays)`). Source: https://github.com/LuanRT/YouTube.js/blob/main/src/parser/classes/PlaylistVideo.ts
- The resume overlay node maps to `ThumbnailOverlayResumePlayback`, whose sole field is `percent_duration_watched = data.percentDurationWatched` (typed `number`). Source: https://github.com/LuanRT/YouTube.js/blob/main/src/parser/classes/ThumbnailOverlayResumePlayback.ts

Illustrative shape:

```jsonc
{
  "playlistVideoRenderer": {
    "videoId": "VIDEOID",
    "title": { "runs": [ { "text": "Full Video Title" } ] },
    "thumbnailOverlays": [
      { "thumbnailOverlayTimeStatusRenderer": { "text": { "simpleText": "12:34" } } },
      { "thumbnailOverlayResumePlaybackRenderer": { "percentDurationWatched": 47 } },
      { "thumbnailOverlayNowPlayingRenderer": { /* ... */ } }
    ]
  }
}
```

### 2b. Granularity & the no-progress case

- `percentDurationWatched` is an **integer 0–100** (whole percent — same granularity as the DOM `width`). This is the finest granularity YouTube exposes on the playlist surface; there is no seconds-watched / fractional field on the playlist renderer. (YouTube's public Data API v3 does *not* expose per-user watch progress at all, so InnerTube is the only source.)
- **Zero-progress videos have no `thumbnailOverlayResumePlaybackRenderer` entry in `thumbnailOverlays[]`.** Absence ⇒ treat as `0`. Don't require the key to exist.
- There is **no explicit "fully watched" boolean** on the playlist row; near-100 percent is the signal. Apply your ≥90% threshold to `percentDurationWatched` (defaulting to 0 when the overlay is absent).

### 2c. Enumerating the ENTIRE lazy-loaded list (continuations)

Only the first page (~100 items) is in `ytInitialData`. The rest come from continuation tokens against the InnerTube browse endpoint.

1. **First page:** parse `ytInitialData`. The row list lives under
   `contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[…].itemSectionRenderer.contents[…].playlistVideoListRenderer.contents[]`
   (an array of `playlistVideoRenderer` plus, at the end, one `continuationItemRenderer`).
2. **Continuation token:** the last array element is
   `continuationItemRenderer.continuationEndpoint.continuationCommand.token`.
   Source (general ytInitialData → continuationItemRenderer.continuationEndpoint.continuationCommand.token pattern, and the browse endpoint): https://dev.to/0012303/youtube-has-a-hidden-api-that-needs-no-api-key-here-is-how-to-use-it-2n9e
3. **Fetch next page:** POST to
   `https://www.youtube.com/youtubei/v1/browse?key=<INNERTUBE_API_KEY>`
   with JSON body `{ "context": { "client": { … from ytcfg … } }, "continuation": "<token>" }`.
   Take the API key + client context from the page's `ytcfg` (`ytcfg.get('INNERTUBE_API_KEY')`, `ytcfg.get('INNERTUBE_CONTEXT')`).
4. **Response shape:** the next batch is at
   `onResponseReceivedActions[0].appendContinuationItemsAction.continuationItems[]`
   — again a list of `playlistVideoRenderer` plus a trailing `continuationItemRenderer` with the *next* token.
5. **Loop** until there is no trailing `continuationItemRenderer` (no more token) → you've read the whole list.

Because WL is private, requests must carry the user's YouTube auth. **In a content script running on `youtube.com` the page cookies (and the `SAPISIDHASH`/`Authorization` machinery) are already in scope**, so `fetch(..., {credentials: 'include'})` with the page's `ytcfg` context works without you reconstructing auth — this is the big advantage of doing it from an on-page content script rather than a background service worker. (Continuation/browse pagination pattern corroborated by Invidious' migration to the `/youtubei/v1/browse` endpoint for playlists and its continuation handling — https://git.linux.ucla.edu/lug/invidious/commit/344ccf3b03f640fa65504d45a1fa8df87e1c744c and https://git.linux.ucla.edu/lug/invidious/commit/c87aa8671cd6d4a2d48248c27bfd8aca9c62ccee)

### 2d. Schema-drift warning

YouTube is migrating some playlist surfaces from `playlistVideoRenderer` to the newer `lockupViewModel` shape (video id at `…contentId`/`watchEndpoint.videoId`, title at `lockupMetadataViewModel.title.content`, and the progress bar as a `thumbnailBottomOverlayViewModel` / progress-bar view-model rather than `thumbnailOverlayResumePlaybackRenderer`). WL still commonly returns `playlistVideoRenderer`, but a robust extension should detect **either** node type. Source: Invidious commit that removed `playlistVideoRenderer` in favor of `lockupViewModel` parsing — https://github.com/iv-org/invidious/commit/08f8622

---

## Concrete recommendation for the extension

1. **Primary path (full export + progress):** From a content script on `playlist?list=WL`, read `ytInitialData` + `ytcfg`, extract the first page of `playlistVideoRenderer` nodes, then loop `/youtubei/v1/browse` continuations (§2c) until exhausted. Per item collect:
   - `videoId` → `title` (from `title.runs[0].text` / `simpleText`) → `url = https://www.youtube.com/watch?v=<videoId>`.
   - `percent = thumbnailOverlays.find(o => o.thumbnailOverlayResumePlaybackRenderer)?.thumbnailOverlayResumePlaybackRenderer.percentDurationWatched ?? 0`.
   - Also handle the `lockupViewModel` fallback shape (§2d).
2. **Threshold rule:** `watched = percent >= threshold` (default `90`). Treat missing overlay as `percent = 0`.
3. **DOM fallback:** if the JSON schema breaks, scrape visible rows: `#video-title` (title/href) + `ytd-thumbnail-overlay-resume-playback-renderer #progress` `style.width` OR the `.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment` width; coalesce missing bar → 0%. Requires scroll-to-load for a full export, so use JSON for completeness.
4. **Granularity expectation:** progress is integer percent from both surfaces; a 90% threshold is safely within that resolution.

---

## Sources

- Real captured WL/thumbnail markup — `#progress` `style="width: N%"`, `#video-title` title/href: https://github.com/yuzexia/sample-collection/blob/master/getYoutubeTemp.html
- youtube-watchmarker issue #183 — legacy `ytd-thumbnail-overlay-resume-playback-renderer` **and** new `.ytThumbnailOverlayProgressBarHostWatchedProgressBar[Segment]` view-model classes: https://github.com/sniklaus/youtube-watchmarker/issues/183
- YouTube.js `PlaylistVideo` parser — `title`, `videoId`, `thumbnailOverlays`: https://github.com/LuanRT/YouTube.js/blob/main/src/parser/classes/PlaylistVideo.ts
- YouTube.js `ThumbnailOverlayResumePlayback` parser — `percentDurationWatched` (number): https://github.com/LuanRT/YouTube.js/blob/main/src/parser/classes/ThumbnailOverlayResumePlayback.ts
- InnerTube usage / `ytInitialData` → `continuationItemRenderer.continuationEndpoint.continuationCommand.token` → `/youtubei/v1/browse` POST: https://dev.to/0012303/youtube-has-a-hidden-api-that-needs-no-api-key-here-is-how-to-use-it-2n9e
- Invidious — browse endpoint for playlists + continuation handling: https://git.linux.ucla.edu/lug/invidious/commit/344ccf3b03f640fa65504d45a1fa8df87e1c744c , https://git.linux.ucla.edu/lug/invidious/commit/c87aa8671cd6d4a2d48248c27bfd8aca9c62ccee
- Invidious — migration `playlistVideoRenderer` → `lockupViewModel` (schema-drift warning): https://github.com/iv-org/invidious/commit/08f8622
