import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { isDemoProject, demoAccountsList } from "@/lib/demo-data";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { migrateLegacyGlobalSheet } from "@/lib/accounts-migrate";
import { syncFromGoogleSheet, recordSyncError } from "@/lib/accounts-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type StoredRow = { domain: string; company: string; dnc: boolean; rootKey: string; extras?: Record<string, string> };

type Group = {
  rootKey: string;
  displayDomain: string;
  company: string;
  domains: { domain: string; company: string; extras: Record<string, string>; leadCount: number; leadList: LeadRef[]; tags: string[] }[];
  extras: Record<string, string>;
  leads: number;
  leadList: LeadRef[];
  tags: string[];
};

type LeadRef = { id: string; name: string; title: string };

type ColumnConfig = {
  key: string;
  label: string;
  type: "text" | "number" | "url";
  needles?: string[];
  system?: boolean;
  custom?: boolean;
  sourceHeader?: string;
};

const TLD_PRIORITY = [".com", ".io", ".co", ".org", ".net", ".ai"];

function pickDisplayDomain(domains: string[]): string {
  if (domains.length === 0) return "";
  const sorted = [...domains].sort();
  for (const tld of TLD_PRIORITY) {
    const hit = sorted.find((d) => d.endsWith(tld));
    if (hit) return hit;
  }
  return sorted[0];
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) {
    return NextResponse.json(demoAccountsList());
  }

  await connectDB();
  await migrateLegacyGlobalSheet();

  type GoogleSheetMeta = {
    sheetUrl?: string;
    spreadsheetId?: string;
    tabTitle?: string;
    tabSheetId?: number | null;
    connectedAt?: Date | null;
    connectedBy?: string;
    lastSyncAt?: Date | null;
    lastSyncError?: string;
    domainColumn?: string;
    companyColumn?: string;
  };

  const [project, initialSnapshot] = await Promise.all([
    Project.findOne({ id: projectId }).select("id clientName clientId").lean<{ id: string; clientName?: string; clientId?: string }>(),
    AccountsSheet.findOne({ projectId }).lean<{
      rows?: StoredRow[];
      totals?: { uploaded: number; dnc: number; net: number; uniqueDomains: number };
      manualDnc?: string[];
      manualDncUpdatedAt?: Date | null;
      manualDncUpdatedBy?: string;
      originalFileName?: string;
      uploadedBy?: string;
      updatedAt?: Date | null;
      source?: string;
      googleSheet?: GoogleSheetMeta;
      columns?: ColumnConfig[];
      accountTags?: Record<string, string[]>;
      leadLinks?: Record<string, LeadRef[]>;
      leadsMappedAt?: Date | null;
    }>(),
  ]);
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }

  let snapshot: typeof initialSnapshot = initialSnapshot;

  let syncedNow = false;
  let syncError = "";
  const gs = snapshot?.googleSheet;
  if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
    const STALE_MS = 60_000;
    const lastSyncMs = gs.lastSyncAt ? new Date(gs.lastSyncAt).getTime() : 0;
    const isFirstSync = !snapshot?.rows || snapshot.rows.length === 0;
    const isStale = isFirstSync || Date.now() - lastSyncMs > STALE_MS;

    const userCols = (snapshot?.columns || []).filter((c) => !c.system);
    const needsColumnHeal = !isFirstSync && userCols.length === 0;

    if (isFirstSync || needsColumnHeal) {
      try {
        await syncFromGoogleSheet({
          projectId,
          spreadsheetId: gs.spreadsheetId,
          tabTitle: gs.tabTitle,
          tabSheetId: gs.tabSheetId ?? null,
          sheetUrl: gs.sheetUrl,
          actor,
        });
        syncedNow = true;
        snapshot = await AccountsSheet.findOne({ projectId }).lean<typeof snapshot>();
      } catch (e) {
        syncError = e instanceof Error ? e.message : "Sync failed";
        await recordSyncError(projectId, syncError);
      }
    } else if (isStale) {
      void syncFromGoogleSheet({
        projectId,
        spreadsheetId: gs.spreadsheetId,
        tabTitle: gs.tabTitle,
        tabSheetId: gs.tabSheetId ?? null,
        sheetUrl: gs.sheetUrl,
        actor,
      }).catch((e) => recordSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {}));
    }
  }

  if (!snapshot) {
    return NextResponse.json({
      projectId,
      clientName: project.clientName || "",
      clientId: project.clientId || "",
      groups: [],
      totals: { uploaded: 0, dnc: 0, net: 0, uniqueDomains: 0, manualDnc: 0, manualDncMatched: 0 },
      manualDnc: [],
      originalFileName: "",
      uploadedBy: "",
      updatedAt: null,
      source: "none",
      googleSheet: null,
      columns: [],
      syncedNow: false,
      syncError: "",
    });
  }

  const allRows: StoredRow[] = snapshot.rows || [];
  const manualDnc = (snapshot.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean);
  const manualDomainSet = new Set(manualDnc);
  const manualRootSet = new Set(manualDnc.map(rootKeyFor).filter(Boolean));

  let manualDncMatched = 0;
  const surviving: StoredRow[] = [];
  for (const r of allRows) {
    if (r.dnc) continue;
    if (manualDomainSet.has(r.domain) || manualRootSet.has(r.rootKey || rootKeyFor(r.domain))) {
      manualDncMatched++;
      continue;
    }
    surviving.push(r);
  }

  const leadsByDomain = new Map<string, LeadRef[]>();
  try {
    const leadsMeta = await LeadsSheet.findOne({ projectId }).select("updatedAt rows").lean<{ updatedAt?: Date | null; rows?: unknown[] }>();
    const hasLeadsSheet = Array.isArray(leadsMeta?.rows) && (leadsMeta?.rows.length || 0) > 0;
    const mappedAt = snapshot.leadsMappedAt ? new Date(snapshot.leadsMappedAt).getTime() : 0;
    const leadsUpdated = leadsMeta?.updatedAt ? new Date(leadsMeta.updatedAt).getTime() : 0;
    const isStale = !snapshot.leadLinks || !snapshot.leadsMappedAt || leadsUpdated > mappedAt;

    let links: Record<string, LeadRef[]> = snapshot.leadLinks || {};
    if (hasLeadsSheet && isStale) {
      const built = await buildAccountLeadLinks(projectId);
      links = built.leadLinksByDomain;
    }
    for (const [domain, refs] of Object.entries(links)) {
      leadsByDomain.set(normalizeDomain(domain), Array.isArray(refs) ? refs : []);
    }
  } catch {
    leadsByDomain.clear();
  }
  const leadsFor = (domain: string): LeadRef[] => leadsByDomain.get(normalizeDomain(domain)) || [];

  const tagsMap = snapshot.accountTags || {};
  const tagsFor = (domain: string): string[] => {
    const t = tagsMap[domain] || tagsMap[normalizeDomain(domain)];
    return Array.isArray(t) ? t : [];
  };

  const grouped = new Map<string, Group>();
  for (const r of surviving) {
    const key = r.rootKey || rootKeyFor(r.domain) || r.domain;
    const extras = r.extras || {};
    const leadList = leadsFor(r.domain);
    const leadCount = leadList.length;
    const tags = tagsFor(r.domain);
    const g = grouped.get(key);
    if (!g) {
      grouped.set(key, {
        rootKey: key,
        displayDomain: r.domain,
        company: r.company,
        domains: [{ domain: r.domain, company: r.company, extras, leadCount, leadList, tags }],
        extras: { ...extras },
        leads: leadCount,
        leadList: [...leadList],
        tags: [...tags],
      });
    } else {
      g.domains.push({ domain: r.domain, company: r.company, extras, leadCount, leadList, tags });
      g.leads += leadCount;
      g.leadList.push(...leadList);
      for (const t of tags) if (!g.tags.includes(t)) g.tags.push(t);
      if (!g.company && r.company) g.company = r.company;
      for (const [k, v] of Object.entries(extras)) {
        if (!g.extras[k] && v) g.extras[k] = v;
      }
    }
  }

  const groups = Array.from(grouped.values())
    .map((g) => {
      const sortedDomains = g.domains.sort((a, b) => a.domain.localeCompare(b.domain));
      return {
        ...g,
        displayDomain: pickDisplayDomain(sortedDomains.map((d) => d.domain)),
        domains: sortedDomains,
      };
    })
    .sort((a, b) => a.displayDomain.localeCompare(b.displayDomain));

  const baseTotals = snapshot.totals || { uploaded: 0, dnc: 0, net: 0, uniqueDomains: 0 };
  const net = surviving.length;
  const uniqueDomains = groups.length;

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
        domainColumn: snapshot.googleSheet.domainColumn || "",
        companyColumn: snapshot.googleSheet.companyColumn || "",
      }
    : null;

  return NextResponse.json({
    projectId,
    clientName: project.clientName || "",
    clientId: project.clientId || "",
    groups,
    totals: {
      uploaded: baseTotals.uploaded,
      dnc: baseTotals.dnc,
      net,
      uniqueDomains,
      manualDnc: manualDnc.length,
      manualDncMatched,
      leads: groups.reduce((s, g) => s + (g.leads || 0), 0),
    },
    manualDnc,
    manualDncUpdatedAt: snapshot.manualDncUpdatedAt?.toISOString?.() || null,
    manualDncUpdatedBy: snapshot.manualDncUpdatedBy || "",
    originalFileName: snapshot.originalFileName || "",
    uploadedBy: snapshot.uploadedBy || "",
    updatedAt: snapshot.updatedAt?.toISOString?.() || null,
    source: snapshot.source || "upload",
    googleSheet: gsOut,
    columns: snapshot.columns || [],
    syncedNow,
    syncError,
  });
}
