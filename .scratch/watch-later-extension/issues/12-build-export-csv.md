# Build — Export CSV

Type: task
Status: resolved
Blocked by: 10

## Question

Implement CSV export per the #04 schema.

- Build rows from the normalized list (#10): `videoId,url,title,percentWatched` with a header row; whole list, played or not.
- RFC 4180 quoting (wrap fields containing `,` `"` or newline; double inner `"`); `\r\n` line endings. Only `title` ever needs quoting.
- Trigger download: `new Blob([csv], {type:"text/csv"})` → object URL → programmatic `<a download="watch-later-YYYY-MM-DD.csv">` click, from the popup. No `downloads` permission.

Done when clicking Export CSV downloads a well-formed file whose rows round-trip cleanly into the importer (#13).

## Answer

Implemented in `watch-later-manager/popup.js` (`exportCsv` + helpers `buildCsv`/`csvField`/`exportFilename`):

- **Schema (#04):** header `videoId,url,title,percentWatched`, one row per video over the whole loaded list; `url` derived as `https://www.youtube.com/watch?v=<videoId>`.
- **RFC 4180 quoting:** a field is wrapped in `"` only if it contains `,` `"` `\r` or `\n`; inner `"` doubled. In practice only `title` ever needs it. **CRLF** line endings, trailing CRLF.
- **Download:** `Blob([...],{type:"text/csv"})` → object URL → programmatic `<a download="watch-later-YYYY-MM-DD.csv">` click → revoke. No `downloads` permission (per #06).
- **Empty-list guard:** "Nothing to export" instead of an empty file.

**Verified:** `node --check` clean; a standalone test requiring `popup.js` passes all 15 assertions — field quoting (comma/doubled-quote/newline/number/null), the exact three sample rows, header + CRLF/line-count, filename format, and a videoId round-trip. (`popup.js` now guards its top-level `document` call and exports the pure helpers under `module.exports` so it's requirable in Node.)

Feeds #13: the importer reads this exact format, keys on the unquoted `videoId` column, and ignores `percentWatched`.
