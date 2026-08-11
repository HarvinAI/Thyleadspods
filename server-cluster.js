const cluster = require("cluster");
const os = require("os");
const fs = require("fs");

// Stage/Cloud Run: load runtime env from a mounted Secret Manager file if present
// (prod VMs use docker --env-file instead). Never overrides vars already set by the
// platform (e.g. APP_ROLE / APP_URL passed via Cloud Run --set-env-vars).
(() => {
  const envFile = process.env.ENV_FILE_PATH || "/etc/secrets/app-env";
  try {
    if (!fs.existsSync(envFile)) return;
    for (const raw of fs.readFileSync(envFile, "utf8").split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (val.length >= 2 && (val[0] === '"' || val[0] === "'") && val[val.length - 1] === val[0]) val = val.slice(1, -1);
      if (key && process.env[key] === undefined) process.env[key] = val;
    }
    console.log(`[env] loaded runtime env from ${envFile}`);
  } catch (e) {
    console.error(`[env] failed to load ${envFile}:`, e.message);
  }
})();

const isWeb = process.env.APP_ROLE === "web";
const requested = Number(process.env.WEB_CONCURRENCY || 0);
const cores = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
const workers = isWeb ? (requested > 0 ? requested : cores) : 1;

if (isWeb && workers > 1 && cluster.isPrimary) {
  console.log(`[cluster] primary ${process.pid} spawning ${workers} web workers`);
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on("exit", (worker, code, signal) => {
    console.log(`[cluster] worker ${worker.process.pid} exited (${signal || code}); respawning`);
    cluster.fork();
  });
} else {
  require("./server.js");
}
