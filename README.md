# Watch Later Manager

A load-unpacked Chrome (MV3) extension to manage your YouTube **Watch Later** list:
remove videos you've watched past a threshold, remove all, export the list to CSV,
and import a CSV back in.

> **Status: feature-complete (v1.0.0).** All four features work against the live
> InnerTube API. Pure logic is unit-tested; the network/auth path is verified in the
> browser. Design/decision history lives under [`.scratch/watch-later-extension/`](.scratch/watch-later-extension/).

## Why

I watch a lot of YouTube on my TV and stash interesting videos with **Watch Later**.
Over years they pile up — my list runs to several hundred, dating back to before the
pandemic. The desktop UI only shows a handful at a time and deletes one video at a
time, so I never prune it. This extension does the bulk operations YouTube won't:
sweep out everything you've already watched, wipe the whole list, or round-trip it
through CSV.

## Install (load unpacked)

This isn't on the Chrome Web Store — you load it from source:

1. Clone or download this repo.
2. Open `chrome://extensions`.
3. Toggle **Developer mode** (top-right).
4. Click **Load unpacked** and select the repo folder (the one containing
   `manifest.json`).
5. Open <https://www.youtube.com/playlist?list=WL>, then click the 🕒 toolbar icon.

Off a Watch Later page the popup shows an "open Watch Later first" prompt.

## Features

| Feature | What it does |
|---------|--------------|
| **Remove watched** | Removes videos watched past an adjustable, persisted threshold (default 90%) |
| **Remove all** | Clears the entire list (behind a confirm) |
| **Export CSV** | Downloads `watch-later-YYYY-MM-DD.csv` — `videoId,url,title,percentWatched`, RFC 4180, newest first |
| **Import CSV** | Adds videos from a CSV back into Watch Later |

## How it works

There is no public API for Watch Later, so the extension drives YouTube's internal
**InnerTube** API the same way the site does: it lifts `ytcfg`/`ytInitialData` from
the page, authenticates with a `SAPISIDHASH` derived from the `SAPISID` cookie, and
calls `browse` (with continuation paging) to enumerate and `edit_playlist` to add and
remove. See the research notes and decision log under
[`.scratch/watch-later-extension/`](.scratch/watch-later-extension/) for the full
paper trail, including the two different response shapes YouTube serves and where they
bite.

## Layout

| File | World | Role |
|------|-------|------|
| `manifest.json` | — | MV3 manifest (popup action, two content scripts, `storage` + youtube host perms) |
| `popup.html/.css/.js` | extension | "Count-first" popup UI; talks to the engine via `chrome.tabs.sendMessage` |
| `engine.js` | ISOLATED content script | InnerTube client + message handlers |
| `extract.js` | MAIN content script | lifts `ytcfg` / `ytInitialData` from the page and posts them to the engine |
| `icons/` | — | toolbar/extension icon (wristwatch, brand red) — `icon.svg` source + `icon-{16,32,48,128}.png` |

Regenerate the PNGs from the SVG after editing `icons/icon.svg`:

```sh
cd icons && for s in 16 32 48 128; do \
  python3 -c "import cairosvg; cairosvg.svg2png(url='icon.svg', write_to='icon-$s.png', output_width=$s, output_height=$s)"; done
```

Architecture rationale: [`.scratch/watch-later-extension/issues/06-decide-mv3-architecture.md`](.scratch/watch-later-extension/issues/06-decide-mv3-architecture.md).

## Tests

Pure logic (enumeration harvest/normalize, CSV export, CSV import parse/plan) is
unit-tested against the real module code — no browser needed:

```sh
for t in test/*.test.js; do node "$t"; done
```

The network/auth path (SAPISIDHASH, InnerTube fetches) and the popup UI can only be
verified live in Chrome — see **Install** above.

## License

[MIT](LICENSE) © 2026 Mark VandeWettering
