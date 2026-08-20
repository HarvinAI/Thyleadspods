"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { X, Loader2, Check, Search, ChevronRight, Star, Users, Trash2 } from "lucide-react";

/**
 * The parts of the campaign wizard that are the same whichever channel you are building
 * for — the stepper, the footer, the lead sources and the two pickers behind them.
 *
 * Email and LinkedIn had grown separate wizards: one a four-step flow with a horizontal
 * stepper, full-screen pickers and a review sheet; the other a five-step flow with a
 * sidebar, a raw <select> for its lead list and no way to reach a watchlist at all.
 * Building a LinkedIn campaign should not be a different skill from building an email
 * one, so both now compose these and only the channel-specific middle differs.
 */

export type LeadInput = {
  email: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  phone_number?: string;
  website?: string;
  job_title?: string;
  linkedin_url?: string;
  custom_fields?: Record<string, string>;
};

/** Which address this channel actually reaches someone on. */
export type Channel = "email" | "linkedin";

/**
 * Identity for a staged lead.
 *
 * Email de-duplicates on the address. LinkedIn cannot: a verified lead may have a
 * profile URL and no email at all, and two people at the same company can share a
 * catch-all. The profile URL is the address on that channel, so it is the key.
 */
export function leadKey(l: LeadInput, channel: Channel): string {
  return channel === "linkedin" ? (l.linkedin_url || l.email || "") : (l.email || "");
}

/** True when this lead is reachable on the given channel. */
export function reachableOn(l: LeadInput, channel: Channel): boolean {
  return channel === "linkedin" ? !!(l.linkedin_url || "").trim() : !!(l.email || "").trim();
}

