"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { CompanyCard, CompanyDetail } from "@/lib/enterprise/company-people";
import type { Rating } from "@/lib/models/company-rating";
import { upgradeIfLocked } from "@/lib/enterprise/upgrade-event";
import type { LookalikePick } from "@/components/enterprise/data-building/icp-form";

export type { CompanyCard, CompanyDetail, Rating };

export type Row = {
  id?: string; name: string; domain: string; linkedin: string; industry: string; employees: number | null; size?: string;
  type?: string; revenue?: string; city?: string; country: string; foundedYear?: number | null; keywords?: string[]; match?: number; reason?: string;
};

export type SearchHit = {
  id: string; name: string; domain: string; linkedinUrl: string; industry: string; employees: number | null; size: string;
  revenue: string; country: string; city: string; foundedYear: number | null; type: string; tech: string[]; keywords: string[];
};

export const rowOfHit = (h: SearchHit): Row => ({
  id: h.id, name: h.name, domain: h.domain, linkedin: h.linkedinUrl, industry: h.industry, employees: h.employees, size: h.size,
  type: h.type, revenue: h.revenue, city: h.city, country: h.country, foundedYear: h.foundedYear, keywords: h.keywords,
});

export type Scope = "all" | "new" | "saved";
export type Fit = { score: number; reason: string; confidence: string };
export type SearchPage = {
  total: number | null; approx: boolean; hits: SearchHit[]; ratings: Record<string, Rating>; limit: number | null; per?: number; error?: string;
  counts?: { all: number; new: number; saved: number; records?: number }; next?: number; ranked?: number; fits?: Array<Picked & { score: number }>; scores?: Record<string, Fit>; cards?: Record<string, CompanyCard>;
};

const cardStore = new Map<string, CompanyCard>();
const scoreStore = new Map<string, Fit>();
export const cardOf = (domain: string) => cardStore.get(domain.toLowerCase()) || null;
export const scoreOf = (domain: string) => scoreStore.get(domain.toLowerCase()) || null;
export function seedPage(p: SearchPage) {
  for (const [d, c] of Object.entries(p.cards || {})) cardStore.set(d.toLowerCase(), c);
  for (const [d, f] of Object.entries(p.scores || {})) scoreStore.set(d.toLowerCase(), f);
  seedRatings(p.ratings || {}, p.hits.map((h) => h.domain));
}

export const RATING_META: Record<Rating, { label: string; short: string; cls: string; dot: string }> = {
  high: { label: "High fit", short: "High", cls: "text-emerald-700 bg-emerald-50 border-emerald-200", dot: "bg-emerald-500" },
  medium: { label: "Medium fit", short: "Medium", cls: "text-amber-700 bg-amber-50 border-amber-200", dot: "bg-amber-500" },
  low: { label: "Low fit", short: "Low", cls: "text-slate-600 bg-slate-100 border-slate-200", dot: "bg-slate-400" },
  no: { label: "Not a fit", short: "No fit", cls: "text-rose-700 bg-rose-50 border-rose-200", dot: "bg-rose-500" },
};
export const RATING_ORDER: Rating[] = ["high", "medium", "low", "no"];

const API = "/api/data-building/explore";

export async function searchCompanies(actor: string, q: { icp: unknown; offset: number; scope: Scope; score?: boolean; myLists?: boolean; listId?: string; profileId?: string; per?: number; q?: string }): Promise<SearchPage> {
  const r = await fetch(API, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "search", ...q }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) return { total: 0, approx: false, hits: [], ratings: {}, limit: null, error: (j as { error?: string }).error || "Couldn't load companies right now." };
  return j as SearchPage;
}

type DetailResp = { company: CompanyDetail; rating: Rating | null } | { error: string };
const details = new Map<string, Promise<DetailResp>>();

