# Ticket 07 — ADD-to-Watch-Later mechanism (mirror of removal)

**Question:** How does the extension ADD a video to the Watch Later ("WL") playlist,
as the mirror of the already-confirmed removal path?

**Short answer:** Add is the exact mirror of remove. Same InnerTube endpoint
(`POST /youtubei/v1/browse/edit_playlist`), same `playlistId:"WL"`, same auth/context/
headers. The only difference is the action object shape: add uses
`{action:"ACTION_ADD_VIDEO", addedVideoId:"<11-char videoId>"}` — the **bare videoId**,
NOT a per-row `setVideoId` token. Multiple ADD actions batch in one POST.

Dedup semantics and per-item vs whole-batch error handling are **not confirmed** by
public high-trust sources; safe defaults are recommended below.

---

## 1. Action shape — CONFIRMED

The add action is:

```json
{ "action": "ACTION_ADD_VIDEO", "addedVideoId": "<11-char videoId>" }
```

This is confirmed directly by the LuanRT/YouTube.js source, the most authoritative
open reverse-engineering of the private InnerTube API. Its `PlaylistManager.addVideos()`
builds a `playlistEditEndpoint` whose actions are produced by
`video_ids.map((id) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId: id }))`:

- https://github.com/LuanRT/YouTube.js/blob/main/src/core/managers/PlaylistManager.ts
  (method `addVideos(playlist_id, video_ids)`, ~lines 114–136)

Key contrast with removal (same file, `removeVideos()`): removal must first resolve each
video's per-row `set_video_id` and emit
`{ action:'ACTION_REMOVE_VIDEO', setVideoId: <token> }`. **Add does not need a token** —
it takes the raw 11-char videoId in `addedVideoId`. So the importer needs only the videoId
to add, whereas removal needs the per-row token (consistent with prior removal research).

The `playlistEditEndpoint` in YouTube.js resolves (via its `commandMetadata` apiUrl) to the
same InnerTube path already confirmed for removal:
`POST https://www.youtube.com/youtubei/v1/browse/edit_playlist?key=<INNERTUBE_API_KEY>`.

`playlistId:"WL"` is valid for add. Confirmed by the dnicolson gist (adds to WL via the
same action object) and consistent with removal already working against `playlistId:"WL"`:

- https://gist.github.com/dnicolson/f0bad1c78df4230adcbb4b0f124c931d
  (uses `{ addedVideoId: vid, action: 'ACTION_ADD_VIDEO' }`, `playlistId` incl. `"WL"`,
  and batches via `videoIds.map(...)`. Note: that gist targets the *older*
  `/service_ajax?name=playlistEditEndpoint` transport with `session_token`/`csn`; the
  action-object schema is identical to the modern `browse/edit_playlist` body.)

### Batching — CONFIRMED
Multiple ADD actions in one POST is supported and is the intended pattern. Both sources
map an array of video ids into an array of action objects inside a single request:

```json
{
  "context": { "...ytcfg INNERTUBE_CONTEXT..." },
  "playlistId": "WL",
  "actions": [
    { "action": "ACTION_ADD_VIDEO", "addedVideoId": "dQw4w9WgXcQ" },
    { "action": "ACTION_ADD_VIDEO", "addedVideoId": "9bZkp7q19f0" },
    { "action": "ACTION_ADD_VIDEO", "addedVideoId": "kJQP7kiw5Fk" }
  ]
}
```

Concrete full request:

```
POST https://www.youtube.com/youtubei/v1/browse/edit_playlist?key=<INNERTUBE_API_KEY>
Content-Type: application/json
Authorization: SAPISIDHASH <ts>_<sha1(ts + " " + SAPISID + " " + origin)>
X-Goog-AuthUser: 0
X-Origin: https://www.youtube.com
X-Youtube-Client-Name: 1
X-Youtube-Client-Version: <ytcfg INNERTUBE_CLIENT_VERSION>
Cookie: <ambient youtube.com cookies incl. SAPISID/__Secure-3PAPISID>

{ "context": {...}, "playlistId": "WL",
  "actions": [ { "action": "ACTION_ADD_VIDEO", "addedVideoId": "dQw4w9WgXcQ" } ] }
```

---

## 2. Auth / context / headers — CONFIRMED IDENTICAL to removal

Add and remove hit the same endpoint and are the same class of authenticated InnerTube
"browse/edit_playlist" call, so they use the identical machinery already validated for
removal:

- `context` = the `INNERTUBE_CONTEXT` object read from `ytcfg` (client name/version, etc.).
- `Authorization: SAPISIDHASH <timestamp>_<sha1(timestamp + " " + SAPISID + " " + "https://www.youtube.com")>`,
  self-computed in the content script from the `SAPISID` (or `__Secure-3PAPISID`) cookie.
- Same `X-Origin`, `X-Goog-AuthUser`, `X-Youtube-Client-Name/Version` headers and ambient
  cookies.

