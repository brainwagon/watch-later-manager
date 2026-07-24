// Watch Later Manager — page-world extractor (ticket #10).
// Runs in the MAIN world (see manifest) so it can read YouTube's page globals
// that the isolated content script can't touch: ytcfg (API key + InnerTube
// context). It hands them to engine.js via window.postMessage — both proactively
// (once available) and on demand when the engine posts a WLM_REQUEST.

(function () {
  const TAG = "WLM_PAGE_DATA";
  const REQ = "WLM_REQUEST";
  const ORIGIN = "https://www.youtube.com";

  function readCfg() {
    try {
      const cfg = window.ytcfg && window.ytcfg.data_;
      if (!cfg || !cfg.INNERTUBE_API_KEY || !cfg.INNERTUBE_CONTEXT) return null;
      return {
        apiKey: cfg.INNERTUBE_API_KEY,
        context: cfg.INNERTUBE_CONTEXT,
        clientName: cfg.INNERTUBE_CONTEXT_CLIENT_NAME,
        clientVersion: cfg.INNERTUBE_CLIENT_VERSION,
      };
    } catch (e) {
      return null;
    }
  }

  function post() {
    const cfg = readCfg();
    if (!cfg) return false;
    window.postMessage({ source: TAG, cfg }, ORIGIN);
    return true;
  }

  // Respond to on-demand requests from the engine.
  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.source === REQ) post();
  });

  // Proactively post as soon as ytcfg is populated.
  let tries = 0;
  const timer = setInterval(() => {
    if (post() || ++tries > 60) clearInterval(timer);
  }, 150);
  document.addEventListener("DOMContentLoaded", post, { once: true });
})();
