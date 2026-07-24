# Decide the CSV export schema

Type: grilling
Status: resolved

## Question

Nail down the exact CSV the export button produces. Already decided: whole list (played or not), columns for **url + title**, CSV format.

Settle the remaining formatting details:
- Column order and whether to include a header row.
- Whether to add any extra columns while we're here (e.g. `videoId`, channel, watched-%) or keep strictly url + title.
- Quoting/escaping rule for titles containing commas, quotes, or newlines (RFC 4180 double-quote?).
- Download filename (e.g. `watch-later-YYYY-MM-DD.csv`) and how the download is triggered from the extension.

## Answer

**Schema — four columns with a header row, in this order:**

```csv
videoId,url,title,percentWatched
dQw4w9WgXcQ,https://www.youtube.com/watch?v=dQw4w9WgXcQ,Never Gonna Give You Up,0
_OBlgSz8sSM,https://www.youtube.com/watch?v=_OBlgSz8sSM,"Chopin: Nocturne op.9 No.2, live",93
```

- **`videoId`** — the bare 11-char id. Explicit column so import (#08) reads identity directly, robust to any url-format quirks; url parsing is the fallback.
- **`url`** — canonical `https://www.youtube.com/watch?v=<videoId>`.
- **`title`** — human-readable; not used for identity on import.
- **`percentWatched`** — integer 0–100 (per #02; no-progress = `0`). Appended so external processing scripts can tell whether/how much each video was viewed. **Informational only** — import ignores this column.
- **Header row: yes** (`videoId,url,title,percentWatched`) — opens cleanly in Excel/Sheets; import detects and skips it.
- **Scope:** the whole list, played or not (unchanged).

> **Amended 2026-07-23** (user changed their mind): `percentWatched` appended as a fourth column. Original decision was the three columns `videoId,url,title`.

**Quoting — RFC 4180:** wrap a field in double quotes only if it contains a comma, double quote, or newline; escape inner `"` by doubling it (`""`). In practice only `title` ever needs it; `videoId`/`url` never do. Emit `\r\n` line endings (RFC 4180) — parsers accept `\n` too.

**Filename:** `watch-later-YYYY-MM-DD.csv` (today's date).

**Download trigger:** build the CSV string → `new Blob([csv], {type:"text/csv"})` → object URL → programmatic `<a download>` click, from the popup. No `downloads` permission needed (consistent with the #06 architecture decision).

**Feeds #08 (import):** the importer reads the `videoId` column as authoritative (parse `url` only if `videoId` is blank/invalid), skips the header line, and **ignores `percentWatched`**.
