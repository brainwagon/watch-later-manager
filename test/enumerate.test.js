// Enumeration logic test — uses the REAL engine.js functions (harvest/normalize/
// tokenFrom) against a synthetic 2-page InnerTube response, including the legacy
// continuation shape the WL playlist actually serves and a cross-page duplicate.
const { harvest, normalize } = require("../engine.js");

let ok = true;
const eq = (label, got, want) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  if (!pass) ok = false;
  console.log((pass ? "PASS " : "FAIL ") + label + (pass ? "" : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
};

const legacyRow = (id, pct, hasResume) => ({
  playlistVideoRenderer: {
    videoId: id, setVideoId: "set_" + id, title: { runs: [{ text: "Legacy " + id }] },
    thumbnailOverlays: hasResume
      ? [{ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: pct } }]
      : [{ thumbnailOverlayTimeStatusRenderer: {} }],
  },
});
const lockupRow = (id, pct) => ({
  lockupViewModel: {
    contentId: id,
    metadata: { lockupMetadataViewModel: { title: { content: "Lockup " + id } } },
    contentImage: { thumbnailViewModel: { overlays: [{ thumbnailOverlayProgressBarViewModel: { percentDurationWatched: pct } }] } },
  },
});

const page1 = { contents: [
  legacyRow("aaaaaaaaaaa", 95, true),
  legacyRow("bbbbbbbbbbb", 0, false),
  legacyRow("ccccccccccc", 40, true),
  { continuations: [{ nextContinuationData: { continuation: "TOKEN_PAGE2" } }] }, // legacy shape
] };
const page2 = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [
  lockupRow("ddddddddddd", 100),
  lockupRow("eeeeeeeeeee", 12),
  legacyRow("aaaaaaaaaaa", 95, true), // cross-page duplicate -> de-duped
] } }] };

const pages = { first: page1, TOKEN_PAGE2: page2 };
const seen = new Set(), videos = [];
let data = pages.first, guard = 0;
while (guard++ < 50) {
  const acc = { rows: [], token: null };
  harvest(data, acc);
  for (const row of acc.rows) {
    const v = normalize(row);
    if (v.videoId && !seen.has(v.videoId)) { seen.add(v.videoId); videos.push(v); }
  }
  if (!acc.token) break;
  data = pages[acc.token];
}

eq("5 unique videos (dup dropped)", videos.length, 5);
eq("ids in order", videos.map((v) => v.videoId), ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd", "eeeeeeeeeee"]);
eq("percentWatched", videos.map((v) => v.percentWatched), [95, 0, 40, 100, 12]);
eq("legacy setVideoId kept", videos[0].setVideoId, "set_aaaaaaaaaaa");
eq("lockup setVideoId null", videos[3].setVideoId, null);
eq("watched >=90 count", videos.filter((v) => v.percentWatched >= 90).length, 2);

console.log(ok ? "\nALL PASS" : "\nFAILURES");
process.exit(ok ? 0 : 1);
