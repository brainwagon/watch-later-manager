// Watch Later Manager — content-script engine.
// Isolated world. Owns the InnerTube client: same-origin fetches from here attach
// the login cookies, so all reads/writes to Watch Later run in this file.
//
//   - auth   : SAPISIDHASH header computed from the SAPISID cookie (SubtleCrypto)
//   - list   : POST /youtubei/v1/browse (browseId "VLWL") then follow continuation
//              tokens until the whole virtualized list is enumerated
//   - shape  : normalize legacy playlistVideoRenderer AND new lockupViewModel rows
//              to one record {videoId, setVideoId, title, percentWatched}
//   - write  : removeVideos (ACTION_REMOVE_VIDEO by setVideoId) and addVideos
//              (ACTION_ADD_VIDEO by videoId) — batched by the popup, backoff on retry.

(function () {
  const ORIGIN = "https://www.youtube.com";
  const PAGE_TAG = "WLM_PAGE_DATA";
  const REQ_TAG = "WLM_REQUEST";
  const MAX_PAGES = 300; // safety cap (~thousands of videos at ~100/page)

  // ---- page globals (from extract.js) -------------------------------------
  let cfg = null; // {apiKey, context, ...}
  if (typeof window !== "undefined") {
    window.addEventListener("message", (e) => {
      if (e.source !== window || e.origin !== ORIGIN) return;
      if (e.data && e.data.source === PAGE_TAG && e.data.cfg) cfg = e.data.cfg;
    });
  }

  function getCfg(timeoutMs = 4000) {
    if (cfg) return Promise.resolve(cfg);
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const tick = setInterval(() => {
        if (cfg) {
          clearInterval(tick);
          resolve(cfg);
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(tick);
          reject(new Error("Couldn't read the page's YouTube config. Reload the Watch Later tab."));
        } else {
          window.postMessage({ source: REQ_TAG }, ORIGIN); // ask extract.js to re-post
        }
      }, 200);
    });
  }

  // ---- auth ---------------------------------------------------------------
  function cookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }
  async function sha1hex(str) {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  async function authHeader() {
    const sapisid = cookie("SAPISID") || cookie("__Secure-3PAPISID");
    if (!sapisid) throw new Error("Not signed in to YouTube (no SAPISID cookie).");
    const ts = Math.floor(Date.now() / 1000);
    const hash = await sha1hex(`${ts} ${sapisid} ${ORIGIN}`);
    return `SAPISIDHASH ${ts}_${hash}`;
  }

  // ---- InnerTube fetch ----------------------------------------------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function innertube(endpoint, body, retries = 0) {
    const c = await getCfg();
    const url = `${ORIGIN}/youtubei/v1/${endpoint}` + (c.apiKey ? `?key=${c.apiKey}` : "");
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: await authHeader(), // recomputed each attempt (fresh timestamp)
          "X-Origin": ORIGIN,
          "X-Goog-AuthUser": "0",
        },
        body: JSON.stringify({ context: c.context, ...body }),
      });
      if (res.ok) return res.json();
      // Back off and retry on rate-limit / transient auth / server errors.
      const transient = res.status === 429 || res.status === 401 || res.status === 403 || res.status >= 500;
      if (!transient || attempt >= retries) {
        throw new Error(`InnerTube ${endpoint} failed: HTTP ${res.status}`);
      }
      await sleep(400 * Math.pow(2, attempt)); // 400ms, 800ms, 1600ms, …
    }
  }

  // ---- enumeration --------------------------------------------------------
  // Walk an arbitrary InnerTube response tree, collecting playlist rows (either
  // shape) and the next continuation token. Resilient to layout churn.
  // A continuation token can arrive in several shapes depending on which layout
  // YouTube serves for the WL playlist. Recognize all of them.
  function tokenFrom(node) {
    // modern: continuationItemRenderer -> continuationEndpoint -> continuationCommand.token
    const ci = node.continuationItemRenderer;
    if (ci && ci.continuationEndpoint && ci.continuationEndpoint.continuationCommand &&
        ci.continuationEndpoint.continuationCommand.token) {
      return ci.continuationEndpoint.continuationCommand.token;
    }
    // modern (bare): a continuationCommand anywhere
    if (node.continuationCommand && node.continuationCommand.token) return node.continuationCommand.token;
    // legacy playlist: continuations[] -> nextContinuationData.continuation
    if (node.nextContinuationData && node.nextContinuationData.continuation) return node.nextContinuationData.continuation;
    if (node.reloadContinuationData && node.reloadContinuationData.continuation) return node.reloadContinuationData.continuation;
    return null;
  }

  function harvest(node, acc) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const x of node) harvest(x, acc);
      return;
    }
    if (node.playlistVideoRenderer) acc.rows.push({ kind: "legacy", r: node.playlistVideoRenderer });
    else if (node.lockupViewModel) acc.rows.push({ kind: "lockup", r: node.lockupViewModel });
    const tok = tokenFrom(node);
    if (tok) acc.token = tok;
    for (const k in node) harvest(node[k], acc);
  }

  function findPercent(obj) {
    // percentDurationWatched appears in the resume-playback overlay (both shapes).
    let found = 0;
    (function walk(n) {
      if (!n || typeof n !== "object" || found) return;
      if (typeof n.percentDurationWatched === "number") {
        found = n.percentDurationWatched;
        return;
      }
      for (const k in n) walk(n[k]);
    })(obj);
    return found;
  }

  function normalize(row) {
    if (row.kind === "legacy") {
      const r = row.r;
      const title = r.title && (r.title.simpleText || (r.title.runs && r.title.runs[0] && r.title.runs[0].text));
      return {
        videoId: r.videoId || null,
        setVideoId: r.setVideoId || null, // playlist-item token, needed for removal (#11)
        title: title || "(untitled)",
        percentWatched: findPercent(r),
      };
    }
    // new lockupViewModel shape
    const r = row.r;
    const md = r.metadata && r.metadata.lockupMetadataViewModel;
    const title = md && md.title && md.title.content;
    return {
      videoId: r.contentId || null,
      setVideoId: null, // not exposed in lockup rows; removal path resolved in #11
      title: title || "(untitled)",
      percentWatched: findPercent(r),
    };
  }

  async function listAll() {
    const seen = new Set();
    const videos = [];
    const usedTokens = new Set();

    let data = await innertube("browse", { browseId: "VLWL" });
    let pages = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      pages++;
      const acc = { rows: [], token: null };
      harvest(data, acc);
      let added = 0;
      for (const row of acc.rows) {
        const v = normalize(row);
        if (v.videoId && !seen.has(v.videoId)) {
          seen.add(v.videoId);
          videos.push(v);
          added++;
        }
      }
      console.debug(`[WLM] page ${pages}: +${added} rows, total ${videos.length}, token ${acc.token ? "yes" : "none"}`);
      // Stop if there's no next token or we'd repeat one (guards against loops).
      if (!acc.token || usedTokens.has(acc.token)) break;
      usedTokens.add(acc.token);
      data = await innertube("browse", { continuation: acc.token });
    }
    return { videos, pages };
  }

  // ---- message bus --------------------------------------------------------
  const handlers = {
    ping: async () => ({ ok: true, hasCfg: !!cfg, signedIn: !!(cookie("SAPISID") || cookie("__Secure-3PAPISID")) }),

    listAll: async () => await listAll(),

    // #11 — remove a batch of videos by their per-row setVideoId token. The popup
    // selects which rows (watched-past-threshold, or all) and drives batching.
    removeVideos: async (msg) => {
      const ids = (msg.setVideoIds || []).filter((s) => typeof s === "string" && s);
      if (!ids.length) return { ok: true, count: 0 };
      const actions = ids.map((setVideoId) => ({ action: "ACTION_REMOVE_VIDEO", setVideoId }));
      await innertube("browse/edit_playlist", { playlistId: "WL", actions }, 4); // retry w/ backoff
      return { ok: true, count: ids.length };
    },
    // #13 — add a batch of videoIds (parsed from an imported CSV) to Watch Later.
    // The popup sends one batch per call so it can render progress between batches.
    addVideos: async (msg) => {
      const ids = (msg.videoIds || []).filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
      if (!ids.length) return { ok: true, count: 0 };
      const actions = ids.map((id) => ({ action: "ACTION_ADD_VIDEO", addedVideoId: id }));
      await innertube("browse/edit_playlist", { playlistId: "WL", actions }, 4); // retry w/ backoff
      return { ok: true, count: ids.length };
    },
  };

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      const fn = msg && handlers[msg.type];
      if (!fn) return false;
      fn(msg)
        .then(sendResponse)
        .catch((e) => sendResponse({ error: String((e && e.message) || e) }));
      return true; // async sendResponse
    });
  }

  // Exposed for the standalone Node tests (harmless in the extension).
  if (typeof module !== "undefined") {
    module.exports = { tokenFrom, harvest, findPercent, normalize };
  }
})();
