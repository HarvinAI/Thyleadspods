import { NextRequest, NextResponse } from "next/server";
import { excludedFormatKeys, dropExcludedColumns, requiredFormatColumns, restrictToFormat, columnsOutsideFormat } from "@/lib/lead-format-columns";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import InboxThread from "@/lib/models/inbox-thread";
import Watchlist from "@/lib/models/watchlist";
import { bestStatus, normalizeCategory } from "@/lib/lead-status";
import { accountKeyFor } from "@/lib/accounts-domain";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { ensureProjectAccounts, rebuildProjectAccounts } from "@/lib/accounts-collection";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { isDemoProject, demoAccountsList, demoAccountItems, demoWatchlistDomains } from "@/lib/demo-data";
import { resyncAllSheets, recordSyncError } from "@/lib/accounts-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";
import { runOnce, isRunning } from "@/lib/background-sync";
import { clientOwnsProject } from "@/lib/portal-access";

const ACCT_SYNC_TTL_MS = 60_000;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type SortKey =
  | "final_score_desc" | "final_score_asc"
  | "signal_score_desc" | "signal_score_asc"
  | "domain_asc" | "domain_desc"
  | "company_asc"
  | "added_desc" | "added_asc"
  | "leads_desc";

function sortSpec(sort: SortKey): Record<string, 1 | -1> {
  switch (sort) {
    case "final_score_asc": return { score: 1, domain: 1 };
    case "signal_score_desc": return { signalScore: -1, score: -1, domain: 1 };
    case "signal_score_asc": return { signalScore: 1, domain: 1 };
    case "domain_asc": return { domain: 1 };
    case "domain_desc": return { domain: -1 };
    case "company_asc": return { company: 1, domain: 1 };
    case "added_desc": return { addedOn: -1, domain: 1 };
    case "added_asc": return { addedOn: 1, domain: 1 };
    case "leads_desc": return { leadCount: -1, domain: 1 };
    case "final_score_desc":
    default: return { score: -1, domain: 1 };
  }
}