There is nothing add-specific in auth/context. (YouTube.js drives both add and remove
through the same `NavigationEndpoint.call(actions)` → same signed request pipeline:
https://github.com/LuanRT/YouTube.js/blob/main/src/core/managers/PlaylistManager.ts )

---

## 3. Dedup semantics — NOT CONFIRMED by sources → assume no dedup, diff first

No high-trust source documents what `ACTION_ADD_VIDEO` against `WL` does when the videoId
is already present. Searches of YouTube.js, tombulled/innertube, Invidious, and community
threads did not surface an authoritative statement.

What is known / suggestive (weak evidence, treat as context not proof):
- The official YouTube **Data API** (`playlistItems.insert`) explicitly **allows duplicate**
  entries in ordinary playlists (adding the same video twice creates two rows):
  https://developers.google.com/youtube/v3/docs/playlistItems/insert
  This is a different (public) API, but the private endpoint's ADD is the same conceptual
  operation and there is no reason to assume it dedups.
- User reports of duplicate entries appearing in Watch Later / playlists (from repeated
  add clicks) are consistent with "no server-side dedup":
  https://www.archyde.com/understanding-and-addressing-watch-later-issues-on-youtube/

**Recommendation (safe default): the importer MUST diff against the current WL contents
before adding.** Fetch the current WL list first (the same browse call already used to get
`setVideoId` tokens for removal exposes each row's `videoId`), compute
`toAdd = desiredVideoIds − currentVideoIds`, and only ADD the difference. This is correct
regardless of whether the server dedups, no-ops, or duplicates, so it removes the risk
entirely. Do not rely on server-side dedup.

---

## 4. Failure modes (unavailable/private/deleted/malformed id) — NOT CONFIRMED → assume batch-level failure, add defensively

No source documents per-action status granularity for `browse/edit_playlist`. YouTube.js
returns `response.data.actions` as an opaque blob and explicitly notes the per-action result
is *not yet parsed* (`// TODO: implement actions in the parser`), so even that library does
not model per-item success/failure:
- https://github.com/LuanRT/YouTube.js/blob/main/src/core/managers/PlaylistManager.ts
  (`return { playlist_id, action_result: response.data.actions }`)

Consequences and unknowns:
- Whether a single bad videoId (deleted / private / malformed / region-blocked) fails the
  **whole** POST or is silently skipped while the rest succeed is **unconfirmed**.
- Whether the response carries a per-action status array (e.g. a `STATUS_SUCCEEDED`-style
  field) is **unconfirmed** — could not be verified against any source. The importer should
  **log the raw `response.data` (esp. any `actions`/`status`/error fields) during real
  testing** to learn the actual shape, since it is undocumented.

**Recommendation (safe defaults):**
- **Validate videoIds before sending**: require the canonical 11-char `[A-Za-z0-9_-]{11}`
  form; drop anything malformed client-side so it never enters a batch.
- **Use small batches (e.g. 20–50 ids per POST)** rather than one giant POST, so that if
  the endpoint does fail the whole batch on one bad id, the blast radius is small and the
  importer can retry the batch splitting out the offender.
- **Treat the operation as needing verification**: after adding, re-fetch WL (or the delta)
  and reconcile `desired` vs `actual`; re-attempt any ids that did not land. This makes the
  importer correct even if failures are silent and per-item.
- Availability of a video (private/deleted) can optionally be pre-checked via a `player`/
  `next` call, but the re-fetch-and-reconcile loop already covers it, so pre-checking is
  an optimization, not a requirement.

---

## 5. Rate limits — NOT PUBLICLY DOCUMENTED → throttle conservatively

There is no published ceiling for the private `edit_playlist` endpoint (it is unofficial;
Google publishes quotas only for the Data API, which does not apply here). No high-trust
source states a concrete per-minute add limit.

**Recommendation (safe defaults) for bulk imports:**
- Prefer **batched actions per POST** (many `ACTION_ADD_VIDEO` in one request, see §1) over
  one-video-per-request — fewer requests is both faster and far less likely to trip
  abuse/anti-bot heuristics. Keep batch size moderate (≈20–50) per §4.
- **Serialize requests** (no parallel flooding) and insert a short delay between POSTs
  (e.g. a few hundred ms to ~1 s), with **exponential backoff on HTTP 429 / 401 / 403**.
- A 401/403 mid-run most likely means the SAPISIDHASH/timestamp went stale or the session
  needs refresh — recompute the auth header and retry rather than hammering.
- Assume YouTube may soft-throttle or temporarily flag aggressive automated editing; keep
  total throughput modest and resumable (the diff-and-reconcile loop in §3/§4 makes a
  partially-completed import safe to resume).

---

## Summary table

| Aspect | Status | Detail |
|---|---|---|
| Endpoint | CONFIRMED | `POST /youtubei/v1/browse/edit_playlist?key=…`, same as removal |
| playlistId | CONFIRMED | `"WL"` |
| Action shape | CONFIRMED | `{action:"ACTION_ADD_VIDEO", addedVideoId:"<11-char videoId>"}` — bare id, no `setVideoId` |
| Batching | CONFIRMED | Multiple ADD actions in one `actions[]` array |
| Auth/context/headers | CONFIRMED | Identical SAPISIDHASH + ytcfg context + headers as removal |
| Dedup on existing id | UNCONFIRMED | Assume NO dedup; **diff against current WL first** |
| Per-item vs batch errors | UNCONFIRMED | Assume batch-level; validate ids, small batches, re-fetch & reconcile |
| Per-action response status | UNCONFIRMED | Log raw `response.data` in testing to learn shape |
| Rate limits | UNDOCUMENTED | Batch, serialize, delay, backoff on 429/401/403 |

## Sources
- LuanRT/YouTube.js `PlaylistManager.ts` (add/remove action shapes, batching, endpoint):
  https://github.com/LuanRT/YouTube.js/blob/main/src/core/managers/PlaylistManager.ts
- dnicolson gist — add videos to a YouTube playlist (incl. `WL`) via `ACTION_ADD_VIDEO` /
  `addedVideoId`, batched: https://gist.github.com/dnicolson/f0bad1c78df4230adcbb4b0f124c931d
- YouTube Data API `playlistItems.insert` (context: duplicates allowed in public API):
  https://developers.google.com/youtube/v3/docs/playlistItems/insert
- tombulled/innertube (private InnerTube client reference):
  https://github.com/tombulled/innertube
- Watch Later duplicate-entry user reports (context for no-dedup assumption):
  https://www.archyde.com/understanding-and-addressing-watch-later-issues-on-youtube/
