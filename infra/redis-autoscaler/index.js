const META = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

const P = process.env.PROJECT;
const LOC = process.env.LOCATION || "asia-south1";
const CLUSTER = process.env.CLUSTER || "thyleads-cache";
const MIN = Number(process.env.MIN_SHARDS || 1);
const MAX = Number(process.env.MAX_SHARDS || 4);
const UP = Number(process.env.SCALE_UP || 0.7);
const DOWN = Number(process.env.SCALE_DOWN || 0.3);
const COOLDOWN = Number(process.env.COOLDOWN_SEC || 600);
const LABEL = "autoscaler_last_scale";

const clusterUrl = `https://redis.googleapis.com/v1/projects/${P}/locations/${LOC}/clusters/${CLUSTER}`;

async function token() {
  const r = await fetch(META, { headers: { "Metadata-Flavor": "Google" } });
  const j = await r.json();
  return j.access_token;
}

async function getCluster(tok) {
  const r = await fetch(clusterUrl, { headers: { Authorization: `Bearer ${tok}` } });
  if (!r.ok) throw new Error(`get cluster ${r.status}: ${await r.text()}`);
  return r.json();
}

async function util(tok, metric) {
  const end = new Date();
  const start = new Date(end.getTime() - 10 * 60 * 1000);
  const params = new URLSearchParams();
  params.set("filter", `metric.type="${metric}" AND resource.labels.cluster_id="${CLUSTER}"`);
  params.set("interval.startTime", start.toISOString());
  params.set("interval.endTime", end.toISOString());
  params.set("aggregation.alignmentPeriod", "60s");
  params.set("aggregation.perSeriesAligner", "ALIGN_MEAN");
  params.set("aggregation.crossSeriesReducer", "REDUCE_MAX");
  const r = await fetch(`https://monitoring.googleapis.com/v3/projects/${P}/timeSeries?${params}`, {
    headers: { Authorization: `Bearer ${tok}` },
  });
  if (!r.ok) return 0;
  const j = await r.json();
  let best = 0;
  for (const s of j.timeSeries || []) {
    for (const pt of s.points || []) {
      const v = pt.value.doubleValue ?? Number(pt.value.int64Value ?? 0);
      if (v > best) best = v;
    }
  }
  return best;
}

async function patchField(tok, mask, body) {
  const r = await fetch(`${clusterUrl}?updateMask=${mask}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`patch ${mask} ${r.status}: ${JSON.stringify(j)}`);
  return j;
}

async function waitOp(tok, name) {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`https://redis.googleapis.com/v1/${name}`, { headers: { Authorization: `Bearer ${tok}` } });
    const j = await r.json().catch(() => ({}));
    if (j.done) {
      if (j.error) throw new Error(`op failed: ${JSON.stringify(j.error)}`);
      return j;
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
}

async function patchShards(tok, target, labels) {
  const op = await patchField(tok, "labels", { labels: { ...(labels || {}), [LABEL]: String(Math.floor(Date.now() / 1000)) } });
  if (op && op.name) await waitOp(tok, op.name);
  return patchField(tok, "shardCount", { shardCount: target });
}

function reply(res, result) {
  console.log("autoscale " + JSON.stringify(result));
  return res.status(200).json(result);
}

exports.autoscale = async (req, res) => {
  try {
    const tok = await token();
    const c = await getCluster(tok);
    const shards = c.shardCount;
    const labels = c.labels || {};

    if (c.state !== "ACTIVE") {
      return reply(res, { action: "skip", reason: `state=${c.state}`, shards });
    }

    const last = Number(labels[LABEL] || 0);
    const ageSec = Date.now() / 1000 - last;
    if (last && ageSec < COOLDOWN) {
      return reply(res, { action: "skip", reason: "cooldown", ageSec: Math.round(ageSec), shards });
    }

    const mem = await util(tok, "redis.googleapis.com/cluster/memory/maximum_utilization");
    const cpu = await util(tok, "redis.googleapis.com/cluster/cpu/maximum_utilization");
    const u = Math.max(mem, cpu);

    let target = shards;
    if (u > UP && shards < MAX) target = shards + 1;
    else if (u < DOWN && shards > MIN) target = shards - 1;

    const detail = { util: +u.toFixed(3), mem: +mem.toFixed(3), cpu: +cpu.toFixed(3), shards, min: MIN, max: MAX };
    if (target === shards) {
      return reply(res, { action: "hold", ...detail });
    }

    await patchShards(tok, target, labels);
    return reply(res, { action: target > shards ? "scale_up" : "scale_down", from: shards, to: target, ...detail });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
};
