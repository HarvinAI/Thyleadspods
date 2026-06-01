import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ProjectAccount from "@/lib/models/project-account";
import AccountsSheet from "@/lib/models/accounts-sheet";
import AccountNews from "@/lib/models/account-news";
import AccountNote from "@/lib/models/account-note";
import ClientCampaign from "@/lib/models/client-campaign";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { accountDemoScore, isMeaningfulValue } from "@/lib/account-score";
import { ensureProjectAccounts } from "@/lib/accounts-collection";
import { isDemoProject, demoAccountsList } from "@/lib/demo-data";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type ColumnConfig = { key: string; label: string };
type LeadRef = { id: string; name: string; title: string };
type NewsItem = { title: string; url: string; source: string; snippet: string; publishedAt: string; category: string; score: number };

function detectKeys(columns: ColumnConfig[], extras: Record<string, string>) {
  const keys = new Set<string>([...columns.map((c) => c.key), ...Object.keys(extras || {})]);
  const labels = new Map<string, string>(columns.map((c) => [c.key, c.label]));
  const find = (patterns: RegExp[]): string | undefined => {
    for (const k of keys) {
      const label = labels.get(k) || "";
      for (const p of patterns) if (p.test(k) || p.test(label)) return k;
    }
    return undefined;
  };
  return {
    finalScore: find([/^final.?score$/i, /^total.?score$/i, /^score$/i]),
    fit: find([/^fit.?score$/i, /icp.?fit/i, /^fit$/i]),
    intent: find([/intent.?score/i, /^intent$/i]),
    whyNow: find([/why.?new.?score/i, /why.?new/i, /freshness/i]),
    reach: find([/reach.?score/i, /reach(?:ability)?/i]),
    industry: find([/industry/i, /sector/i, /vertical/i, /^category$/i]),
    employees: find([/employees?$/i, /headcount/i, /^size$/i, /company.?size/i, /employee.?size/i, /staff/i]),
    location: find([/location/i, /^city$/i, /country/i, /^geo$/i, /geography/i, /region/i]),
    founded: find([/founded/i, /year.?founded/i, /established/i]),
    ownership: find([/ownership/i, /^public|private$/i, /ownership.?type/i]),
    owner: find([/account.?owner/i, /^owner$/i, /^rep$/i, /assigned.?to/i]),
    enrichSource: find([/enrich.*source/i, /data.?source/i, /^source$/i]),
    mau: find([/\bmau\b/i, /monthly.?active/i, /active.?users/i]),
    category: find([/^category$/i]),
    subCategory: find([/sub.?categor/i]),
  };
}

