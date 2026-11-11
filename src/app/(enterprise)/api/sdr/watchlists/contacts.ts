import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import Watchlist from "@/lib/models/watchlist";
import AccountLeadLink from "@/lib/models/account-lead-link";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountNews from "@/lib/models/account-news";
import { accountDemoScore } from "@/lib/account-score";
import { matchesIcp, seniorityOf, type Icp } from "@/lib/enterprise/sdr-watchlist-icp";
import { DEMO_WATCHLISTS, DEMO_WL_ACCOUNTS, DEMO_WL_PROJECT, demoContactsFor, isDemoWatchlistId } from "@/lib/enterprise/sdr-demo-watchlists";
import {
  emailOf, industryOf, inScope, itemsOf, leadLocationOf, linkedinOf, loadAccounts, nameParts, pick, refOf, techOf, titleOf,
  wlName, type PaDoc, type WlDoc, type WlItem,
} from "./shared";

export type Contact = {
  key: string; projectId: string; leadId: string; name: string; firstName: string; lastName: string; title: string;
  email: string; linkedin: string; location: string; domain: string; company: string; accountRef: string;
  seniority: string; fit: number; signals: string[];
};

export type ContactSet = {
  demo: boolean;
  watchlist: { id: string; name: string; description: string; starred: boolean; count: number };
  icp: Icp;
  scopeCount: number;
  contacts: Contact[];
  raw?: Map<string, { lead: Record<string, unknown>; account: Record<string, unknown> }>;
};

const SEN_BONUS: Record<string, number> = { "C-Level": 30, VP: 26, Head: 24, Director: 20, Manager: 14, Other: 8 };

function contactFit(accountFit: number, seniority: string): number {
  return Math.max(1, Math.min(99, Math.round(accountFit * 0.72 + (SEN_BONUS[seniority] || 8))));
}

function cleanIcp(raw: unknown): Icp {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);
  return { categories: arr(o.categories), titles: arr(o.titles), refs: arr(o.refs) };
}

const NEWS_SIGNAL: Record<string, string> = { funding: "Funding", hiring: "Hiring", scaling: "Expansion", acquisition: "News", product: "News", layoff: "News", other: "News" };
const PA_SIGNAL: Record<string, string> = { funding: "Funding", hiring: "Hiring", bulkHiring: "Hiring", expansion: "Expansion" };

function accountFitOf(pa: PaDoc | undefined): number {
  const ex = (pa?.extras || {}) as Record<string, unknown>;
  const s = Math.round(Number(pa?.score ?? pa?.signalScore ?? NaN));
  if (Number.isFinite(s) && s > 0) return s;
  return accountDemoScore({ mau: pick(ex, ["mau", "monthlyactiveusers"]), category: industryOf(ex), subCategory: pick(ex, ["subcategory", "subsegment"]), leadCount: Number(pa?.leadCount || 0) });
}

