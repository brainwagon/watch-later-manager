# Decide the "already played" threshold

Type: grilling
Status: resolved
Blocked by: 02

## Question

What watch-progress percentage counts as "already played" and therefore eligible for removal? Default proposal: **≥90%**.

Settle: the exact cutoff, whether it's a fixed constant or a user-adjustable setting in the extension, and how to treat entries YouTube shows with *no* progress bar (assume 0% → keep). This is blocked on the progress-metadata research because the achievable granularity (a real percentage vs. a coarse watched/unwatched flag) constrains what a "threshold" can even mean.

## Answer

- **User-adjustable** (not a fixed constant) — the Variant B popup's threshold slider.
- **Range 50–100%, default 90.** Floor of 50 keeps the tool a "remove things I basically finished" cleanup and prevents accidentally nuking barely-watched videos; 0/low values are deliberately out of range (0% would match the whole list, duplicating Remove-all).
- **Persist the last-used value** via `chrome.storage` (`local`), restored when the popup opens; falls back to 90 on first run.
- **Comparison:** integer `percentWatched >= threshold` (per #02, progress is only integer-granular anyway).
- **No-progress entries = 0%** (per #02, absence of a resume element), so they're always below the ≥50 threshold and always kept.
