const cluster = require("cluster");
const os = require("os");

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
