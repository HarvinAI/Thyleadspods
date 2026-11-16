/* eslint-disable @typescript-eslint/no-require-imports */
// Runs detect() off the main thread (see detect-pool.ts). Pattern matching over a large <head> can take 1-2 s of
// CPU, which would otherwise block the whole Node process (web requests, builds, dialer) for that long.
const { parentPort } = require("worker_threads");
const { detect } = require("./detect.js");
const { extractSite } = require("./site-text.js");

// { id, input, html? }: detect technologies from input; when the full page html is sent, also extract the
// site text used for keywords (site-text.js) in the same pass.
parentPort.on("message", ({ id, input, html }) => {
  try {
    const out = detect(input);
    const techs = (Array.isArray(out) ? out : []).map((t) => ({ name: t.name, category: t.category }));
    parentPort.postMessage({ id, out: { techs, site: typeof html === "string" ? extractSite(html) : null } });
  } catch (e) {
    parentPort.postMessage({ id, error: String((e && e.message) || e) });
  }
});