function parseScore(raw: string | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(String(raw).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function bandLabel(score: number | null): string {
  if (score == null) return "Unscored";
  if (score >= 80) return "High Priority";
  if (score >= 60) return "Good Fit";
  if (score >= 40) return "Needs Attention";
  return "Low Priority";
}

type DetailPayload = {
  domain: string;
  company: string;
  tags: string[];
  addedOn: string | null;
  leadCount: number;
  profile: { industry: string; employees: string; location: string; founded: string; ownership: string; owner: string; enrichSource: string };
  scores: { final: number | null; fit: number | null; intent: number | null; whyNow: number | null; reach: number | null; band: string; isDemo: boolean };
  scoreReasons: Array<{ label: string; detail: string }>;
  leads: LeadRef[];
  news: { items: NewsItem[]; fetchedAt: string | null };
  campaigns: Array<{ id: string; name: string; status: string }>;
  notesCount: number;
};

function buildDemoDetail(domain: string): DetailPayload | null {
  const demo = demoAccountsList() as { groups?: Array<{ company?: string; extras?: Record<string, string>; domains?: Array<{ domain: string; company?: string; extras?: Record<string, string>; leadList?: LeadRef[]; tags?: string[] }> }> };
  for (const g of demo.groups || []) {
    for (const d of (g.domains || [])) {
      if (d.domain !== domain) continue;
      const extras = { ...(g.extras || {}), ...(d.extras || {}) };
      const leads = d.leadList || [];
      const final = accountDemoScore({ mau: extras.mau, category: extras.category, subCategory: extras.sub_category, leadCount: leads.length });
      const reasons: Array<{ label: string; detail: string }> = [];
      if (Number(String(extras.mau || "").replace(/[^0-9.]/g, "")) > 0) reasons.push({ label: "Large user base", detail: `${extras.mau} monthly active users` });
      if (leads.length > 0) reasons.push({ label: "Contacts mapped", detail: `${leads.length} decision-makers identified` });
      if (isMeaningfulValue(extras.category)) reasons.push({ label: "Clear category fit", detail: extras.category });
      if (isMeaningfulValue(extras.sub_category)) reasons.push({ label: "Sub-segment match", detail: extras.sub_category });
      return {
        domain,
        company: d.company || g.company || domain,
        tags: d.tags || [],
        addedOn: null,
        leadCount: leads.length,
        profile: { industry: extras.category || "", employees: extras.employee_size || "", location: extras.geography || "", founded: "", ownership: "", owner: "", enrichSource: "" },
        scores: { final, fit: null, intent: null, whyNow: null, reach: null, band: bandLabel(final), isDemo: true },
        scoreReasons: reasons,
        leads,
        news: { items: [], fetchedAt: null },
        campaigns: [],
        notesCount: 0,
      };
    }
  }
  return null;
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const domain = (req.nextUrl.searchParams.get("domain") || "").trim().toLowerCase();
  if (!projectId || !domain) return NextResponse.json({ error: "projectId and domain required" }, { status: 400 });

  if (isDemoProject(projectId)) {
    const demo = buildDemoDetail(domain);
    if (!demo) return NextResponse.json({ error: "account not found" }, { status: 404 });
    return NextResponse.json(demo);
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  await ensureProjectAccounts(projectId);

  const [account, sheet] = await Promise.all([
    ProjectAccount.findOne({ projectId, domain }).lean<{
      domain: string; company?: string; tags?: string[]; leadCount?: number; leadList?: LeadRef[];
      score?: number | null; addedOn?: string; extras?: Record<string, string>; createdAt?: Date;
    }>(),
    AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: ColumnConfig[] }>(),
  ]);
  if (!account) return NextResponse.json({ error: "account not found" }, { status: 404 });

  const extras = account.extras || {};
  const columns = sheet?.columns || [];
  const keys = detectKeys(columns, extras);
  const leads = Array.isArray(account.leadList) ? account.leadList : [];

  const isDemo = !keys.finalScore;
  const final = account.score ?? null;
  const sub = (k?: string) => (k ? parseScore(extras[k]) : null);

  const scoreReasons: Array<{ label: string; detail: string }> = [];
  if (isDemo) {
    if (parseScore(keys.mau ? extras[keys.mau] : undefined)) scoreReasons.push({ label: "Large user base", detail: `${extras[keys.mau!]} monthly active users` });
    if (leads.length > 0) scoreReasons.push({ label: "Contacts mapped", detail: `${leads.length} decision-makers identified` });
    if (keys.category && isMeaningfulValue(extras[keys.category])) scoreReasons.push({ label: "Clear category fit", detail: extras[keys.category] });
    if (keys.subCategory && isMeaningfulValue(extras[keys.subCategory])) scoreReasons.push({ label: "Sub-segment match", detail: extras[keys.subCategory] });
  }

  const [news, campaigns, notesCount] = await Promise.all([
    AccountNews.findOne({ projectId, domain }).select("items fetchedAt").lean<{ items?: NewsItem[]; fetchedAt?: Date }>(),
    ClientCampaign.find({ projectId, archived: { $ne: true } }).select("id name status").sort({ createdAt: -1 }).lean<Array<{ id: string; name: string; status: string }>>(),
    AccountNote.countDocuments({ projectId, domain }),
  ]);

  const payload: DetailPayload = {
    domain: account.domain,
    company: account.company || account.domain,
    tags: account.tags || [],
    addedOn: account.addedOn || account.createdAt?.toISOString?.() || null,
    leadCount: account.leadCount ?? leads.length,
    profile: {
      industry: (keys.industry ? extras[keys.industry] : "") || "",
      employees: (keys.employees ? extras[keys.employees] : "") || "",
      location: (keys.location ? extras[keys.location] : "") || "",
      founded: (keys.founded ? extras[keys.founded] : "") || "",
      ownership: (keys.ownership ? extras[keys.ownership] : "") || "",
      owner: (keys.owner ? extras[keys.owner] : "") || "",
      enrichSource: (keys.enrichSource ? extras[keys.enrichSource] : "") || "",
    },
    scores: { final, fit: sub(keys.fit), intent: sub(keys.intent), whyNow: sub(keys.whyNow), reach: sub(keys.reach), band: bandLabel(final), isDemo },
    scoreReasons,
    leads,
    news: { items: (news?.items || []) as NewsItem[], fetchedAt: news?.fetchedAt?.toISOString?.() || null },
    campaigns: (campaigns || []).map((c) => ({ id: c.id, name: c.name, status: c.status })),
    notesCount,
  };

  return NextResponse.json(payload);
}
