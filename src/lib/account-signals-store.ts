import { connectDB } from "./mongodb";
import Project from "./models/project";
import ProjectAccount from "./models/project-account";
import AccountNews from "./models/account-news";
import type { NewsItem } from "./news-search";
import {
  extractSignalsFromNews,
  computeSignalScore,
  mergeWeights,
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

// Recompute signals + signalScore for every account in a project from the
// already-fetched AccountNews. Cheap (DB-only, no SerpAPI/Tavily) — run it
// after a news refresh AND whenever the client's weights change.
export async function rescoreProjectSignals(
  projectId: string,
  weights?: SignalWeights,
): Promise<{ updated: number; withSignals: number }> {
  await connectDB();
  const w = weights || (await getProjectWeights(projectId));
  const news = await AccountNews.find({ projectId })
    .select("domain items")
    .lean<Array<{ domain: string; items: NewsItem[] }>>();

  const ops = [];
  let withSignals = 0;
  for (const n of news) {
    const signals = extractSignalsFromNews(n.items || []);
    const signalScore = computeSignalScore(signals, w);
    if (signalScore > 0) withSignals++;
    ops.push({
      updateOne: {
        filter: { projectId, domain: n.domain },
        update: { $set: { signals, signalScore, signalsRefreshedAt: new Date() } },
      },
    });
  }
  if (ops.length) {
    for (let i = 0; i < ops.length; i += 1000) {
      await ProjectAccount.bulkWrite(ops.slice(i, i + 1000), { ordered: false });
    }
  }
  return { updated: ops.length, withSignals };
}
