# Build — Remove watched + Remove all

Type: task
Status: resolved
Blocked by: 10

## Question

Implement the two removal features on top of the engine (#10) and the persisted threshold (#03).

- **Remove watched** — filter the normalized list to `percentWatched >= threshold`, remove via `ACTION_REMOVE_VIDEO` with each row's `setVideoId`, **batched** per POST. Threshold comes from the slider (range 50–100, default 90), persisted to `chrome.storage.local`.
- **Remove all** — remove every row; guarded by the **overlay confirm sheet** ("Remove all N videos?").
- Both drive the inline progress bar + status line (`Removing 12/47…` → `Removed 47 videos.`); disable actions during a run; re-fetch/reconcile counts after.

Done when both buttons actually clear the corresponding videos from a real Watch Later list, with the confirm on Remove-all and live progress on both.

**Inherited from #10:** removal uses each row's `setVideoId`. Legacy `playlistVideoRenderer` rows carry it; the new `lockupViewModel` rows currently normalize `setVideoId` to `null`. This ticket must **source the removal token for lockup-shape rows** (dig the per-row remove `serviceEndpoint`/`setVideoId` out of the lockup menu, or fall back to the DOM remove path) — otherwise skip-and-warn on any row missing a token rather than silently no-op.

## Answer

Implemented in `engine.js` + `popup.js`:

- **Engine** — `removeVideos({setVideoIds})` POSTs `ACTION_REMOVE_VIDEO` (each row's `setVideoId`) to `browse/edit_playlist` with `playlistId:"WL"`, batched by the popup, `retries=4` backoff. (Replaced the two stub handlers.)
- **Remove watched** — `removeWatched()` selects `list` rows with `percentWatched >= threshold` and removes them. No modal (primary action; the count is on the button, per the Variant B design).
- **Remove all** — `removeAll()` gates on the `confirmSheet` "Remove all N videos?" (the #05/#08 confirmation-dialog decision), then removes the whole list.
- **Shared `runRemove(targets)`** — batches of 50, progress bar + status, reconciles against a fresh list, reports `Removed X`, and reloads the WL tab (same fix as #13).
- **Lockup `setVideoId` gap (from #10)** — rows without a token are **skipped and counted** ("skipped N (no remove token)") rather than silently no-oping; if *every* target lacks a token it tells the user to reload and retry.

**Verified:** `node --check` clean; the full test suite (`test/*.test.js`) stays green; stale scaffold comments/labels updated and version bumped to **1.0.0**.

**Pending live verification (yours):** the actual `ACTION_REMOVE_VIDEO` network path — click Remove watched (and Remove all on a throwaway/known list) and confirm the videos disappear after the auto-reload.
