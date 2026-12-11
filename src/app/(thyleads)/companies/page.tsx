"use client";

import { useCallback, useEffect, useState } from "react";
import { reloadIntoWorkspace } from "@/lib/workspace-switch";
import { Building2, Loader2, LogIn, LogOut, Users, FolderKanban, ShieldAlert, Trash2, AlertTriangle } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import CompanyMembersDrawer from "@/components/thyleads/company-members-drawer";
import CompanyCredits, { type CompanyWallet } from "@/components/thyleads/company-credits";
import CompanyModulesCard from "@/components/thyleads/company-modules";
import CompanyDialerCard from "@/components/thyleads/company-dialer";
import type { CompanyModules } from "@/lib/enterprise/modules";


type Company = {
  companyId: string;
  name: string;
  domain: string;
  logoUrl: string;
  seats: number;
  members: number;
  projects: number;
  admin: { name: string; email: string } | null;
  lastLoginAt: string | null;
  createdAt: string | null;
};

function Mark({ name, logoUrl }: { name: string; logoUrl?: string }) {
  const [failed, setFailed] = useState(false);
  if (!logoUrl || failed) {
    return <span className="w-9 h-9 rounded-xl bg-[#8B2E3A]/10 text-[#8B2E3A] grid place-items-center text-[13px] font-bold shrink-0">{(name || "?").slice(0, 1).toUpperCase()}</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logoUrl} alt="" onError={() => setFailed(true)} className="w-9 h-9 rounded-xl object-contain bg-slate-50 border border-slate-100 shrink-0" />;
}