function bandFilter(band: string): Record<string, unknown> | null {
  switch (band) {
    case "high": return { score: { $gte: 80 } };
    case "mid": return { score: { $gte: 60, $lt: 80 } };
    case "needs": return { score: { $gte: 40, $lt: 60 } };
    case "low": return { score: { $lt: 40 } };
    default: return null;
  }
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    if (!(await clientOwnsProject(actor, projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  if (isDemoProject(projectId)) {
    const demo = demoAccountsList() as { columns?: unknown[]; googleSheet?: unknown; source?: string; updatedAt?: string | null; totals?: Record<string, number>; manualDnc?: string[] };
    const sp = req.nextUrl.searchParams;
    const verifiedOnly = sp.get("verified") === "true";
    const signal = (sp.get("signal") || "").trim();
    const watchlist = (sp.get("watchlist") || "").trim();
    const q = (sp.get("q") || "").trim().toLowerCase();
    const sort = (sp.get("sort") || "final_score_desc");
    let items = demoAccountItems();
    if (verifiedOnly) items = items.filter((i) => i.verified);
    if (signal && signal !== "any") items = items.filter((i) => (i.signals as Record<string, { detected?: boolean }>)?.[signal]?.detected);
    else if (signal === "any") items = items.filter((i) => (i.signalScore || 0) > 0);
    if (watchlist) { const doms = new Set(demoWatchlistDomains(watchlist)); items = items.filter((i) => doms.has(i.domain)); }
    if (q) items = items.filter((i) => `${i.company} ${i.domain} ${Object.values(i.extras || {}).join(" ")}`.toLowerCase().includes(q));
    if (sort.startsWith("signal_score")) items.sort((a, b) => (b.signalScore || 0) - (a.signalScore || 0));
    else items.sort((a, b) => (b.score || 0) - (a.score || 0));
    const verifiedCount = demoAccountItems().filter((i) => i.verified).length;
    return NextResponse.json({
      items,
      total: items.length,
      nextCursor: null,
      stats: { total: items.length, high: items.filter((i) => (i.score || 0) >= 80).length, good: items.filter((i) => (i.score || 0) >= 60 && (i.score || 0) < 80).length, needs: items.filter((i) => (i.score || 0) >= 40 && (i.score || 0) < 60).length, low: items.filter((i) => (i.score || 0) < 40).length, verified: verifiedCount, netNew: Math.max(0, demoAccountItems().length - verifiedCount), withDnc: 0, junk: 0 },
      columns: demo.columns || [],
      googleSheet: demo.googleSheet || null,
      source: demo.source || "upload",
      updatedAt: demo.updatedAt || null,
      totals: demo.totals || null,
      manualDnc: demo.manualDnc || [],
    });
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id smartleadCampaignIds").lean<{ id: string; smartleadCampaignIds?: Array<string | number> }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const limit = Math.min(5000, Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 50)));
  const offset = Math.max(0, Number(req.nextUrl.searchParams.get("cursor") || 0));

  if (offset === 0) {
    const sheetMeta = await AccountsSheet.findOne({ projectId })
      .select("googleSheet rows")
      .lean<{ googleSheet?: { spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string }; rows?: unknown[] }>();
    const gs = sheetMeta?.googleSheet;
    if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
      // Sync + map in the BACKGROUND so the accounts table loads instantly instead
      // of blocking on a full sheet re-read. A "processing" flag lets the UI show a
      // "Syncing…" indicator and auto-refresh when it finishes.
      runOnce(`acct-sync:${projectId}`, ACCT_SYNC_TTL_MS, async () => {
        try {
          await resyncAllSheets(projectId, actor);
          await buildAccountLeadLinks(projectId);
          await rebuildProjectAccounts(projectId);
        } catch (e) {
          await recordSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => undefined);
        }
      });
    } else {
      runOnce(`acct-links:${projectId}`, ACCT_SYNC_TTL_MS, async () => {
        try {
          await buildAccountLeadLinks(projectId);
          await rebuildProjectAccounts(projectId);
        } catch (e) {
          await recordSyncError(projectId, e instanceof Error ? e.message : "Map failed").catch(() => undefined);
        }
      });
    }
  }

  await ensureProjectAccounts(projectId);
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const sort = (req.nextUrl.searchParams.get("sort") || "final_score_desc") as SortKey;
  const band = req.nextUrl.searchParams.get("band") || "all";
  const tag = (req.nextUrl.searchParams.get("tag") || "").trim();

  // withDnc=1 → also load do-not-contact accounts (the UI shows them only under
  // the DNC filter card and excludes them from every other view client-side).
  const withDnc = req.nextUrl.searchParams.get("withDnc") === "1";
  const filter: Record<string, unknown> = withDnc ? { projectId } : { projectId, dnc: { $ne: true } };
  const bf = bandFilter(band);
  if (bf) Object.assign(filter, bf);
  if (tag) filter.tags = tag;
  // Signal filter: "any" = has any buyer signal; a specific key = that signal present.
  const signal = (req.nextUrl.searchParams.get("signal") || "").trim();
  if (signal === "any") filter.signalScore = { $gt: 0 };
  else if (signal && ["funding", "hiring", "bulkHiring", "expansion", "firing"].includes(signal)) {
    filter[`signals.${signal}.detected`] = true;
  }
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ domain: rx }, { company: rx }];
  }
  if (req.nextUrl.searchParams.get("verified") === "true") filter.verified = true;
  // source=sheet → only accounts the user actually uploaded / synced from a sheet.
  // source=leads → only accounts that exist because a lead pointed at them (no
  // uploaded account row, so every account column is blank).
  const source = (req.nextUrl.searchParams.get("source") || "").trim();
  if (source === "sheet") filter.leadDerived = { $ne: true };
  else if (source === "leads") filter.leadDerived = true;

  // Scope to a watchlist (shared per-project shortlist of accounts) when requested.
  const watchlistId = (req.nextUrl.searchParams.get("watchlist") || "").trim();
  if (watchlistId) {
    const wl = await Watchlist.findOne({ _id: watchlistId, projectId }).select("acctKeys").lean<{ acctKeys?: string[] }>().catch(() => null);
    filter.acctKey = { $in: wl?.acctKeys || [] };
  }

  const includeMeta = offset === 0;

  const [items, total, statsAgg, meta, dncCount, codesDoc, junkCount] = await Promise.all([
    ProjectAccount.find(filter)
      .sort(sortSpec(sort))
      .skip(offset)
      .limit(limit)
      .select("domain company rootKey dnc junk extras tags leadCount leadList score signalScore signals signalsRefreshedAt addedOn importedAt createdAt verified campaignIds campaignNames inCampaignAt leadDerived")
      .lean(),
    ProjectAccount.countDocuments(filter),
    includeMeta
      ? ProjectAccount.aggregate<{ _id: null; total: number; high: number; good: number; needs: number; low: number; verified: number; netNew: number; leadDerived: number }>([
          { $match: { projectId, dnc: { $ne: true }, junk: { $ne: true } } },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              high: { $sum: { $cond: [{ $gte: ["$score", 80] }, 1, 0] } },
              good: { $sum: { $cond: [{ $and: [{ $gte: ["$score", 60] }, { $lt: ["$score", 80] }] }, 1, 0] } },
              needs: { $sum: { $cond: [{ $and: [{ $gte: ["$score", 40] }, { $lt: ["$score", 60] }] }, 1, 0] } },
              low: { $sum: { $cond: [{ $lt: ["$score", 40] }, 1, 0] } },
              verified: { $sum: { $cond: ["$verified", 1, 0] } },
              // Data Building's working bucket: imported, not yet pushed to the Verified
              // Database. The $match above already drops DNC and junk, so what is left
              // unverified is exactly "net new".
              netNew: { $sum: { $cond: ["$verified", 0, 1] } },
              leadDerived: { $sum: { $cond: ["$leadDerived", 1, 0] } },
            },
          },
        ])
      : Promise.resolve(null),
    includeMeta
      ? AccountsSheet.findOne({ projectId })
          .select("columns googleSheet source updatedAt totals manualDnc primaryDomains hiddenDefaultKeys rejectedRows")
          .lean<{ columns?: unknown[]; googleSheet?: { spreadsheetId?: string } & Record<string, unknown>; source?: string; updatedAt?: Date; totals?: Record<string, number>; manualDnc?: string[]; primaryDomains?: string[]; hiddenDefaultKeys?: string[]; rejectedRows?: Array<{ company?: string; domain: string; missing?: string[]; extras?: Record<string, string> }> }>()
      : Promise.resolve(null),
    includeMeta ? ProjectAccount.countDocuments({ projectId, dnc: true }) : Promise.resolve(0),
    AccountsSheet.findOne({ projectId }).select("accountIds").lean<{ accountIds?: Record<string, string> }>(),
    includeMeta ? ProjectAccount.countDocuments({ projectId, junk: true, dnc: { $ne: true } }) : Promise.resolve(0),
  ]);

  // Attach the stable, human-readable account code (AC-<CLIENT>-NNN) to each row.
  const accountIds = (codesDoc?.accountIds || {}) as Record<string, string>;

  // Roll up the best reply/meeting status per account domain from the project's
  // inbox threads (a domain is "Meeting"/"Interested"/… if any of its leads replied).
  const campaignIds = (project.smartleadCampaignIds || []).map((c) => Number(c)).filter((n) => Number.isFinite(n));
  const domainStatus = new Map<string, ReturnType<typeof bestStatus>>();
  const leadStatusesByDomain = new Map<string, string[]>();
  if (campaignIds.length > 0) {
    const threads = await InboxThread.find({ campaignId: { $in: campaignIds } }).select("leadEmail category").lean<{ leadEmail?: string; category?: string }[]>();
    const catsByDomain = new Map<string, string[]>();
    for (const t of threads) {
      const em = (t.leadEmail || "").toLowerCase();
      const at = em.indexOf("@");
      if (at < 0) continue;
      const dom = em.slice(at + 1).replace(/^www\./, "");
      const arr = catsByDomain.get(dom) || [];
      arr.push(t.category || "");
      catsByDomain.set(dom, arr);
    }
    for (const [dom, cats] of catsByDomain) {
      domainStatus.set(dom, bestStatus(cats));
      const keys = Array.from(new Set(cats.map((c) => normalizeCategory(c).key).filter(Boolean)));
      leadStatusesByDomain.set(dom, keys);
    }
  }

  const itemsWithCode = items.map((it) => {
    const o = it as { domain?: string; company?: string; leadList?: Array<{ title?: string }>; importedAt?: Date | null; createdAt?: Date | null };
    const domain = o.domain || "";
    const acctKey = accountKeyFor(domain, o.company || "");
    const bareDom = domain.replace(/^www\./, "");
    const leadTitles = Array.from(new Set((o.leadList || []).map((l) => String(l.title || "").trim()).filter(Boolean)));
    // First-import time for the "date added" filter (fall back to createdAt for
    // accounts that predate the importedAt field).
    const addedRaw = o.importedAt || o.createdAt || null;
    const addedAt = addedRaw ? new Date(addedRaw).toISOString() : "";
    return { ...(it as Record<string, unknown>), addedAt, accountCode: accountIds[acctKey] || accountIds[domain] || "", replyStatus: domainStatus.get(bareDom) || null, leadStatuses: leadStatusesByDomain.get(bareDom) || [], leadTitles };
  });

  const nextCursor = offset + items.length < total ? offset + items.length : null;

  const out: Record<string, unknown> = { items: itemsWithCode, total, nextCursor };
  if (includeMeta) {
    out.processing = isRunning(`acct-sync:${projectId}`) || isRunning(`acct-links:${projectId}`);
    const s = (statsAgg && statsAgg[0]) || { total: 0, high: 0, good: 0, needs: 0, low: 0, verified: 0, netNew: 0, leadDerived: 0 };
    out.stats = { total: s.total, high: s.high, good: s.good, needs: s.needs, low: s.low, verified: s.verified || 0, netNew: s.netNew || 0, dnc: dncCount || 0, junk: junkCount || 0, leadDerived: s.leadDerived || 0, uploaded: Math.max(0, s.total - (s.leadDerived || 0)) };
    // Same rule as the Leads tab: a column unticked in "Required Format" is a decision,
    // so it does not come back as an empty column here either.
    const excludedAcctCols = await excludedFormatKeys(projectId, "accounts").catch(() => new Set<string>());
    // The format is per-client (see client-column-presets), so the name has to be looked
    // up rather than assumed from the project id.
    const proj = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>().catch(() => null);
    const acctFormat = await requiredFormatColumns(projectId, proj?.clientName || "", "accounts").catch(() => []);
    const afterUntick = dropExcludedColumns((meta?.columns || []) as Array<{ key: string; label?: string }>, excludedAcctCols);
    // The Required Format is the contract: a header outside it is not shown, and is
    // reported so the person who uploaded it learns why.
    out.columns = restrictToFormat(afterUntick, acctFormat)
      .map((c) => { const col = c as { custom?: boolean; sourceHeader?: string }; return { ...col, custom: !!col.custom && !col.sourceHeader }; });
    out.columnsOutsideFormat = columnsOutsideFormat(afterUntick, acctFormat);
    out.googleSheet = meta?.googleSheet?.spreadsheetId ? meta.googleSheet : null;
    out.source = meta?.source || "upload";
    out.updatedAt = meta?.updatedAt ? new Date(meta.updatedAt).toISOString() : null;
    out.totals = meta?.totals || null;
    out.manualDnc = meta?.manualDnc || [];
    out.primaryDomains = meta?.primaryDomains || [];
    out.hiddenDefaultKeys = meta?.hiddenDefaultKeys || [];
    out.rejectedRows = meta?.rejectedRows || [];
  }

  return NextResponse.json(out);
}