export async function loadContactSet(me: SdrIdentity, id: string, override?: unknown): Promise<ContactSet | null> {
  if (isDemoWatchlistId(id)) {
    if (!isDemoIdentity(me)) return null;
    const d = DEMO_WATCHLISTS.find((w) => w.id === id);
    if (!d) return null;
    const icp = cleanIcp(override);
    const refSet = new Set(icp.refs);
    const domains = refSet.size > 0 ? d.domains.filter((dom) => refSet.has(refOf(DEMO_WL_PROJECT, dom))) : d.domains;
    const contacts: Contact[] = [];
    const demoHasIcp = icp.titles.length > 0 || icp.categories.length > 0;
    for (const c of demoContactsFor(domains)) {
      if (demoHasIcp && !matchesIcp(c.title, icp)) continue;
      const a = DEMO_WL_ACCOUNTS.find((x) => x.domain === c.domain)!;
      const seniority = seniorityOf(c.title);
      const [firstName, ...rest] = c.name.split(" ");
      contacts.push({
        key: refOf(DEMO_WL_PROJECT, c.leadId), projectId: DEMO_WL_PROJECT, leadId: c.leadId, name: c.name, firstName, lastName: rest.join(" "),
        title: c.title, email: c.email, linkedin: c.linkedin, location: c.location, domain: c.domain, company: c.company,
        accountRef: refOf(DEMO_WL_PROJECT, c.domain), seniority, fit: contactFit(a.fit, seniority), signals: a.signals,
      });
    }
    return {
      demo: true,
      watchlist: { id: d.id, name: d.name, description: d.description, starred: d.id === "demo-saas-fintech", count: d.domains.length },
      icp, scopeCount: domains.length, contacts,
    };
  }

  const w = await Watchlist.findById(id).lean<WlDoc | null>().catch(() => null);
  if (!w || !inScope(w, me)) return null;
  const icp = override ? cleanIcp(override) : cleanIcp(w.icp);
  const all = itemsOf(w, me);
  const refSet = new Set(icp.refs);
  const items: WlItem[] = refSet.size > 0 ? all.filter((i) => refSet.has(refOf(i.projectId, i.acctKey))) : all;
  const accts = await loadAccounts(items);

  const byProject = new Map<string, { domains: Set<string>; refByDomain: Map<string, string> }>();
  for (const it of items) {
    const pa = accts.get(refOf(it.projectId, it.acctKey));
    const g = byProject.get(it.projectId) || { domains: new Set<string>(), refByDomain: new Map<string, string>() };
    const ref = refOf(it.projectId, it.acctKey);
    for (const dom of [it.acctKey, pa?.domain].filter(Boolean) as string[]) { g.domains.add(dom); g.refByDomain.set(dom, ref); }
    byProject.set(it.projectId, g);
  }

  const contacts: Contact[] = [];
  const raw = new Map<string, { lead: Record<string, unknown>; account: Record<string, unknown> }>();
  const hasIcp = icp.titles.length > 0 || icp.categories.length > 0;
  await Promise.all(Array.from(byProject.entries()).map(async ([projectId, g]) => {
    const domains = Array.from(g.domains);
    const [links, news] = await Promise.all([
      AccountLeadLink.find({ projectId, accountDomain: { $in: domains }, dnc: { $ne: true } })
        .select("leadId leadRowId name title email accountDomain")
        .lean<Array<{ leadId?: string; leadRowId?: string; name?: string; title?: string; email?: string; accountDomain?: string }>>(),
      AccountNews.find({ projectId, domain: { $in: domains } }).select("domain items.category").lean<Array<{ domain: string; items?: Array<{ category?: string }> }>>(),
    ]);
    const rowIds = links.map((l) => l.leadRowId).filter(Boolean) as string[];
    const extrasByRow = new Map<string, Record<string, string>>();
    if (rowIds.length > 0) {
      const agg = await LeadsSheet.aggregate<{ rows?: Array<{ id: string; extras?: Record<string, string> }> }>([
        { $match: { projectId } },
        { $project: { rows: { $filter: { input: "$rows", as: "r", cond: { $in: ["$$r.id", rowIds] } } } } },
      ]).catch(() => []);
      for (const r of agg[0]?.rows || []) extrasByRow.set(r.id, r.extras || {});
    }
    const newsByDomain = new Map<string, Set<string>>();
    for (const n of news) {
      const s = new Set<string>();
      for (const it of n.items || []) { const k = NEWS_SIGNAL[it.category || "other"]; if (k) s.add(k); }
      newsByDomain.set(n.domain, s);
    }
    for (const l of links) {
      const extras = extrasByRow.get(l.leadRowId || "") || {};
      const title = (l.title && l.title.trim()) || titleOf(extras);
      if (hasIcp && !matchesIcp(title, icp)) continue;
      const domain = l.accountDomain || "";
      const ref = g.refByDomain.get(domain) || refOf(projectId, domain);
      const pa = accts.get(ref);
      const full = l.name || "";
      const { firstName, lastName } = nameParts(full, extras);
      const seniority = seniorityOf(title);
      const sig = new Set<string>();
      for (const [k, v] of Object.entries(pa?.signals || {})) if (v?.detected && PA_SIGNAL[k]) sig.add(PA_SIGNAL[k]);
      if (techOf(pa?.extras)) sig.add("Tech stack");
      for (const s of newsByDomain.get(domain) || []) sig.add(s);
      const order = ["Hiring", "Funding", "Tech stack", "Expansion", "News"];
      raw.set(refOf(projectId, l.leadId || ""), { lead: extras, account: (pa?.extras || {}) as Record<string, unknown> });
      contacts.push({
        key: refOf(projectId, l.leadId || ""), projectId, leadId: l.leadId || "",
        name: full || [firstName, lastName].filter(Boolean).join(" ") || (l.email || "").split("@")[0] || "Unknown",
        firstName, lastName, title,
        email: (l.email && l.email.trim().toLowerCase()) || emailOf(extras),
        linkedin: linkedinOf(extras),
        location: leadLocationOf(extras),
        domain: pa?.domain || domain,
        company: pa?.company || pa?.domain || domain,
        accountRef: ref,
        seniority,
        fit: contactFit(accountFitOf(pa), seniority),
        signals: order.filter((s) => sig.has(s)),
      });
    }
  }));

  return {
    demo: false,
    watchlist: { id: String(w._id), name: wlName(w), description: w.description || "", starred: !!w.starred, count: all.length },
    icp, scopeCount: items.length, contacts, raw,
  };
}