export default function CompaniesPage() {
  const { user } = useAuth();
  const [deleting, setDeleting] = useState<Company | null>(null);
  const [confirmName, setConfirmName] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteErr, setDeleteErr] = useState("");

  async function confirmDelete() {
    if (!deleting || !user?.email) return;
    setDeleteBusy(true); setDeleteErr("");
    try {
      const res = await fetch("/api/admin/companies/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, companyId: deleting.companyId, confirmName }),
      });
      const j = await res.json();
      if (!res.ok) { setDeleteErr(j.error || "Couldn't delete this company"); return; }
      setDeleting(null); setConfirmName("");
      await load();
    } catch { setDeleteErr("Network error"); } finally { setDeleteBusy(false); }
  }

  const [openCompany, setOpenCompany] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("company") || "";
  });
  const [rows, setRows] = useState<Company[]>([]);
  const [acting, setActing] = useState<{ companyId: string; until: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [wallets, setWallets] = useState<Record<string, CompanyWallet>>({});
  const [modules, setModules] = useState<Record<string, CompanyModules>>({});

  const load = useCallback(async () => {
    if (!user?.email) return;
    fetch(`/api/admin/credits?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { companies?: CompanyWallet[] } | null) => { if (j?.companies) setWallets(Object.fromEntries(j.companies.map((w) => [w.companyId, w]))); })
      .catch(() => undefined);
    if (user.role === "superadmin") {
      fetch(`/api/admin/company-modules?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { modules?: Record<string, CompanyModules> } | null) => { if (j?.modules) setModules(j.modules); })
        .catch(() => undefined);
    }
    try {
      const res = await fetch(`/api/admin/companies?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load"); return; }
      setRows(json.companies || []);
      setActing(json.acting || null);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setLoading(false); }
  }, [user?.email, user?.role]);

  useEffect(() => { void load(); }, [load]);

  async function enter(companyId: string) {
    setBusy(companyId);
    try {
      await fetch("/api/admin/companies", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user?.email || "", companyId }),
      });
      await reloadIntoWorkspace(user?.email || "", "/");
    } finally { setBusy(""); }
  }

  async function leave() {
    setBusy("leave");
    try {
      await fetch(`/api/admin/companies?actor=${encodeURIComponent(user?.email || "")}`, { method: "DELETE" });
      await reloadIntoWorkspace(user?.email || "", "/companies");
    } finally { setBusy(""); }
  }

  if (loading) return <div className="p-8 flex items-center gap-2 text-slate-400 text-sm"><Loader2 size={14} className="animate-spin" /> Loading companies…</div>;
  if (error) return <div className="m-6 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>;

  return (
    <div className="p-6 space-y-5 max-w-[1200px]">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center"><Building2 size={18} /></span>
        <div>
          <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">Enterprise Companies</h1>
          <p className="text-[12px] text-slate-500">Companies running their own outbound. Their data never appears in your dashboard — open a workspace to work inside one.</p>
        </div>
      </div>

      {acting && (
        <div className="rounded-xl border border-[#8B2E3A]/30 bg-[#8B2E3A]/8 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-[13px]">
            <ShieldAlert size={15} className="text-[#8B2E3A]" />
            <span className="text-slate-800">
              You are working inside <b>{rows.find((r) => r.companyId === acting.companyId)?.name || acting.companyId}</b> with full control.
              <span className="text-slate-500"> Ends {new Date(acting.until).toLocaleTimeString()}.</span>
            </span>
          </div>
          <button onClick={() => void leave()} disabled={!!busy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[12.5px] font-semibold rounded-lg disabled:opacity-50">
            {busy === "leave" ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />} Exit workspace
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl px-5 py-12 text-center text-[13px] text-slate-400">
          No enterprise companies yet. They appear here as soon as one signs up.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((c) => {
            const inside = acting?.companyId === c.companyId;
            return (
              <div key={c.companyId} className={`rounded-2xl border bg-white p-4 ${inside ? "border-[#8B2E3A]/40 ring-2 ring-[#8B2E3A]/10" : "border-slate-200"}`}>
                <div className="flex items-start gap-3">
                  <Mark name={c.name} logoUrl={c.logoUrl} />
                  <button onClick={() => setOpenCompany(c.companyId)} className="min-w-0 flex-1 text-left group/c" title="View this company's members">
                    <p className="text-[14.5px] font-bold text-slate-900 truncate group-hover/c:text-[#8B2E3A]">{c.name}</p>
                    <p className="text-[11.5px] text-slate-400 truncate">{c.domain || "—"}</p>
                  </button>
                  <button onClick={() => void enter(c.companyId)} disabled={!!busy || inside}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50 shrink-0">
                    {busy === c.companyId ? <Loader2 size={12} className="animate-spin" /> : <LogIn size={12} />}
                    {inside ? "Inside" : "Open workspace"}
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  {[
                    { icon: Users, label: "Members", value: `${c.members}${c.seats ? ` / ${c.seats}` : ""}` },
                    { icon: FolderKanban, label: "SDR rows", value: c.projects },
                    { icon: Building2, label: "Admin", value: c.admin?.name || "—" },
                  ].map((s) => (
                    <div key={s.label} className="rounded-lg bg-slate-50/70 px-2.5 py-2 min-w-0">
                      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1"><s.icon size={10} /> {s.label}</p>
                      <p className="text-[13px] font-semibold text-slate-800 truncate">{s.value}</p>
                    </div>
                  ))}
                </div>

                <CompanyCredits key={`${c.companyId}-${wallets[c.companyId]?.monthlyAllowance ?? ""}`} actor={user?.email || ""} wallet={wallets[c.companyId]}
                  onSaved={(w) => setWallets((prev) => ({ ...prev, [c.companyId]: w }))} />

                <CompanyModulesCard actor={user?.email || ""} companyId={c.companyId} value={modules[c.companyId]}
                  onSaved={(m) => setModules((prev) => ({ ...prev, [c.companyId]: m }))} />

                {user?.role === "superadmin" && modules[c.companyId]?.dialer && <CompanyDialerCard actor={user.email} companyId={c.companyId} />}

                <div className="mt-3 flex items-center gap-2">
                  <button onClick={() => setOpenCompany(c.companyId)} className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] rounded-lg">
                    <Users size={13} /> View members
                  </button>
                  <button
                    onClick={() => { setDeleting(c); setConfirmName(""); setDeleteErr(""); }}
                    disabled={inside}
                    title={inside ? "Exit this workspace before deleting it" : "Delete this company"}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-40"
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {deleting && (
        <>
          <div className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-sm" onClick={() => !deleteBusy && setDeleting(null)} />
          <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 grid place-items-center shrink-0"><Trash2 size={18} /></span>
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-bold text-slate-900">Delete {deleting.name}?</h3>
                <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">
                  This removes the company, its <b>{deleting.members}</b> member{deleting.members === 1 ? "" : "s"} and
                  {" "}<b>{deleting.projects}</b> SDR workspace{deleting.projects === 1 ? "" : "s"}, along with every
                  account, lead, campaign, meeting and inbox thread under them.
                </p>
                <p className="text-[12.5px] font-semibold text-red-600 mt-2">This cannot be undone.</p>
              </div>
            </div>

            <label className="block text-[12px] font-medium text-slate-700 mt-4 mb-1.5">
              Type <span className="font-mono font-bold text-slate-900">{deleting.name}</span> to confirm
            </label>
            <input
              value={confirmName}
              onChange={(e) => { setConfirmName(e.target.value); setDeleteErr(""); }}
              autoFocus
              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-[13.5px] focus:outline-none focus:ring-2 focus:ring-red-100 focus:border-red-300"
            />
            {deleteErr && (
              <p className="mt-2 inline-flex items-start gap-1.5 text-[12.5px] text-red-600">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" /> {deleteErr}
              </p>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button onClick={() => setDeleting(null)} disabled={deleteBusy} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
                Keep it
              </button>
              <button
                onClick={() => void confirmDelete()}
                disabled={deleteBusy || confirmName.trim().toLowerCase() !== deleting.name.trim().toLowerCase()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-40"
              >
                {deleteBusy && <Loader2 size={13} className="animate-spin" />} Delete company
              </button>
            </div>
          </div>
        </>
      )}

      {openCompany && user?.email && (
        <CompanyMembersDrawer
          actorEmail={user.email}
          companyId={openCompany}
          canManage={user.role === "superadmin"}
          onClose={() => setOpenCompany("")}
          onChanged={() => void load()}
          onModulesSaved={(m) => setModules((prev) => ({ ...prev, [openCompany]: m }))}
        />
      )}
    </div>
  );
}
