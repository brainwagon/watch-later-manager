# Research — Per-video progress & metadata source

Type: research
Status: resolved

## Question

For each entry on the Watch Later page, where can the extension read (a) the **watch-progress** (how much of the video has been played, to apply the "watched past a threshold" rule) and (b) the **title + watch URL** (for CSV export of the whole list)?

Investigate both surfaces:
- **DOM** — the red "resume" progress bar element (`#progress` / `ytd-thumbnail-overlay-resume-playback-renderer`) and its width/style as a percentage; the title (`#video-title`) and href on each `ytd-playlist-video-renderer`.
- **InnerTube JSON** — the `playlistVideoRenderer` payload; look for `percentDurationWatched` / `thumbnailOverlays` resume data, `title`, and `videoId`.

Deliverables: which surface reliably yields a **numeric percentage** (needed for a threshold), the granularity available, and how to enumerate the *entire* lazy-loaded list. Note whether videos with zero progress simply lack the bar. Capture findings in `../research/02-progress-metadata.md`.

## Answer

Use the **InnerTube JSON as source of truth from an on-page content script**, with DOM scraping as a resilience fallback.

- **Progress %** is available at **integer (whole-percent) granularity** on both surfaces: JSON `playlistVideoRenderer.thumbnailOverlays[].thumbnailOverlayResumePlaybackRenderer.percentDurationWatched` (int 0–100); DOM `#progress` div's inline `style="width: N%"`. A ≥90% integer threshold works cleanly.
- **No-progress entries have no resume element at all** — coalesce absence to `0%`, don't treat as missing. There's no "watched" boolean; you infer it from the percent.
- **Title + URL:** JSON `playlistVideoRenderer.title` + `videoId`; DOM `#video-title` anchor's `title` attr + `href`.
- **Full-list enumeration:** WL is virtualized, so DOM scraping needs fragile scroll-to-load. Prefer JSON: read `ytInitialData` for page 1, then loop `continuationCommand.token` against `POST /youtubei/v1/browse` (ytcfg key + context), reading `appendContinuationItemsAction.continuationItems[]` until no continuation remains.
- **Caveat:** YouTube is mid-migration to a view-model shape (`lockupViewModel` JSON / `.ytThumbnailOverlayProgressBarHost…` DOM); a robust extension should handle both old and new shapes.

Full findings + citations: `../research/02-progress-metadata.md`.
