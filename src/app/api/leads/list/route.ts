import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import ProjectAccount from "@/lib/models/project-account";
import AccountsSheet from "@/lib/models/accounts-sheet";
import InboxThread from "@/lib/models/inbox-thread";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { normalizeCategory } from "@/lib/lead-status";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { resyncAllLeadSheets, recordLeadsSyncError } from "@/lib/leads-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";
import { clientOwnsProject } from "@/lib/portal-access";
import { runOnce } from "@/lib/background-sync";
import { loadMasterLeadsCache, masterLeadsSyncKey, syncMasterLeads } from "@/lib/master-leads-sync";
import { requiredFormatLeadColumns, mergeFormatIntoColumns, excludedFormatKeys, dropExcludedColumns, restrictToFormat, columnsOutsideFormat } from "@/lib/lead-format-columns";

const LEADS_SYNC_TTL_MS = 60_000;
import { defaultLeadColumns, mergeWithDefaults, sortForDisplay, applyColumnOrder, canonicalizeLeadColumns, type LeadColumn } from "@/lib/leads-columns";
import { isDemoProject, demoLeadsList } from "@/lib/demo-data";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type StoredRow = { id: string; extras?: Record<string, string> };

type GoogleSheetMeta = {
  sheetUrl?: string;
  spreadsheetId?: string;
  tabTitle?: string;
  tabSheetId?: number | null;
  connectedAt?: Date | null;
  connectedBy?: string;
  lastSyncAt?: Date | null;
  lastSyncError?: string;
  detectedHeaders?: string[];
};

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) {
    return NextResponse.json(demoLeadsList());
  }
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    const owns = await clientOwnsProject(actor, projectId);
    if (!owns) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  await connectDB();

  const [project, initialSnapshot] = await Promise.all([
    Project.findOne({ id: projectId }).select("id clientName clientId smartleadCampaignIds").lean<{ id: string; clientName?: string; clientId?: string; smartleadCampaignIds?: Array<string | number> }>(),
    LeadsSheet.findOne({ projectId }).lean<{
      rows?: StoredRow[];
      totals?: { uploaded: number };
      originalFileName?: string;
      uploadedBy?: string;
      updatedAt?: Date | null;
      source?: string;
      googleSheet?: GoogleSheetMeta;
      columns?: LeadColumn[];
      hiddenDefaultKeys?: string[];
      columnOrder?: string[];
      rejectedRows?: Array<{ name?: string; missing?: string[]; extras?: Record<string, string> }>;
    }>(),
  ]);
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }

  const snapshot: typeof initialSnapshot = initialSnapshot;
  const syncedNow = false;
  const syncError = "";

  const gs = snapshot?.googleSheet;
  if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
    runOnce(`leads-sync:${projectId}`, LEADS_SYNC_TTL_MS, () => resyncAllLeadSheets(projectId, actor));
  }

  if (!snapshot) {
    return NextResponse.json({
      projectId,
      clientName: project.clientName || "",
      clientId: project.clientId || "",
      rows: [],
      totals: { uploaded: 0 },
      originalFileName: "",
      uploadedBy: "",
      updatedAt: null,
      source: "none",
      googleSheet: null,
      columns: sortForDisplay(defaultLeadColumns()),
      hiddenDefaultKeys: [],
      rejectedRows: [],
      syncedNow: false,
      syncError: "",
    });
  }

  // Canonicalize columns (fold custom duplicates of standard fields into system keys)
  // and remap the row data to match — so the standard columns show mapped immediately,
  // no re-sync/re-upload needed. This is the choke point for the "unmapped" banner.
  const canon = canonicalizeLeadColumns(
    (snapshot.columns && snapshot.columns.length > 0) ? mergeWithDefaults(snapshot.columns) : defaultLeadColumns(),
  );
  const colRemap = canon.remap;
  const canonColumns = canon.columns;
  const baseRows = (snapshot.rows || []).map((r) => {
    const extras = { ...(r.extras || {}) };
    for (const [oldK, newK] of Object.entries(colRemap)) {
      if (extras[oldK] !== undefined && (extras[newK] === undefined || extras[newK] === "")) extras[newK] = extras[oldK];
      if (oldK !== newK) delete extras[oldK];
    }
    return { id: r.id, extras };
  });

  // Detect each lead's email so we can join it to its inbox reply (status).
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const emailOf = (extras: Record<string, string>): string => {
    const keyed = Object.entries(extras).find(([k, v]) => /email/i.test(k) && EMAIL_RE.test(String(v || "").trim()));
    if (keyed) return String(keyed[1]).trim().toLowerCase();
    for (const v of Object.values(extras)) { const s = String(v || "").trim(); if (EMAIL_RE.test(s)) return s.toLowerCase(); }
    return "";
  };
  const rowEmail = new Map(baseRows.map((r) => [r.id, emailOf(r.extras)]));
  const emails = Array.from(new Set([...rowEmail.values()].filter(Boolean)));
  // Map each campaign's Smartlead id to its name so a lead that has an inbox reply
  // (No Reply / Interested / Meeting / Bounced / Out of Office / DNC …) is joined to
  // the campaign it replied from, even if it isn't in the master-leads snapshot.
  const ccs = await ClientCampaign.find({ projectId }).select("smartleadCampaignId name").lean<{ smartleadCampaignId?: number; name?: string }[]>();
  const campNameBySlId = new Map<number, string>();
  for (const c of ccs) if (c.smartleadCampaignId) campNameBySlId.set(Number(c.smartleadCampaignId), (c.name || `Campaign ${c.smartleadCampaignId}`).trim());

  // The Smartlead campaign ids that belong to THIS client (its ClientCampaigns + any
  // pinned ids). A lead's reply status is derived ONLY from these, so a status set on
  // another client's campaign (same lead in two clients) never leaks across clients.
  const thisCampaignIds = Array.from(new Set<number>([
    ...(project.smartleadCampaignIds || []).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0),
    ...campNameBySlId.keys(),
  ]));

  // Non-repliers that ran in a campaign (status "No reply") still need their
  // campaign shown. The synced campaign snapshots list every sampled lead — join
  // by email so any lead that was actually sent in a campaign gets tagged.
  const snapCampaignsByEmail = new Map<string, Set<string>>();
  const snaps = await CampaignSnapshot.find({ projectId }).select("smartleadCampaignId leadSample").lean<{ smartleadCampaignId?: number; leadSample?: Array<{ email?: string }> }[]>();
  for (const sn of snaps) {
    const nm = sn.smartleadCampaignId ? campNameBySlId.get(Number(sn.smartleadCampaignId)) : "";
    if (!nm) continue;
    for (const l of sn.leadSample || []) {
      const em = (l.email || "").trim().toLowerCase();
      if (!em) continue;
      const set = snapCampaignsByEmail.get(em) || new Set<string>();
      set.add(nm);
      snapCampaignsByEmail.set(em, set);
    }
  }

  const statusByEmail = new Map<string, { key: string; label: string; tone: string; repliedAt: string | null }>();
  const threadCampaignsByEmail = new Map<string, Set<string>>();
  if (emails.length > 0 && thisCampaignIds.length > 0) {
    // Strictly scope replies to THIS client's own campaigns — the root fix for a
    // lead's status (e.g. "Not interested") leaking in from another client that
    // targeted the same person. Newest reply wins (sorted ascending, last write wins).
    const threads = await InboxThread.find({ leadEmail: { $in: emails }, campaignId: { $in: thisCampaignIds } })
      .sort({ lastReplyAt: 1 })
      .select("leadEmail category lastReplyAt campaignId")
      .lean<{ leadEmail?: string; category?: string; lastReplyAt?: Date | null; campaignId?: number }[]>();

    for (const t of threads) {
      const em = (t.leadEmail || "").toLowerCase();
      if (!em) continue;
      const s = normalizeCategory(t.category || "");
      statusByEmail.set(em, { key: s.key, label: s.label, tone: s.tone, repliedAt: t.lastReplyAt ? new Date(t.lastReplyAt).toISOString() : null });
      const nm = t.campaignId ? campNameBySlId.get(Number(t.campaignId)) : "";
      if (nm) { const set = threadCampaignsByEmail.get(em) || new Set<string>(); set.add(nm); threadCampaignsByEmail.set(em, set); }
    }
  }

  const campaignsByEmail = new Map<string, string[]>();
  const campaignsByDomainName = new Map<string, string[]>();
  if (process.env.SMARTLEAD_API_KEY) {
    const ml = await loadMasterLeadsCache(projectId);
    runOnce(masterLeadsSyncKey(projectId), 10 * 60_000, () => syncMasterLeads(projectId));
    if (ml) {
      const nameById = new Map(ml.campaigns.map((c) => [c.id, c.name || `Campaign ${c.id}`]));
      for (const l of (ml.leads || [])) {
        const em = (l.email || "").trim().toLowerCase();
        const names = Array.from(new Set((l.campaignIds || []).map((cid) => nameById.get(cid) || `Campaign ${cid}`)));
        if (names.length === 0) continue;
        if (em) campaignsByEmail.set(em, names);
        const dom = em.includes("@") ? em.split("@")[1].replace(/^www\./, "") : "";
        const nm = `${l.firstName || ""} ${l.lastName || ""}`.trim().toLowerCase();
        if (dom && nm) campaignsByDomainName.set(`${dom}|${nm}`, names);
      }
    }
  }

  // Attach the stable Lead ID (LD-NNN) + parent Account ID (AC-<CLIENT>-NNN) to
  // each lead by joining the account↔lead links. Build them if missing.
  const links = await AccountLeadLink.find({ projectId }).select("leadRowId leadId accountId accountDomain name campaignIds campaignNames stage verified dnc addedAt").lean<{ leadRowId: string; leadId: string; accountId: string; accountDomain: string; name?: string; campaignIds?: string[]; campaignNames?: Record<string, string>; stage?: string; verified?: boolean; dnc?: boolean; addedAt?: Date | null }[]>();
  if (links.length === 0 && baseRows.length > 0) {
    runOnce(`acct-links:${projectId}`, LEADS_SYNC_TTL_MS, () => buildAccountLeadLinks(projectId).then(() => rebuildProjectAccounts(projectId)).then(() => undefined));
  } else if (baseRows.length > 0) {
    runOnce(`acct-rebuild:${projectId}`, LEADS_SYNC_TTL_MS, () => rebuildProjectAccounts(projectId).then(() => undefined));
  }
  const linkByRow = new Map(links.map((l) => [l.leadRowId, l]));
  const baseStatus = baseRows.map((r) => {
    const l = linkByRow.get(r.id);
    const email = rowEmail.get(r.id) || "";
    const status = statusByEmail.get(email) || null;
    const stage = l?.stage || "icp_in_progress";
    const linkCampaigns = (Object.values(l?.campaignNames || {}) as string[]).map((c) => String(c || "").trim()).filter(Boolean);
    const ex = r.extras || {};
    const leadName = (String(l?.name || "").trim() || String(ex["full_name"] || "").trim() || `${ex["first_name"] || ""} ${ex["last_name"] || ""}`.trim()).toLowerCase();
    const emDom = email.includes("@") ? email.split("@")[1].replace(/^www\./, "") : "";
    const acctDom = String(l?.accountDomain || "").replace(/^www\./, "").toLowerCase();
    const liveCampaigns = campaignsByEmail.get(email)
      || (emDom && leadName ? campaignsByDomainName.get(`${emDom}|${leadName}`) : undefined)
      || (acctDom && leadName ? campaignsByDomainName.get(`${acctDom}|${leadName}`) : undefined)
      || [];
    const threadCamps = Array.from(threadCampaignsByEmail.get(email) || []);
    const snapCamps = Array.from(snapCampaignsByEmail.get(email) || []);
    const campaigns = Array.from(new Set([...linkCampaigns, ...liveCampaigns, ...threadCamps, ...snapCamps]));
    const inCampaign = (l?.campaignIds?.length ?? 0) > 0 || campaigns.length > 0;
    return { ...r, leadCode: l?.leadId || "", accountCode: l?.accountId || "", accountDomain: l?.accountDomain || "", inCampaign, campaignName: inCampaign ? (campaigns[0] || "Campaign") : "", campaigns, replyStatus: status, stage, leadVerified: !!l?.verified, leadDnc: !!l?.dnc, addedAt: l?.addedAt ? new Date(l.addedAt).toISOString() : "" };
  });

  // Lead status is linked to the inbox: a lead becomes "Inbox DNC" when it personally
  // unsubscribed/asked not to contact, OR when its account is burned (>50% of that
  // account's leads replied Not Interested or unsubscribed). This is kept distinct from
  // the manual/sheet account DNC so the two are differentiable in the UI.
  const acctDocs = await ProjectAccount.find({ projectId }).select("acctKey domain dnc verified extras").lean<{ acctKey?: string; domain?: string; dnc?: boolean; verified?: boolean; extras?: Record<string, string> }[]>();
  const acctSheetCols = await AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: Array<{ key: string; label: string; type?: string; system?: boolean }> }>();
  // Every account column becomes a lead filter, so a lead can be narrowed by its
  // account's attributes (Category, Country, Employee Count, ...). System columns were
  // excluded here, which is why only the handful of custom ones were filterable even
  // though each row already carries the full account record in `accountExtras`.
  // Identity columns stay out: the lead has its own Company Name / Domain, and a second
  // filter with the same label would be ambiguous rather than useful.
  const IDENTITY_KEYS = new Set(["domain", "company", "company_name", "website"]);
  // Only offer a filter the data can actually answer. A client's sheet may define a
  // column (e.g. "Category or Segment") that none of its accounts populate — listing it
  // yields a filter whose only content is "No options available", which is worse than
  // not offering it. The custom equivalent that IS populated still shows.
  const populatedAcctKeys = new Set<string>();
  for (const a of acctDocs) {
    for (const [k, v] of Object.entries(a.extras || {})) {
      if (v !== undefined && String(v).trim() !== "") populatedAcctKeys.add(k);
    }
  }
  const accountColumns = (acctSheetCols?.columns || [])
    .filter((c) => c.key && !IDENTITY_KEYS.has(c.key) && populatedAcctKeys.has(c.key))
    .map((c) => ({ key: c.key, label: c.label, type: c.type === "number" ? "number" : "text" }));
  const dncByDomain = new Map<string, boolean>();
  const verifiedByDomain = new Map<string, boolean>();
  const extrasByDomain = new Map<string, Record<string, string>>();
  for (const a of acctDocs) {
    if (a.acctKey) { dncByDomain.set(a.acctKey, !!a.dnc); verifiedByDomain.set(a.acctKey, !!a.verified); extrasByDomain.set(a.acctKey, a.extras || {}); }
    if (a.domain) { dncByDomain.set(a.domain, !!a.dnc); verifiedByDomain.set(a.domain, !!a.verified); extrasByDomain.set(a.domain, a.extras || {}); }
  }
  const acctTotal: Record<string, number> = {};
  const acctNeg: Record<string, number> = {};
  for (const r of baseStatus) {
    const dom = r.accountDomain || "";
    if (!dom) continue;
    acctTotal[dom] = (acctTotal[dom] || 0) + 1;
    const k = r.replyStatus?.key;
    if (k === "not_interested" || k === "dnc") acctNeg[dom] = (acctNeg[dom] || 0) + 1;
  }
  const inboxDncDomains = new Set(Object.keys(acctTotal).filter((d) => acctTotal[d] > 0 && (acctNeg[d] || 0) / acctTotal[d] > 0.5));
  const rows = baseStatus.map((r) => ({
    ...r,
    accountDnc: dncByDomain.get(r.accountDomain || "") || false,
    accountVerified: verifiedByDomain.get(r.accountDomain || "") || false,
    inboxDnc: r.replyStatus?.key === "dnc" || inboxDncDomains.has(r.accountDomain || ""),
    accountExtras: extrasByDomain.get(r.accountDomain || "") || {},
  }));

  // One count per enrichment stage, over every lead. Leads used to be split by whether
  // their account was verified, which put the ones that were not into a `pre_pipeline`
  // bucket the tab no longer has a card for — so they are simply counted under the stage
  // they are actually at.
  const stageCounts: Record<string, number> = {};
  for (const r of rows) {
    const s = r.stage || "icp_in_progress";
    stageCounts[s] = (stageCounts[s] || 0) + 1;
  }
  // DNC is a state a lead can be in from three directions — set on the lead, inherited
  // from a burned account, or derived from replies — so it is counted across all rows
  // rather than read off `stage`, which only ever holds the enrichment step.
  stageCounts.dnc = rows.filter((r) => r.leadDnc || r.accountDnc || r.inboxDnc).length;
  // The Data Building working bucket: imported, not yet in the Verified Database, and
  // not written off as junk or DNC. On a first import that is every lead, which is what
  // makes "total leads == net new leads" true until somebody verifies something.
  stageCounts.net_new = rows.filter((r) =>
    !r.leadVerified && !(r.leadDnc || r.accountDnc || r.inboxDnc) && (r.stage || "icp_in_progress") !== "junk",
  ).length;
  // Count verified accounts the same way the Accounts tab displays them: grouped by
  // rootKey (SLD root), so domains sharing a root collapse into one account — otherwise
  // this card over-counts vs the Accounts tab (e.g. 3382 domains = 3227 grouped accounts).
  const verifiedAgg = await ProjectAccount.aggregate<{ _id: string }>([
    { $match: { projectId, verified: true, dnc: { $ne: true }, junk: { $ne: true } } },
    { $group: { _id: { $ifNull: ["$rootKey", "$domain"] } } },
    { $count: "n" },
  ]).then((r) => (r as unknown as { n: number }[])[0]?.n || 0).catch(() => 0);
  const verifiedAccounts = verifiedAgg;

  // Every column the user kept in "Required Format" must be visible here, even if the
  // uploaded file never carried it — the selection describes the expected data shape,
  // not just what happened to arrive.
  const formatCols = await requiredFormatLeadColumns(projectId, project.clientName || "").catch(() => []);
  const merged = mergeFormatIntoColumns(canonColumns as never[], formatCols as never[]) as typeof canonColumns;
  // ...and a column they unticked must not survive as a stored one. The merge keeps
  // anything the format omits, which is right for stray file headers but wrong for a
  // deliberate exclusion — those came back every time as permanently "unmapped".
  const excluded = await excludedFormatKeys(projectId, "leads").catch(() => new Set<string>());
  const afterUntick = dropExcludedColumns(merged as Array<{ key: string; label?: string }>, excluded) as typeof canonColumns;
  // Only what the Required Format asks for — the same contract the Accounts tab keeps.
  const kept = restrictToFormat(afterUntick as Array<{ key: string; label?: string }>, formatCols) as typeof canonColumns;
  const leadsOutsideFormat = columnsOutsideFormat(afterUntick as Array<{ key: string; label?: string }>, formatCols);
  // A column surfaced from the format has no sourceHeader, which the table renders as
  // "unmapped". If the rows already carry values for it the data plainly did resolve, so
  // flagging it would send the user off renaming sheet headers to fix nothing.
  const keysWithData = new Set<string>();
  for (const r of baseRows) {
    for (const [k, v] of Object.entries(r.extras || {})) {
      if (v !== undefined && String(v).trim() !== "") keysWithData.add(k);
    }
  }
  const withFormat = kept.map((c) =>
    (!(c as { sourceHeader?: string }).sourceHeader && keysWithData.has(c.key))
      ? { ...c, sourceHeader: c.label }
      : c,
  ) as typeof canonColumns;
  const columns = applyColumnOrder(sortForDisplay(withFormat), snapshot.columnOrder)
    .map((c) => ({ ...c, system: false, custom: !!c.custom && !c.sourceHeader }));

  const gsOut = snapshot.googleSheet?.spreadsheetId
    ? {
        sheetUrl: snapshot.googleSheet.sheetUrl || "",
        spreadsheetId: snapshot.googleSheet.spreadsheetId,
        tabTitle: snapshot.googleSheet.tabTitle || "",
        tabSheetId: snapshot.googleSheet.tabSheetId ?? null,
        connectedAt: snapshot.googleSheet.connectedAt?.toISOString?.() || null,
        connectedBy: snapshot.googleSheet.connectedBy || "",
        lastSyncAt: snapshot.googleSheet.lastSyncAt?.toISOString?.() || null,
        lastSyncError: snapshot.googleSheet.lastSyncError || "",
        detectedHeaders: snapshot.googleSheet.detectedHeaders || [],
      }
    : null;

  return NextResponse.json({
    projectId,
    clientName: project.clientName || "",
    clientId: project.clientId || "",
    rows,
    totals: { uploaded: rows.length },
    originalFileName: snapshot.originalFileName || "",
    uploadedBy: snapshot.uploadedBy || "",
    updatedAt: snapshot.updatedAt?.toISOString?.() || null,
    source: snapshot.source || "upload",
    googleSheet: gsOut,
    columns,
    // Headers that arrived but are not in the Required Format, so the table can say why
    // they are missing rather than leaving somebody to wonder.
    columnsOutsideFormat: leadsOutsideFormat,
    accountColumns,
    hiddenDefaultKeys: snapshot.hiddenDefaultKeys || [],
    columnOrder: snapshot.columnOrder || [],
    rejectedRows: (snapshot.rejectedRows || []).map((r) => ({ name: r.name || "", missing: Array.isArray(r.missing) ? r.missing : [], extras: r.extras || {} })),
    stageCounts,
    verifiedAccounts,
    syncedNow,
    syncError,
  });
}
