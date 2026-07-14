import { connectDB } from "./mongodb";
import Project from "./models/project";
import ProjectAccount from "./models/project-account";
import AccountNews from "./models/account-news";
import type { NewsItem } from "./news-search";
import {
  extractSignalsFromNews,
  extractSignalsViaClaude,
  computeSignalScore,
  mergeWeights,
  type AccountSignalSet,
  type SignalWeights,
} from "./account-signals";

export async function getProjectWeights(projectId: string): Promise<SignalWeights> {
  await connectDB();
  const p = await Project.findOne({ id: projectId }).select("signalWeights").lean<{ signalWeights?: Partial<SignalWeights> }>();
  return mergeWeights(p?.signalWeights);
}

export async function setProjectWeights(projectId: string, weights: Partial<SignalWeights>): Promise<SignalWeights> {
  await connectDB();
  const merged = mergeWeights(weights);
  await Project.updateOne({ id: projectId }, { $set: { signalWeights: merged } });
  return merged;
}

// CHEAP — re-apply the client's weights to already-extracted signals stored on
// each account. DB-only, no external API, so changing weights re-ranks instantly.
export async function rescoreProjectSignals(
  projectId: string,
  weights?: SignalWeights,
): Promise<{ updated: number; withSignals: number }> {
  await connectDB();
  const w = weights || (await getProjectWeights(projectId));
  const accts = await ProjectAccount.find({ projectId, signals: { $ne: null } })
    .select("domain signals")
    .lean<Array<{ domain: string; signals: AccountSignalSet | null }>>();

  const ops = [];
  let withSignals = 0;
  for (const a of accts) {
    const signalScore = computeSignalScore(a.signals, w);
    if (signalScore > 0) withSignals++;
    ops.push({ updateOne: { filter: { projectId, domain: a.domain }, update: { $set: { signalScore, score: signalScore } } } });
  }
  if (ops.length) {
    for (let i = 0; i < ops.length; i += 1000) {
      await ProjectAccount.bulkWrite(ops.slice(i, i + 1000), { ordered: false });
    }
  }
  // Accounts with no extracted signals score 0 — the account score now depends
  // ONLY on Account Intelligence signals, never on lead count.
  await ProjectAccount.updateMany(
    { projectId, $or: [{ signals: null }, { signals: { $exists: false } }] },
    { $set: { signalScore: 0, score: 0 } },
  ).catch(() => undefined);
  return { updated: ops.length, withSignals };
}

// Persist explicit per-account scores from the Account Intelligence re-rank so
// Data Building + Verified show the exact same number the user sees there.
export async function applyAccountScores(projectId: string, scores: Array<{ domain: string; score: number }>): Promise<number> {
  await connectDB();
  const ops = scores
    .filter((s) => s.domain)
    .map((s) => {
      const v = Math.round(Math.max(0, Math.min(100, Number(s.score) || 0)));
      return { updateOne: { filter: { projectId, domain: s.domain }, update: { $set: { score: v, signalScore: v } } } };
    });
  let updated = 0;
  for (let i = 0; i < ops.length; i += 1000) {
    const res = await ProjectAccount.bulkWrite(ops.slice(i, i + 1000), { ordered: false });
    updated += res.modifiedCount || 0;
  }
  return updated;
}

// EXPENSIVE — extract structured signals from stored news via Claude (falls back
// to keyword rules), then score. Run after a news refresh. Optionally scope to
// the just-refreshed domains so it doesn't re-run Claude on the whole project.
export async function extractProjectSignals(
  projectId: string,
  opts?: { domains?: string[]; concurrency?: number },
): Promise<{ extracted: number; withSignals: number }> {
  await connectDB();
  const w = await getProjectWeights(projectId);
  const q: Record<string, unknown> = { projectId };
  if (opts?.domains?.length) q.domain = { $in: opts.domains };
  const news = await AccountNews.find(q)
    .select("domain company items")
    .lean<Array<{ domain: string; company?: string; items: NewsItem[] }>>();

  let cursor = 0, extracted = 0, withSignals = 0;
  const conc = Math.max(1, Math.min(6, opts?.concurrency || 4));
  async function worker() {
    while (cursor < news.length) {
      const n = news[cursor++];
      let signals = await extractSignalsViaClaude(n.company || n.domain, n.domain, n.items || []);
      if (!signals) signals = extractSignalsFromNews(n.items || []);
      const signalScore = computeSignalScore(signals, w);
      if (signalScore > 0) withSignals++;
      extracted++;
      await ProjectAccount.updateOne(
        { projectId, domain: n.domain },
        { $set: { signals, signalScore, score: signalScore, signalsRefreshedAt: new Date() } },
      ).catch(() => undefined);
    }
  }
  await Promise.all(Array.from({ length: conc }, () => worker()));
  return { extracted, withSignals };
}
