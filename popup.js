// Watch Later Manager — popup controller.
// Wires the Variant B layout to the content-script engine over chrome.tabs.sendMessage:
// reads the list for the stat tiles, and drives remove-watched / remove-all / export CSV
// / import CSV, including batching, confirm sheets, progress, reconcile, and page reload.

const WL_RE = /^https:\/\/www\.youtube\.com\/playlist\?.*\blist=WL\b/;
const DEFAULT_THRESHOLD = 90;

const $ = (id) => document.getElementById(id);
const els = {};
let threshold = DEFAULT_THRESHOLD;
let list = [];            // normalized records: {videoId, setVideoId, title, percentWatched}
let activeTabId = null;

if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", init);

async function init() {
  [
    "precondition","controls","stat-total","stat-watched","stat-th","th-label",
    "threshold","watched-label","act-watched","act-export","act-import","act-all",
    "prog","status","status-txt","foot-count","file-input",
  ].forEach((id) => (els[id] = $(id)));

  threshold = await loadThreshold();
  els.threshold.value = threshold;

  const tab = await activeTab();
  activeTabId = tab && tab.id;
  const onWL = !!(tab && tab.url && WL_RE.test(tab.url));

  els.precondition.hidden = onWL;
  els.controls.hidden = !onWL;
  if (!onWL) return;

  wire();
  reflectThreshold();
  await refresh();
}

// ---- messaging ------------------------------------------------------------
function activeTab() {
  return new Promise((res) =>
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => res(tabs[0]))
  );
}
function send(type, payload) {
  return new Promise((res, rej) => {
    chrome.tabs.sendMessage(activeTabId, { type, ...payload }, (reply) => {
      const err = chrome.runtime.lastError;
      if (err) return rej(new Error(err.message));
      res(reply);
    });
  });
}

// ---- data -----------------------------------------------------------------
async function refresh() {
  setStatus("Reading your Watch Later list…", "busy");
  try {
    const reply = await send("listAll");
    if (reply && reply.error) return setStatus(reply.error, "err");
    list = (reply && reply.videos) || [];
    render();
    setStatus(`Loaded ${list.length} videos.`, "done");
  } catch (e) {
    setStatus("Couldn't reach the page. Reload the Watch Later tab.", "err");
  }
}
const watchedCount = () => list.filter((v) => v.percentWatched >= threshold).length;

function render() {
  els["stat-total"].textContent = list.length;
  els["stat-watched"].textContent = watchedCount();
  els["stat-th"].textContent = threshold;
  const w = watchedCount();
  els["watched-label"].textContent = `Remove ${w} watched`;
  els["act-watched"].disabled = w === 0;
  els["foot-count"].textContent = `${list.length} in list`;
}

// ---- interactions ---------------------------------------------------------
function wire() {
  els.threshold.addEventListener("input", () => {
    threshold = parseInt(els.threshold.value, 10);
    reflectThreshold();
    render();
  });
  els.threshold.addEventListener("change", () => saveThreshold(threshold));

  els["act-watched"].addEventListener("click", removeWatched);
  els["act-all"].addEventListener("click", removeAll);
  els["act-export"].addEventListener("click", exportCsv);
  els["act-import"].addEventListener("click", () => els["file-input"].click());
  els["file-input"].addEventListener("change", onImportFile);
}

function reflectThreshold() {
  els["th-label"].textContent = threshold;
  els["stat-th"].textContent = threshold;
}

function setStatus(txt, cls) {
  els.status.className = "status " + (cls || "");
  els["status-txt"].textContent = txt;
}

// ---- remove features (#11) ------------------------------------------------
function removeWatched() {
  const targets = list.filter((v) => v.percentWatched >= threshold);
  if (!targets.length) return setStatus(`No videos are watched ≥ ${threshold}%.`, "done");
  runRemove(targets); // primary action, no modal — the count is on the button
}

async function removeAll() {
  if (!list.length) return setStatus("The list is already empty.", "done");
  const go = await confirmSheet(
    `Remove all ${list.length} videos?`,
    "This clears your entire Watch Later list and can't be undone.",
    "Remove all"
  );
  if (go) runRemove(list.slice());
}