export function dedupeLeads(rows: LeadInput[], channel: Channel = "email"): LeadInput[] {
  const seen = new Set<string>();
  const out: LeadInput[] = [];
  for (const r of rows) {
    const k = leadKey(r, channel).toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

// ── Chrome ──────────────────────────────────────────────────────────────────

export type WizStepDef<K extends string> = { key: K; label: string };

export function Stepper<K extends string>({ steps, step, done, onJump }: {
  steps: WizStepDef<K>[]; step: K; done: Set<K>; onJump: (k: K) => void;
}) {
  const activeIdx = steps.findIndex((s) => s.key === step);
  return (
    <div className="flex items-center">
      {steps.map((s, i) => {
        const isActive = s.key === step;
        const isDone = done.has(s.key) && !isActive;
        const reachable = isDone || i <= activeIdx;
        return (
          <div key={s.key} className="flex items-center">
            <button
              onClick={() => reachable && onJump(s.key)}
              className={`inline-flex items-center gap-2 ${reachable ? "cursor-pointer" : "cursor-default"}`}
            >
              <span className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                isDone ? "bg-[#6800FF] text-white" : isActive ? "border-2 border-[#6800FF] text-[#6800FF]" : "border-2 border-slate-300 text-slate-400"
              }`}>
                {isDone ? <Check size={11} /> : i + 1}
              </span>
              <span className={`text-[13px] font-semibold ${isActive ? "text-[#6800FF]" : isDone ? "text-slate-700" : "text-slate-400"}`}>{s.label}</span>
            </button>
            {i < steps.length - 1 && <span className="w-10 h-px bg-slate-200 mx-3" />}
          </div>
        );
      })}
    </div>
  );
}

export function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 py-3 flex items-center justify-end gap-3">
      {children}
    </div>
  );
}

export function PrimaryBtn({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold rounded-xl">
      {children}
    </button>
  );
}

export function GhostBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-xl">
      {children}
    </button>
  );
}

// Full-screen picker so the lead table gets the whole viewport — picking 200 leads in a
// 360px-tall inline box was the main complaint about this step.
export function PickerOverlay({ title, subtitle, count, adding, onCancel, onAdd, children }: {
  title: string; subtitle: string; count: number; adding?: boolean;
  onCancel: () => void; onAdd: () => void; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[80] bg-white flex flex-col">
      <header className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-[16px] font-bold text-slate-900 truncate">{title}</h2>
          <p className="text-[12px] text-slate-500 mt-0.5 truncate">{subtitle}</p>
        </div>
        <button onClick={onCancel} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"><X size={18} /></button>
      </header>
      <div className="flex-1 min-h-0 overflow-hidden">{children}</div>
      <footer className="px-6 py-3.5 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
        <span className="text-[13px] text-slate-600">
          <span className="font-bold text-slate-900 tabular-nums">{count.toLocaleString()}</span> selected
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onCancel} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
          <button onClick={onAdd} disabled={count === 0 || adding} className="inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
            {adding ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Add {count > 0 ? count.toLocaleString() : ""} lead{count === 1 ? "" : "s"}
          </button>
        </div>
      </footer>
    </div>
  );
}

export function SourceCard({ icon, title, desc, cta, onClick }: { icon: React.ReactNode; title: string; desc: string; cta: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="group text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-[#6800FF] hover:shadow-sm transition-all">
      <span className="w-10 h-10 rounded-xl bg-[#F0E6FF] text-[#6800FF] inline-flex items-center justify-center">{icon}</span>
      <h3 className="text-[14.5px] font-bold text-slate-900 mt-3">{title}</h3>
      <p className="text-[12px] text-slate-500 mt-1 leading-relaxed">{desc}</p>
      <span className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#6800FF]">{cta} <ChevronRight size={14} className="group-hover:translate-x-0.5 transition-transform" /></span>
    </button>
  );
}

/** One row of a final-review sheet. */
export function ReviewRow({ label, value, warn }: { label: string; value: React.ReactNode; warn?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2.5">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0 w-32">{label}</span>
      <span className="text-right min-w-0">
        <span className="block text-[13px] text-slate-800">{value}</span>
        {warn && <span className="block text-[11px] text-amber-600 mt-0.5">{warn}</span>}
      </span>
    </div>
  );
}

// ── Watchlist picker ────────────────────────────────────────────────────────

type WLItem = { id: string; name: string; count: number };
type WLContactRow = { name: string; firstName: string; lastName: string; title: string; email: string; linkedin: string; accountDomain: string; company: string };

/** Watchlist route: pick a shortlist on the left, tick its contacts on the right. */
export function WatchlistPicker({ projectId, actorEmail, alreadyStaged, channel = "email", onCancel, onAdd }: {
  projectId: string; actorEmail: string; alreadyStaged: Set<string>; channel?: Channel;
  onCancel: () => void; onAdd: (leads: LeadInput[]) => void;
}) {
  const [lists, setLists] = useState<WLItem[] | null>(null);
  const [activeId, setActiveId] = useState("");
  const [contacts, setContacts] = useState<WLContactRow[] | null>(null);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`/api/watchlists?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const j = await r.json();
        const rows: WLItem[] = (j.watchlists || []).map((w: { _id?: string; id?: string; name?: string; count?: number }) => ({ id: String(w._id || w.id || ""), name: w.name || "Untitled", count: Number(w.count) || 0 }));
        setLists(rows);
        if (rows[0]) setActiveId(rows[0].id);
      } catch { setLists([]); }
    })();
  }, [projectId, actorEmail]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    setLoadingContacts(true); setContacts(null);
    (async () => {
      try {
        const r = await fetch(`/api/watchlists/${activeId}/leads?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const j = await r.json();
        if (!cancelled) setContacts(Array.isArray(j.contacts) ? j.contacts : []);
      } catch { if (!cancelled) setContacts([]); } finally { if (!cancelled) setLoadingContacts(false); }
    })();
    return () => { cancelled = true; };
  }, [activeId, actorEmail]);

  const isLi = channel === "linkedin";
  // A contact this channel cannot reach is not a candidate — on LinkedIn that is anyone
  // without a profile URL, however good their email is.
  const reachable = useMemo(() => (contacts || []).filter((c) => (isLi ? c.linkedin : c.email)), [contacts, isLi]);
  const keyOf = (c: WLContactRow) => (isLi ? c.linkedin : c.email);
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    if (!ql) return reachable;
    return reachable.filter((c) => `${c.name} ${c.email} ${c.company} ${c.title}`.toLowerCase().includes(ql));
  }, [reachable, q]);
  const allShown = rows.length > 0 && rows.every((c) => picked.has(keyOf(c)));

  const commit = () => {
    const byKey = new Map(reachable.map((c) => [keyOf(c), c]));
    const leads: LeadInput[] = Array.from(picked).map((k) => {
      const c = byKey.get(k);
      return {
        email: c?.email || "",
        first_name: c?.firstName || "",
        last_name: c?.lastName || "",
        company_name: c?.company || "",
        website: c?.accountDomain || "",
        job_title: c?.title || "",
        linkedin_url: c?.linkedin || "",
      };
    });
    onAdd(leads);
  };

  return (
    <PickerOverlay
      title="Select leads from a watchlist"
      subtitle={isLi
        ? "Pick a shortlist, then choose the contacts with a LinkedIn profile to add"
        : "Pick a shortlist, then choose the contacts to add to this campaign"}
      count={picked.size}
      onCancel={onCancel}
      onAdd={commit}
    >
      <div className="h-full grid grid-cols-[280px_1fr]">
        <div className="border-r border-slate-200 overflow-y-auto p-3 space-y-1.5 bg-slate-50/40">
          {lists === null ? (
            <p className="text-[12.5px] text-slate-400 p-3">Loading watchlists…</p>
          ) : lists.length === 0 ? (
            <p className="text-[12.5px] text-slate-400 p-3">No watchlists yet. Create one in the Watchlist tab.</p>
          ) : lists.map((w) => (
            <button
              key={w.id}
              onClick={() => { setActiveId(w.id); setQ(""); }}
              className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${activeId === w.id ? "border-[#6800FF] bg-[#F0E6FF]/60" : "border-slate-200 bg-white hover:bg-slate-50"}`}
            >
              <div className="flex items-center gap-2">
                <Star size={14} className="text-amber-500 shrink-0" />
                <span className="text-[13px] font-semibold text-slate-800 truncate flex-1">{w.name}</span>
                <span className="text-[10.5px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-full">{w.count}</span>
              </div>
            </button>
          ))}
        </div>

        <div className="flex flex-col min-h-0">
          <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts…" className="w-full pl-8 pr-3 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
            </div>
            <button
              onClick={() => setPicked((prev) => { const n = new Set(prev); if (allShown) for (const c of rows) n.delete(keyOf(c)); else for (const c of rows) n.add(keyOf(c)); return n; })}
              disabled={rows.length === 0}
              className="text-[12px] font-semibold text-[#6800FF] hover:underline disabled:text-slate-300"
            >
              {allShown ? "Clear all" : `Select all ${rows.length.toLocaleString()}`}
            </button>
          </div>
          <div className="flex-1 overflow-auto">
            {loadingContacts ? (
              <p className="text-[12.5px] text-slate-400 p-6 text-center">Loading contacts…</p>
            ) : rows.length === 0 ? (
              <p className="text-[12.5px] text-slate-400 p-6 text-center">
                {contacts === null
                  ? "Pick a watchlist to see its contacts."
                  : isLi ? "No contacts with a LinkedIn profile in this watchlist." : "No contacts with an email address in this watchlist."}
              </p>
            ) : (
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 z-10"><tr>
                  <th className="w-10 px-3 py-2.5" />
                  <th className="text-left px-4 py-2.5">Name</th>
                  <th className="text-left px-4 py-2.5">Title</th>
                  <th className="text-left px-4 py-2.5">Company</th>
                  <th className="text-left px-4 py-2.5">{isLi ? "LinkedIn" : "Email"}</th>
                </tr></thead>
                <tbody>
                  {rows.map((c) => {
                    const k = keyOf(c);
                    const on = picked.has(k);
                    const already = alreadyStaged.has(k);
                    return (
                      <tr key={k} onClick={() => setPicked((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; })} className={`border-t border-slate-50 cursor-pointer ${on ? "bg-[#F0E6FF]/50" : "hover:bg-slate-50"}`}>
                        <td className="w-10 px-3 py-2 text-center"><input type="checkbox" readOnly checked={on} className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]" /></td>
                        <td className="px-4 py-2 font-semibold text-slate-800">
                          {c.name || "—"}
                          {already && <span className="ml-2 text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">already added</span>}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{c.title || "—"}</td>
                        <td className="px-4 py-2 text-slate-600">{c.company || "—"}</td>
                        <td className="px-4 py-2 text-[#6800FF] truncate max-w-[280px]">{k}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </PickerOverlay>
  );
}

// ── Verified Database picker ────────────────────────────────────────────────

const ClientLeadsPicker = dynamic(() => import("@/components/client/client-leads"), { ssr: false });

/** The Verified Database route, in the same full-screen frame as the watchlist one. */
export function VerifiedPicker({ projectId, actorEmail, channel = "email", selectedKeys, pending, onPending, onCancel, onAdd }: {
  projectId: string; actorEmail: string; channel?: Channel;
  selectedKeys: string[]; pending: LeadInput[];
  onPending: (rows: LeadInput[]) => void; onCancel: () => void; onAdd: () => void;
}) {
  const isLi = channel === "linkedin";
  return (
    <PickerOverlay
      title="Select from the Verified Database"
      subtitle={isLi
        ? "Every verified lead for this client — only those with a LinkedIn profile can be reached"
        : "Every verified lead for this client — tick the ones this campaign should reach"}
      count={pending.filter((l) => reachableOn(l, channel)).length}
      onCancel={onCancel}
      onAdd={onAdd}
    >
      <ClientLeadsPicker
        projectId={projectId}
        clientName=""
        actorEmail={actorEmail}
        verifiedOnly
        hideStats
        isAdmin
        pickMode={{ onStage: onPending, selectedEmails: selectedKeys, label: "Add to campaign", fill: true, ...(isLi ? { channel: "linkedin" as const } : {}) }}
      />
    </PickerOverlay>
  );
}

// ── Selected-leads table ────────────────────────────────────────────────────

/** The "Selected leads" panel that both wizards show under their source cards. */
export function SelectedLeads({ leads, channel = "email", sourceByKey, alreadyKeys, onRemove, onClear }: {
  leads: LeadInput[]; channel?: Channel;
  sourceByKey: Record<string, "verified" | "watchlist">;
  alreadyKeys?: Set<string>;
  onRemove: (key: string) => void;
  onClear: () => void;
}) {
  const [q, setQ] = useState("");
  const isLi = channel === "linkedin";
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    if (!ql) return leads;
    return leads.filter((l) => `${l.first_name || ""} ${l.last_name || ""} ${l.email} ${l.company_name || ""} ${l.job_title || ""}`.toLowerCase().includes(ql));
  }, [leads, q]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <h3 className="text-[14px] font-bold text-slate-900">Selected leads</h3>
          <span className="text-[11px] font-bold text-white bg-[#6800FF] px-2 py-0.5 rounded-full tabular-nums">{leads.length.toLocaleString()}</span>
        </div>
        {leads.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search selected…" className="w-56 pl-8 pr-3 py-1.5 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
            </div>
            <button onClick={onClear} className="text-[12px] font-semibold text-slate-500 hover:text-rose-600">Clear all</button>
          </div>
        )}
      </div>
      {leads.length === 0 ? (
        <div className="px-5 py-14 text-center">
          <span className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 inline-flex items-center justify-center"><Users size={19} /></span>
          <p className="text-[13px] font-semibold text-slate-700 mt-3">No leads selected yet</p>
          <p className="text-[12px] text-slate-400 mt-1">Pick a source above to choose who this campaign goes to.</p>
        </div>
      ) : (
        <div className="max-h-[42vh] overflow-auto">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 z-10"><tr>
              <th className="text-left px-5 py-2.5">Name</th>
              <th className="text-left px-4 py-2.5">Title</th>
              <th className="text-left px-4 py-2.5">Company</th>
              <th className="text-left px-4 py-2.5">{isLi ? "LinkedIn" : "Email"}</th>
              <th className="text-left px-4 py-2.5 w-28">Source</th>
              <th className="w-10 px-3 py-2.5" />
            </tr></thead>
            <tbody>
              {shown.map((l) => {
                const k = leadKey(l, channel);
                const name = [l.first_name, l.last_name].filter(Boolean).join(" ");
                const src = sourceByKey[k];
                return (
                  <tr key={k} className="border-t border-slate-50 hover:bg-slate-50/70">
                    <td className="px-5 py-2 font-semibold text-slate-800">
                      {name || "—"}
                      {alreadyKeys?.has(k) && <span className="ml-2 text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">already added</span>}
                    </td>
                    <td className="px-4 py-2 text-slate-600">{l.job_title || "—"}</td>
                    <td className="px-4 py-2 text-slate-600">{l.company_name || "—"}</td>
                    <td className="px-4 py-2 text-[#6800FF] truncate max-w-[280px]">{k || "—"}</td>
                    <td className="px-4 py-2 text-slate-400 text-[11.5px]">{src === "watchlist" ? "Watchlist" : src === "verified" ? "Verified DB" : "—"}</td>
                    <td className="px-3 py-2 text-center">
                      <button onClick={() => onRemove(k)} title="Remove from this campaign" className="text-slate-300 hover:text-rose-600"><Trash2 size={13} /></button>
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-[12.5px] text-slate-400">No selected leads match your search.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
