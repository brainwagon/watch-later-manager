# Research — Add-to-Watch-Later mechanism

Type: research
Status: resolved

## Question

How does a Chrome MV3 extension **add** a video to the signed-in user's Watch Later list — the mirror of the removal action confirmed in #01?

Confirm against the same InnerTube `browse/edit_playlist` endpoint used for removal:
- Is the action `ACTION_ADD_VIDEO` with an `addedVideoId` field (the bare 11-char video id, not a `setVideoId` token)? Can multiple adds be **batched** in one POST like removals?
- Are the auth requirements identical (same `SAPISIDHASH` header, `playlistId: "WL"`, ytcfg context)?
- **Dedup:** does adding a video already in WL create a duplicate, error, or no-op? (Decides whether import must diff against the current list first.)
- **Failure modes:** what happens for an unavailable/private/deleted video id, or a malformed id? Does the batch fail wholesale or per-action?
- **Rate limits:** any different ceiling than removal for bulk adds.

Deliverables: the concrete add request shape, batch behaviour, dedup semantics, and per-item vs. whole-batch error handling. Capture findings in `../research/07-add-mechanism.md`.

## Answer

**Add is the exact mirror of remove — confirmed from source** (LuanRT/YouTube.js `PlaylistManager.addVideos()`):

- **Action:** `{action:"ACTION_ADD_VIDEO", addedVideoId:"<11-char videoId>"}` on the same `POST /youtubei/v1/browse/edit_playlist?key=…`, `playlistId:"WL"`. Uses the **bare videoId** (not a `setVideoId` token — that's remove-only). **Adds batch** in one POST.
- **Auth/context:** identical `SAPISIDHASH` + ytcfg context as removal — nothing add-specific.

**Three items could NOT be confirmed from high-trust sources → adopt safe defaults in #08:**
- **Dedup: assume none.** Data API allows duplicates and users report WL dupes → **diff the import against the current WL list before adding** (the same browse call already gives each row's videoId).
- **Failure modes: unknown per-item vs whole-batch.** → validate ids client-side (`[A-Za-z0-9_-]{11}`), use **small batches (20–50)**, and **re-fetch + reconcile** after adding; log raw `response.data` during real testing to learn the shape.
- **Rate limits: none published.** → serialize requests with a short delay, exponential backoff on 429/401/403.

Full findings + citations: `../research/07-add-mechanism.md`.