// Remove the given rows by setVideoId. Rows lacking a token (new lockup shape,
// per #10) can't be removed via the API — skip and report them.
async function runRemove(targets) {
  const removable = targets.filter((v) => v.setVideoId);
  const noToken = targets.length - removable.length;
  if (!removable.length) {
    return setStatus(
      noToken ? `Can't remove ${noToken} videos — no remove token; reload the page and retry.` : "Nothing to remove.",
      noToken ? "err" : "done"
    );
  }
  setBusy(true);
  els.prog.hidden = false;
  const bar = els.prog.querySelector("i");
  try {
    const svids = removable.map((v) => v.setVideoId);
    for (let i = 0; i < svids.length; i += BATCH_SIZE) {
      const batch = svids.slice(i, i + BATCH_SIZE);
      const reply = await send("removeVideos", { setVideoIds: batch });
      if (reply && reply.error) throw new Error(reply.error);
      const done = Math.min(i + batch.length, svids.length);
      bar.style.width = Math.round((done / svids.length) * 100) + "%";
      setStatus(`Removing ${done}/${svids.length}…`, "busy");
    }
    // Reconcile against the fresh list.
    await refresh();
    const now = new Set(list.map((v) => v.videoId));
    const removed = removable.filter((v) => !now.has(v.videoId)).length;
    const failed = removable.length - removed;
    let msg = `Removed ${removed}`;
    if (noToken) msg += `, skipped ${noToken} (no remove token)`;
    if (failed) msg += `, ${failed} failed`;
    setStatus(msg + ". Refreshing the page…", noToken || failed ? "err" : "done");
    reloadActiveTab();
  } catch (err) {
    await refresh();
    setStatus("Remove failed: " + err.message, "err");
  } finally {
    setBusy(false);
    els.prog.hidden = true;
  }
}

// ---- export CSV (#12) -----------------------------------------------------
// Schema (#04): videoId,url,title,percentWatched — header row, whole list,
// RFC 4180 quoting, CRLF line endings.
const CSV_HEADER = ["videoId", "url", "title", "percentWatched"];