export function loadCompany(actor: string, domain: string): Promise<DetailResp> {
  const key = domain.toLowerCase();
  let p = details.get(key);
  if (!p) {
    p = fetch(`${API}?${new URLSearchParams({ actor, view: "company", domain: key })}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); return r.ok ? (j as DetailResp) : { error: (j as { error?: string }).error || "Couldn't load this company." }; })
      .catch(() => ({ error: "Couldn't load this company." }));
    details.set(key, p);
    void p.then((v) => { if ("error" in v) details.delete(key); });
  }
  return p;
}

export function useCompany(actor: string, domain: string) {
  const [state, setState] = useState<{ domain: string; data: DetailResp | null }>({ domain: "", data: null });
  useEffect(() => {
    if (!domain) return;
    let live = true;
    void loadCompany(actor, domain).then((d) => { if (live) setState({ domain, data: d }); });
    return () => { live = false; };
  }, [actor, domain]);
  return state.domain === domain ? state.data : null;
}

export type Lookalikes = { companies: Row[]; total: number; knownFor?: string; businessModel?: string; offerings?: string[]; buyers?: string[]; error?: string; pick?: LookalikePick };
const lookalikes = new Map<string, Promise<Lookalikes>>();

export function useLookalikes(actor: string, domain: string) {
  const [state, setState] = useState<{ domain: string; data: Lookalikes | null }>({ domain: "", data: null });
  useEffect(() => {
    if (!domain) return;
    let live = true;
    const key = domain.toLowerCase();
    let p = lookalikes.get(key);
    if (!p) {
      p = fetch(`/api/data-building/lookalike?${new URLSearchParams({ actor, profileDomain: key })}`, { cache: "no-store" })
        .then(async (r) => {
          const j = await r.json().catch(() => ({})) as { error?: string; hit?: LookalikePick };
          if (!r.ok || !j.hit) return { companies: [], total: 0, error: j.error || "Couldn't find look-alikes for this company." };
          const h = j.hit;
          return {
            companies: (h.similar || []).map((c) => ({ name: c.name, domain: c.domain, linkedin: c.linkedin || "", industry: c.industry, employees: c.employees, country: c.country, match: c.match, reason: c.reason })),
            total: h.similarTotal || (h.similar || []).length, knownFor: h.knownFor, businessModel: h.businessModel, offerings: h.offerings, buyers: h.buyers, pick: h,
          };
        })
        .catch(() => ({ companies: [], total: 0, error: "Couldn't find look-alikes for this company." }));
      lookalikes.set(key, p);
      void p.then((v) => { if (v.error) lookalikes.delete(key); });
    }
    void p.then((d) => { if (live) setState({ domain, data: d }); });
    return () => { live = false; };
  }, [actor, domain]);
  return state.domain === domain ? state.data : null;
}

const ratingStore = new Map<string, Rating | null>();
const listeners = new Set<() => void>();

export function seedRatings(map: Record<string, Rating>, domains: string[]) {
  let changed = false;
  for (const d of domains) {
    const k = d.toLowerCase();
    const v = map[d] || map[k] || null;
    if (ratingStore.get(k) !== v) { ratingStore.set(k, v); changed = true; }
  }
  if (changed) listeners.forEach((l) => l());
}

export function useRatings(actor: string) {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  const get = useCallback((domain: string) => ratingStore.get(domain.toLowerCase()) ?? null, []);
  const set = useCallback(async (domain: string, name: string, rating: Rating | null) => {
    const k = domain.toLowerCase();
    const before = ratingStore.get(k) ?? null;
    ratingStore.set(k, rating);
    listeners.forEach((l) => l());
    const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "rate", domain, name, rating: rating || "" }) }).catch(() => null);
    if (!r || !r.ok) { ratingStore.set(k, before); listeners.forEach((l) => l()); return false; }
    return true;
  }, [actor]);
  return { get, set };
}

const asked = new Set<string>();
export function useSeedRatings(actor: string, domains: string[]) {
  const key = domains.filter(Boolean).map((d) => d.toLowerCase()).sort().join(",");
  useEffect(() => {
    const want = key.split(",").filter((d) => d && !asked.has(d));
    if (!want.length) return;
    want.forEach((d) => asked.add(d));
    void fetch(`${API}?${new URLSearchParams({ actor, view: "ratings", d: want.join(",") })}`, { cache: "no-store" })
      .then((r) => r.json()).then((j: { ratings?: Record<string, Rating> }) => seedRatings(j.ratings || {}, want)).catch(() => want.forEach((d) => asked.delete(d)));
  }, [actor, key]);
}

export function useSeedScores(actor: string, domains: string[], icp: unknown, profileId?: string) {
  const key = domains.filter(Boolean).map((d) => d.toLowerCase()).sort().join(",");
  const target = JSON.stringify(icp || {});
  const [ready, setReady] = useState("");
  useEffect(() => {
    if (!key) return;
    let live = true;
    void fetch(API, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "score", domains: key.split(","), icp: JSON.parse(target), profileId }) })
      .then(async (r) => (r.ok ? await r.json() as { scores?: Record<string, Fit>; cards?: Record<string, CompanyCard> } : {}))
      .then((j: { scores?: Record<string, Fit>; cards?: Record<string, CompanyCard> }) => {
        if (!live) return;
        for (const [d, c] of Object.entries(j.cards || {})) cardStore.set(d.toLowerCase(), c);
        for (const [d, f] of Object.entries(j.scores || {})) scoreStore.set(d.toLowerCase(), f);
        listeners.forEach((l) => l());
      }).catch(() => undefined).finally(() => { if (live) setReady(key); });
    return () => { live = false; };
  }, [actor, key, target, profileId]);
  return !key || ready === key;
}

export type TechItem = { name: string; category: string };
const scans = new Map<string, TechItem[]>();
export const scannedTech = (domain: string) => scans.get(domain.toLowerCase()) || null;

export async function scanTech(actor: string, domain: string): Promise<{ items: TechItem[]; note: string } | { error: string }> {
  const fail = "Couldn't scan this website. Try again.";
  const r = await fetch("/api/accounts/tech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, domain, force: true }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) as { technologies?: TechItem[]; message?: string; error?: string } : {};
  if (!r?.ok) return { error: j.error || fail };
  const items = (j.technologies || []).map((t) => ({ name: t.name, category: t.category })).filter((t) => t.name.toLowerCase() !== "manager");
  if (items.length) scans.set(domain.toLowerCase(), items);
  return { items, note: j.message || "" };
}

export type FoundPerson = { projectId: string; name: string; title: string; linkedin: string; email: string; phone: string; photo: string };
export type CompanyPeople = { people: FoundPerson[]; running: { id: string; name: string } | null };

export type PeopleCount = { count: number; running: boolean };
const peopleStore = new Map<string, PeopleCount>();
const peopleListeners = new Set<() => void>();
const peopleAsked = new Set<string>();
const peopleChanged = () => peopleListeners.forEach((l) => l());
export const peopleCountOf = (domain: string) => peopleStore.get(domain.toLowerCase()) || null;

async function fetchPeopleCounts(actor: string, domains: string[]): Promise<void> {
  for (let i = 0; i < domains.length; i += 200) {
    const part = domains.slice(i, i + 200);
    const r = await fetch(API, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "peopleCounts", domains: part }) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) as { counts?: Record<string, number>; running?: string[] } | null : null;
    if (!j?.counts) { part.forEach((d) => peopleAsked.delete(d)); continue; }
    const running = new Set(j.running || []);
    for (const d of part) peopleStore.set(d, { count: j.counts[d] || 0, running: running.has(d) });
    peopleChanged();
  }
}

export function usePeopleCounts(actor: string, domains: string[]) {
  const [, bump] = useState(0);
  const key = domains.filter(Boolean).map((d) => d.toLowerCase()).join(",");
  const searching = key.split(",").filter((d) => peopleStore.get(d)?.running).join(",");
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    peopleListeners.add(l);
    return () => { peopleListeners.delete(l); };
  }, []);
  useEffect(() => {
    const want = key.split(",").filter((d) => d && !peopleAsked.has(d));
    if (!want.length) return;
    want.forEach((d) => peopleAsked.add(d));
    void fetchPeopleCounts(actor, want);
  }, [actor, key]);
  useEffect(() => {
    if (!searching) return;
    const t = window.setInterval(() => void fetchPeopleCounts(actor, searching.split(",")), 8000);
    return () => window.clearInterval(t);
  }, [actor, searching]);
}

export async function loadPeople(actor: string, domain: string): Promise<CompanyPeople | null> {
  const r = await fetch(`${API}?${new URLSearchParams({ actor, view: "people", domain })}`, { cache: "no-store" }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => null) as CompanyPeople | null : null;
  if (j) { peopleStore.set(domain.toLowerCase(), { count: j.people.length, running: !!j.running }); peopleChanged(); }
  return j;
}

export type Picked = { domain: string; name: string };
export const MAX_PEOPLE_SEARCH = 2000;

export async function startPeopleSearch(actor: string, companies: Picked[], lead: { titles: string[]; leadLocations: string[]; leadsPerAccount: number }): Promise<{ id: string } | { error: string }> {
  const fail = "Couldn't start the people search. Try again.";
  const first = companies[0]?.name || companies[0]?.domain || "";
  const name = companies.length > 1 ? `${first.slice(0, 60)} and ${(companies.length - 1).toLocaleString("en-US")} more` : first;
  const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actor, action: "findPeople", name, lead, items: companies.map((c) => ({ domain: c.domain, name: c.name })) }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) as { id?: string; error?: string } : {};
  if (!r || !r.ok || !j.id) return { error: j.error || fail };
  for (const c of companies) { const d = c.domain.toLowerCase(); peopleStore.set(d, { count: peopleStore.get(d)?.count || 0, running: true }); }
  peopleChanged();
  return { id: j.id };
}

export async function removeCompanies(actor: string, id: string, domains: string[]): Promise<{ message: string } | { error: string }> {
  const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "removeCompanies", id, domains }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) as { message?: string; error?: string } : {};
  return r?.ok ? { message: j.message || "Removed." } : { error: j.error || "Couldn't remove these companies. Try again." };
}

export async function saveCompanies(actor: string, companies: Picked[], to: { id: string } | { name: string }, companyProfileId: string): Promise<{ id: string; message: string } | { error: string }> {
  const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actor, action: "saveCompanies", companyProfileId, ...to, items: companies.map((c) => ({ domain: c.domain, name: c.name, score: scoreOf(c.domain)?.score })) }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) as { id?: string; message?: string; error?: string } : {};
  if (!r || !r.ok || !j.id) return { error: j.error || "Couldn't save these companies. Try again." };
  return { id: j.id, message: j.message || "Saved." };
}

export type FoundValue = { value: string; state: "found" | "estimated" | "finding" | "none" };
const valueStore = new Map<string, Record<string, FoundValue>>();
const valueListeners = new Set<() => void>();
const valueAsked = new Set<string>();
const valuesChanged = () => valueListeners.forEach((l) => l());
export const valueOf = (domain: string, key: string): FoundValue | null => { const d = valueStore.get(domain.toLowerCase()); return d ? d[key] || { value: "", state: "none" } : null; };
export const wasAsked = (domain: string, key: string) => !!valueStore.get(domain.toLowerCase())?.[key];

async function fetchValues(actor: string, domains: string[]): Promise<void> {
  const r = await fetch(API, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "values", domains }) }).catch(() => null);
  const j = r?.ok ? await r.json().catch(() => null) as { values?: Record<string, Record<string, FoundValue>> } | null : null;
  if (!j?.values) { domains.forEach((d) => valueAsked.delete(d)); return; }
  for (const d of domains) valueStore.set(d, j.values[d] || {});
  valuesChanged();
}

export function useValues(actor: string, domains: string[], columns: string[]) {
  const [, bump] = useState(0);
  const key = columns.length ? domains.filter(Boolean).map((d) => d.toLowerCase()).join(",") : "";
  const finding = key.split(",").filter((d) => columns.some((k) => valueStore.get(d)?.[k]?.state === "finding")).join(",");
  useEffect(() => {
    const l = () => bump((x) => x + 1);
    valueListeners.add(l);
    return () => { valueListeners.delete(l); };
  }, []);
  useEffect(() => {
    const want = key.split(",").filter((d) => d && !valueAsked.has(d));
    if (!want.length) return;
    want.forEach((d) => valueAsked.add(d));
    void fetchValues(actor, want);
  }, [actor, key]);
  useEffect(() => {
    if (!finding) return;
    const t = window.setInterval(() => void fetchValues(actor, finding.split(",")), 8000);
    return () => window.clearInterval(t);
  }, [actor, finding]);
}

const columnListeners = new Set<() => void>();
const columnKey = (actor: string) => `harvin:company-columns:${actor}`;
const readColumns = (actor: string) => { try { return window.localStorage.getItem(columnKey(actor)) || ""; } catch { return ""; } };
export function saveColumns(actor: string, keys: string[]) {
  try { window.localStorage.setItem(columnKey(actor), keys.join(",")); } catch {}
  columnListeners.forEach((l) => l());
}
export function useColumns(actor: string): string {
  return useSyncExternalStore((l) => { columnListeners.add(l); return () => { columnListeners.delete(l); }; }, () => readColumns(actor), () => "");
}

export async function startEnrich(actor: string, companies: Picked[], columns: string[]): Promise<{ id: string } | { error: string } | null> {
  const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actor, action: "enrichAccounts", columns, items: companies.map((c) => ({ domain: c.domain, name: c.name })) }) }).catch(() => null);
  if (r && await upgradeIfLocked(r)) return null;
  const j = r ? await r.json().catch(() => ({})) as { id?: string; error?: string } : {};
  if (!r || !r.ok || !j.id) return { error: j.error || "Couldn't start adding these details. Try again." };
  for (const c of companies) {
    const d = c.domain.toLowerCase();
    const cur = valueStore.get(d) || {};
    valueStore.set(d, { ...cur, ...Object.fromEntries(columns.filter((k) => !cur[k]?.value).map((k) => [k, { value: "", state: "finding" as const }])) });
  }
  valuesChanged();
  return { id: j.id };
}

export type FitBand = "high" | "medium" | "low";
export const bandOf = (score: number): FitBand => (score >= 80 ? "high" : score >= 60 ? "medium" : "low");
export const FIT_BANDS: Array<{ key: FitBand; label: string; range: string; dot: string }> = [
  { key: "high", label: "High fit", range: "80 and up", dot: "bg-emerald-500" },
  { key: "medium", label: "Medium fit", range: "60 to 79", dot: "bg-amber-500" },
  { key: "low", label: "Low fit", range: "Under 60", dot: "bg-rose-500" },
];

export type Reveal = { kind: "email" | "phone"; status: string; value: string; by: string; source: string; at: string | null };

export async function loadReveals(actor: string, p: { name: string; linkedin: string; domain: string; email: string }): Promise<Reveal[]> {
  const r = await fetch(`${API}?${new URLSearchParams({ actor, view: "person", ...p })}`, { cache: "no-store" }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) as { reveals?: Reveal[] } : {};
  return j.reveals || [];
}

export const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-US") : "–");
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
