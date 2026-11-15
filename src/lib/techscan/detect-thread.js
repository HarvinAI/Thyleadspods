/* eslint-disable @typescript-eslint/no-require-imports */
// Runs detect() off the main thread (see detect-pool.ts). Pattern matching over a large <head> can take 1-2 s of
// CPU, which would otherwise block the whole Node process (web requests, builds, dialer) for that long.
const { parentPort } = require("worker_threads");
const { detect } = require("./detect.js");

parentPort.on("message", ({ id, input }) => {
  try {
    const out = detect(input);
    parentPort.postMessage({ id, out: (Array.isArray(out) ? out : []).map((t) => ({ name: t.name, category: t.category })) });
  } catch (e) {
    parentPort.postMessage({ id, error: String((e && e.message) || e) });
  }
});