function csvField(v) {
  const s = String(v == null ? "" : v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function buildCsv(videos) {
  const lines = [CSV_HEADER.join(",")];
  for (const v of videos) {
    lines.push([
      csvField(v.videoId),
      csvField(`https://www.youtube.com/watch?v=${v.videoId}`),
      csvField(v.title),
      csvField(v.percentWatched),
    ].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
function exportFilename(d = new Date()) {
  return `watch-later-${d.toISOString().slice(0, 10)}.csv`;
}
function exportCsv() {
  if (!list.length) return setStatus("Nothing to export — the list is empty.", "err");
  const blob = new Blob([buildCsv(list)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = exportFilename();
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
  setStatus(`Exported ${list.length} videos to ${a.download}.`, "done");
}

// Batch size for bulk add/remove edit_playlist POSTs (#07 recommended 20–50).
const BATCH_SIZE = 50;

// ---- import CSV (#13) -----------------------------------------------------
const VID = /^[A-Za-z0-9_-]{11}$/;

// RFC 4180 parser: handles quoted fields, doubled quotes, embedded commas/newlines.
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\r") { /* ignore */ }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === "")); // drop blank lines
}

function parseVideoId(url) {
  const s = String(url || "");
  let m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/) || s.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}

// Decide what to add. existing = Set of videoIds already in WL.
function planImport(rows, existing) {
  let start = 0;
  if (rows.length && String(rows[0][0]).trim().toLowerCase() === "videoid") start = 1;
  const toAdd = [], seen = new Set();
  let read = 0, duplicate = 0, invalid = 0;
  for (let i = start; i < rows.length; i++) {
    read++;
    const cols = rows[i];
    let id = (cols[0] || "").trim();
    if (!VID.test(id)) id = parseVideoId(cols[1]); // fall back to the url column
    if (!VID.test(id)) { invalid++; continue; }
    if (existing.has(id) || seen.has(id)) { duplicate++; continue; }
    seen.add(id);
    toAdd.push(id);
  }
  return { toAdd, read, duplicate, invalid };
}

async function onImportFile(e) {
  const file = e.target.files && e.target.files[0];
  els["file-input"].value = ""; // allow re-selecting the same file later
  if (!file) return;
  let text;
  try { text = await file.text(); }
  catch (_) { return setStatus("Couldn't read that file.", "err"); }

  const existing = new Set(list.map((v) => v.videoId));
  const plan = planImport(parseCsv(text), existing);
  const { toAdd, read, duplicate, invalid } = plan;

  if (!toAdd.length) {
    return setStatus(`Nothing to add — ${read} rows (${duplicate} already in list, ${invalid} invalid).`, "done");
  }
  const detail = `${read} rows · ${duplicate} already in list · ${invalid} invalid`;
  const go = await confirmSheet(`Add ${toAdd.length} videos?`, detail, "Add");
  if (!go) return setStatus("Import cancelled.", "done");
  await runImport(toAdd);
}

async function runImport(toAdd) {
  setBusy(true);
  els.prog.hidden = false;
  const bar = els.prog.querySelector("i");
  // YouTube inserts every add at the TOP of Watch Later, so to land the CSV's
  // first row on top we add in reverse: the last row goes in first, the first
  // row goes in last (ending up highest). Batches preserve this reversed order.
  const ordered = toAdd.slice().reverse();
  try {
    for (let i = 0; i < ordered.length; i += BATCH_SIZE) {
      const batch = ordered.slice(i, i + BATCH_SIZE);
      const reply = await send("addVideos", { videoIds: batch });
      if (reply && reply.error) throw new Error(reply.error);
      const done = Math.min(i + batch.length, ordered.length);
      bar.style.width = Math.round((done / ordered.length) * 100) + "%";
      setStatus(`Adding ${done}/${ordered.length}…`, "busy");
    }
    // Reconcile: re-read the list and see how many intended ids actually landed.
    await refresh();
    const now = new Set(list.map((v) => v.videoId));
    const landed = toAdd.filter((id) => now.has(id)).length;
    const missed = toAdd.length - landed;
    setStatus(
      `Added ${landed}` + (missed ? `, skipped ${missed} (unavailable).` : ".") +
        (landed ? " Refreshing the page…" : ""),
      missed ? "err" : "done"
    );
    // The visible playlist DOM is stale after an API write — reload it so the user
    // sees the real result (YouTube inserts new Watch Later items at the top).
    if (landed) reloadActiveTab();
  } catch (err) {
    await refresh();
    setStatus("Import failed: " + err.message, "err");
  } finally {
    setBusy(false);
    els.prog.hidden = true;
  }
}

function setBusy(on) {
  ["act-watched", "act-export", "act-import", "act-all"].forEach((id) => (els[id].disabled = on));
}

// Reload the Watch Later tab so its (now-stale) DOM reflects our API writes.
// A brief delay lets the user read the result first; the popup stays open.
function reloadActiveTab() {
  if (activeTabId == null) return;
  setTimeout(() => chrome.tabs.reload(activeTabId), 1200);
}

// In-popup confirm; resolves true/false. Reused by #11's Remove-all.
function confirmSheet(title, detail, okLabel) {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.innerHTML =
      `<div class="sheet"><h3></h3><p></p>` +
      `<div class="row"><button class="btn btn-ghost btn-sm" data-no>Cancel</button>` +
      `<button class="btn btn-danger-solid btn-sm" data-yes></button></div></div>`;
    ov.querySelector("h3").textContent = title;
    ov.querySelector("p").textContent = detail;
    ov.querySelector("[data-yes]").textContent = okLabel || "OK";
    const close = (v) => { ov.remove(); resolve(v); };
    ov.querySelector("[data-no]").onclick = () => close(false);
    ov.querySelector("[data-yes]").onclick = () => close(true);
    document.querySelector(".popup").appendChild(ov);
  });
}

// Exposed for the standalone Node test (harmless in the extension).
if (typeof module !== "undefined") {
  module.exports = { buildCsv, csvField, exportFilename, CSV_HEADER, parseCsv, planImport, parseVideoId };
}

// ---- threshold persistence (#03) -----------------------------------------
function loadThreshold() {
  return new Promise((res) =>
    chrome.storage.local.get({ threshold: DEFAULT_THRESHOLD }, (v) => {
      const t = Number(v.threshold);
      res(Number.isFinite(t) ? Math.min(100, Math.max(50, t)) : DEFAULT_THRESHOLD);
    })
  );
}
function saveThreshold(t) {
  chrome.storage.local.set({ threshold: t });
}
