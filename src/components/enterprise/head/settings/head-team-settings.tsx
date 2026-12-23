"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Clock, Download, MoreHorizontal, Plus, RefreshCw, Trash2, User, UserCheck, Users, X } from "lucide-react";
import { Avatar, Badge, Button, Card, Page, PageHeader, Pagination, SearchBox, SelectPill, cx, type Tone } from "@/components/enterprise/head/kit";
import { StatTile } from "@/components/enterprise/head/dialer/stat-tile";
import { useAuth } from "@/lib/auth-context";
import { DEMO_TEAM_MEMBERS } from "@/lib/enterprise/head-demo-ops";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import FloatingMenu from "@/components/floating-menu";
import MonthlyTargets from "./monthly-targets";
import CreditsPanel from "./credits-panel";

type Member = {
  id: string; name: string; email: string; role: string; status: string; verified: boolean;
  accountType?: string; entRole?: string; rosterOnly?: boolean; region?: string; reportsTo?: string; reportsToAes?: string[]; demo?: boolean;
};
type Pending = { id: string; name: string; email: string; createdAt?: string };

const ROLE_LABEL: Record<string, string> = { ent_admin: "Head of SDR", sdr: "SDR", ae: "Account Executive", revops: "RevOps" };
const ROLE_TONE: Record<string, Tone> = { ent_admin: "purple", sdr: "blue", ae: "green", revops: "slate" };
const PER_PAGE = 8;

const FOOTPRINT_LABELS: Array<[string, string]> = [
  ["projects", "projects they manage"], ["pods", "pods"], ["meetings", "meetings they own"],
  ["masterMeetings", "master meetings they own"], ["reports", "direct reports"],
  ["templates", "templates and folders"], ["watchlists", "watchlists"], ["campaigns", "campaigns"],
  ["scheduledSends", "scheduled emails"], ["signatures", "signatures"], ["mailboxes", "mailboxes"],
  ["dialerCalls", "dialer calls"], ["dialerGrants", "dialer access grants (revoked, not transferred)"],
];

function statusOf(m: Member): "Active" | "Invited" | "Rejected" {
  if (m.status === "rejected") return "Rejected";
  return m.verified || m.status === "Active" ? "Active" : "Invited";
}

function Overlay({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/40" onClick={onClose} />
      <div className="fixed z-[81] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-w-lg max-h-[85vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </>
  );
}

function AePicker({ options, value, onChange }: { options: Member[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const shown = options.filter((a) => `${a.name} ${a.email} ${a.region || ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (email: string) => onChange(value.includes(email) ? value.filter((e) => e !== email) : [...value, email]);
  return (
    <div>
      {options.length > 6 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search account executives"
          className="mb-2 w-full h-9 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:border-[#8B2E3A]" />
      )}
      <ul className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
        {shown.map((a) => {
          const on = value.includes(a.email.toLowerCase());
          return (
            <li key={a.id}>
              <button type="button" onClick={() => toggle(a.email.toLowerCase())} className={cx("w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50", on && "bg-[#FBF2F4]")}>
                <span className={cx("w-4 h-4 rounded border grid place-items-center shrink-0", on ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "border-slate-300")}>{on && <Check size={11} strokeWidth={3} />}</span>
                <Avatar name={a.name || a.email} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-slate-800 truncate">{a.name || a.email}</span>
                  <span className="block text-[11.5px] text-slate-500 truncate">{a.email}{a.region ? ` · ${a.region}` : ""}</span>
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-4 text-center text-[12.5px] text-slate-400">No account executives match.</li>}
      </ul>
      <p className={cx("mt-2 text-[12px]", value.length === 0 ? "text-amber-700" : "text-slate-500")}>
        {value.length === 0 ? "Select at least one account executive." : `${value.length} selected`}
      </p>
    </div>
  );
}

function CellDropdown({ label, disabled, title, children }: { label: ReactNode; disabled?: boolean; title?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  if (disabled) return <>{label}</>;
  return (
    <span className="relative inline-block max-w-full">
      <button type="button" onClick={() => setOpen((o) => !o)} title={title} aria-expanded={open}
        className="group inline-flex max-w-full items-center gap-1 rounded-lg pr-1 text-left hover:bg-slate-100">
        {label}<ChevronDown size={13} className="shrink-0 text-slate-400 group-hover:text-slate-600" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <FloatingMenu onClose={() => setOpen(false)} className="z-40 min-w-[210px] max-w-[280px] bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
            {children(() => setOpen(false))}
          </FloatingMenu>
        </>
      )}
    </span>
  );
}

function MenuOption({ on, onClick, children }: { on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx("flex w-full items-center gap-2 px-3.5 py-2 text-[13px] hover:bg-slate-50", on ? "font-semibold text-[var(--select)]" : "text-slate-700")}>
      <span className="flex-1 min-w-0 truncate">{children}</span>{on && <Check size={13} className="shrink-0" />}
    </button>
  );
}

function NewTerritory({ onAdd }: { onAdd: (v: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onAdd(v.trim()); }} className="flex items-center gap-1.5 border-t border-slate-100 px-2.5 pt-2 pb-1.5 mt-1">
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="New territory" className="h-8 flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 text-[12.5px] focus:outline-none focus:border-[#8B2E3A]" />
      <button type="submit" disabled={!v.trim()} className="h-8 px-2.5 rounded-lg bg-[#8B2E3A] text-white text-[12px] font-semibold disabled:opacity-50">Add</button>
    </form>
  );
}

export default function HeadTeamSettings({ actorEmail }: { actorEmail: string }) {
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("All Roles");
  const [membersOpen, setMembersOpen] = useState(true);
  const [territory, setTerritory] = useState("All Territories");
  const [status, setStatus] = useState("All Statuses");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState("");
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [invite, setInvite] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "sdr" as "sdr" | "ae", region: "", aes: [] as string[] });
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteErr, setInviteErr] = useState("");
  const [aeEdit, setAeEdit] = useState<{ member: Member; aes: string[] } | null>(null);
  const [missingOnly, setMissingOnly] = useState(false);
  const [handover, setHandover] = useState<{ member: Member; footprint: Record<string, number>; toId: string; keepMeetings: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Member | null>(null);

  const flash = (kind: "ok" | "err", text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const load = useCallback(async () => {
    try {
      const [u, a] = await Promise.all([
        fetch(`/api/users?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
        fetch(`/api/auth/approvals?requester=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
      ]);
      const uj = await u.json().catch(() => ({}));
      const aj = await a.json().catch(() => ({}));
      const list: Member[] = u.ok ? (uj.users || []).filter((m: Member) => m.accountType === "enterprise" && !m.rosterOnly) : [];
      setMembers(list);
      setPending(a.ok ? aj.pending || [] : []);
    } catch { setMembers([]); }
  }, [actorEmail]);
  useEffect(() => { void load(); }, [load]);

  const live = (members || []).length > 0 || !isDemoCompanyUser(user);
  const rows: Member[] = useMemo(() => live ? members || [] : DEMO_TEAM_MEMBERS.map((d) => ({
    id: d.id, name: d.name, email: d.email, role: "pod", status: d.status, verified: d.status === "Active",
    accountType: "enterprise", entRole: d.entRole, region: d.region, reportsTo: d.reportsTo, demo: true,
  })), [live, members]);

  const byEmail = useMemo(() => new Map(rows.map((m) => [m.email.toLowerCase(), m])), [rows]);
  const head = rows.find((m) => m.entRole === "ent_admin");
  const aeOptions = useMemo(() => rows.filter((m) => m.entRole === "ae" && !m.demo), [rows]);
  const aesOf = (m: Member): string[] => (m.reportsToAes || []).map((e) => e.toLowerCase());
  const needsAe = (m: Member): boolean => !m.demo && (m.entRole || "sdr") === "sdr" && aesOf(m).length === 0;
  const sdrsUnder = (ae: Member): Member[] => rows.filter((m) => (m.entRole || "sdr") === "sdr" && aesOf(m).includes(ae.email.toLowerCase()));
  const reportsToName = (m: Member): string => {
    if (m.demo) return m.reportsTo || "";
    if (m.entRole === "ent_admin") return "";
    if (m.entRole === "ae") return head?.name || user?.name || "Head of SDR";
    return aesOf(m).map((e) => byEmail.get(e)?.name || e).join(", ");
  };
  const missingCount = rows.filter(needsAe).length;

  const territories = useMemo(() => Array.from(new Set(rows.map((m) => m.region || "All"))).sort(), [rows]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((m) => {
      if (role !== "All Roles" && (ROLE_LABEL[m.entRole || "sdr"] || "SDR") !== role) return false;
      if (territory !== "All Territories" && (m.region || "All") !== territory) return false;
      if (status !== "All Statuses" && statusOf(m) !== status) return false;
      if (missingOnly && !needsAe(m)) return false;
      if (s && !`${m.name} ${m.email} ${ROLE_LABEL[m.entRole || "sdr"]}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [rows, q, role, territory, status, missingOnly]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const pageRows = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const count = (fn: (m: Member) => boolean) => rows.filter(fn).length;

  async function patch(m: Member, body: Record<string, unknown>, ok: string) {
    if (m.demo) return;
    setBusy(m.id);
    try {
      const r = await fetch("/api/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, id: m.id, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) flash("err", j.error || "Couldn't save this change. Try again.");
      else { flash("ok", ok); setMembers((prev) => (prev || []).map((x) => (x.id === m.id ? { ...x, ...body } as Member : x))); }
    } catch { flash("err", "Couldn't connect. Try again."); } finally { setBusy(""); }
  }

  async function sendInvite(again?: Member) {
    const payload = again
      ? { actor: actorEmail, name: again.name, email: again.email, role: again.entRole === "ae" ? "ae" : "sdr", region: again.region || "" }
      : { actor: actorEmail, name: form.name.trim(), email: form.email.trim().toLowerCase(), role: form.role, region: form.region.trim(), aes: form.role === "sdr" ? form.aes : [] };
    if (!payload.name || !payload.email) { setInviteErr("Enter a name and email address."); return; }
    if (!again && form.role === "sdr" && aeOptions.length > 0 && form.aes.length === 0) { setInviteErr("Select at least one account executive for this SDR to report to."); return; }
    if (again) setBusy(again.id); else setInviteBusy(true);
    setInviteErr("");
    try {
      const r = await fetch("/api/enterprise/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (again) flash("err", j.error || "Couldn't resend the invite. Try again."); else setInviteErr(j.error || "Couldn't send the invite. Try again."); return; }
      flash("ok", again ? `Invite resent to ${again.email}.` : `Invite sent to ${payload.email}.`);
      if (!again) { setInvite(false); setForm({ name: "", email: "", role: "sdr", region: "", aes: [] }); }
      void load();
    } catch { if (again) flash("err", "Couldn't connect. Try again."); else setInviteErr("Couldn't connect. Try again."); }
    finally { setBusy(""); setInviteBusy(false); }
  }

  async function decide(p: Pending, action: "approve" | "reject") {
    setBusy(p.id);
    try {
      const r = await fetch("/api/auth/approvals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requester: actorEmail, email: p.email, action }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) flash("err", j.error || `Couldn't ${action} this request. Try again.`);
      else { setPending((prev) => prev.filter((x) => x.id !== p.id)); void load(); }
    } finally { setBusy(""); }
  }

  async function remove(m: Member, transfer?: { toId: string; keepMeetings: boolean }) {
    if (m.demo) return;
    setBusy(m.id);
    try {
      const url = `/api/users?actor=${encodeURIComponent(actorEmail)}&id=${encodeURIComponent(m.id)}${transfer ? `&transferTo=${encodeURIComponent(transfer.toId)}${transfer.keepMeetings ? "&keepMeetings=1" : ""}` : ""}`;
      const r = await fetch(url, { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.needsHandover) { setConfirmDelete(null); setHandover({ member: m, footprint: j.footprint || {}, toId: "", keepMeetings: false }); return; }
      if (!r.ok) { flash("err", j.error || "Couldn't remove this member. Try again."); return; }
      setMembers((prev) => (prev || []).filter((x) => x.id !== m.id));
      setHandover(null); setConfirmDelete(null);
      flash("ok", `${m.name || m.email} was removed.`);
    } catch { flash("err", "Couldn't connect. Try again."); } finally { setBusy(""); }
  }

  function exportCsv() {
    const headRow = ["Name", "Email", "Role", "Territory / Region", "Reports To", "Status"];
    const body = filtered.map((m) => [m.name, m.email, ROLE_LABEL[m.entRole || "sdr"], m.region || "All", reportsToName(m) || "—", statusOf(m)]);
    const csv = [headRow, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "team.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  async function saveAes() {
    if (!aeEdit || aeEdit.aes.length === 0) return;
    const m = aeEdit.member;
    const names = aeEdit.aes.map((e) => byEmail.get(e)?.name || e);
    await patch(m, { reportsToAes: aeEdit.aes }, `${m.name || m.email} now reports to ${names.join(", ")}`);
    setAeEdit(null);
  }

  return (
    <Page>
      <PageHeader icon={Users} title="Team settings" subtitle="Manage members, roles and territories, and control access."
        right={<Button variant="primary" icon={Plus} onClick={() => { setInviteErr(""); setInvite(true); }}>Invite member</Button>} />

      {toast && (
        <div className={cx("fixed bottom-6 right-6 z-[90] rounded-xl px-4 py-3 text-[13.5px] shadow-lg border", toast.kind === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-700")}>{toast.text}</div>
      )}

      <div className="grid grid-cols-1 @min-[420px]:grid-cols-2 @min-[1060px]:grid-cols-5 gap-4 mb-5">
        <StatTile icon={Users} tone="orange" label="Total members" value={rows.length} />
        <StatTile icon={Users} tone="purple" label="SDRs" value={count((m) => (m.entRole || "sdr") === "sdr")} onClick={() => { setRole("SDR"); setPage(1); }} active={role === "SDR"} />
        <StatTile icon={UserCheck} tone="green" label="Account executives" value={count((m) => m.entRole === "ae")} onClick={() => { setRole("Account Executive"); setPage(1); }} active={role === "Account Executive"} />
        <StatTile icon={User} tone="slate" label="Other roles" value={count((m) => m.entRole === "ent_admin" || m.entRole === "revops")} />
        <StatTile icon={Clock} tone="blue" label="Pending invitations" value={count((m) => statusOf(m) === "Invited")} onClick={() => { setStatus("Invited"); setPage(1); }} active={status === "Invited"} />
      </div>

      <Card className="mb-5" bodyClassName="px-0 pb-0 pt-0">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-100">
          <Users size={17} className="text-slate-600" />
          <h3 className="text-[15px] font-bold text-slate-900">Pending access requests</h3>
          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[12px] font-semibold text-slate-600">{pending.length}</span>
        </div>
        {pending.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">No pending requests. New sign-ups appear here for your approval.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pending.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                <Avatar name={p.name || p.email} size={32} />
                <div className="flex-1 min-w-0"><p className="text-[13.5px] font-semibold text-slate-800">{p.name || p.email}</p><p className="text-[12px] text-slate-500">{p.email}</p></div>
                <Button variant="outline" icon={X} onClick={() => void decide(p, "reject")}>Reject</Button>
                <Button variant="primary" icon={Check} onClick={() => void decide(p, "approve")}>Approve</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <MonthlyTargets actorEmail={actorEmail} />

      <CreditsPanel actorEmail={actorEmail} />

      {missingCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <AlertTriangle size={17} className="text-amber-600 shrink-0" />
          <p className="flex-1 min-w-[220px] text-[13.5px] text-amber-900">
            <b>{missingCount} SDR{missingCount === 1 ? "" : "s"}</b> {missingCount === 1 ? "doesn't" : "don't"} report to an account executive. Every SDR needs at least one.
          </p>
          {aeOptions.length === 0
            ? <span className="text-[12.5px] text-amber-800">Invite an account executive first.</span>
            : <Button onClick={() => { setMissingOnly((v) => !v); setPage(1); }}>{missingOnly ? "Show all" : "Show SDRs"}</Button>}
        </div>
      )}

      <Card>
        <button type="button" onClick={() => setMembersOpen((o) => !o)} aria-expanded={membersOpen}
          className={cx("flex w-full items-center gap-2.5 text-left", membersOpen && "mb-4")}>
          <ChevronRight size={17} className={cx("text-slate-400 transition-transform", membersOpen && "rotate-90")} />
          <Users size={17} className="text-slate-600" />
          <h3 className="text-[15px] font-bold text-slate-900">Team members</h3>
          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[12px] font-semibold text-slate-600">{rows.length}</span>
        </button>
        {membersOpen && (<>
        <div className="flex items-center gap-2.5 flex-wrap mb-3">
          <SearchBox placeholder="Search by name, email or role…" value={q} onChange={(v) => { setQ(v); setPage(1); }} className="w-[420px] max-w-full" />
          <SelectPill value={role} options={["All Roles", "Head of SDR", "SDR", "Account Executive", "RevOps"]} onChange={(v) => { setRole(v); setPage(1); }} width={170} />
          <SelectPill value={territory} options={["All Territories", ...territories]} onChange={(v) => { setTerritory(v); setPage(1); }} width={170} />
          <SelectPill value={status} options={["All Statuses", "Active", "Invited"]} onChange={(v) => { setStatus(v); setPage(1); }} width={150} />
          <div className="ml-auto flex items-center gap-2">
            <Button icon={Download} onClick={exportCsv}>Export</Button>
            <Button icon={RefreshCw} onClick={() => void load()}>Refresh</Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2.5 w-8"><SelectBox noun="members" rows={pageRows} total={filtered.length} all={filtered} isPicked={(r) => selected.has(r.id)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.id); return n; })} onClear={() => setSelected(new Set())} /></th>
                <th className="px-3 py-2.5">Name</th><th className="px-3 py-2.5">Email</th><th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Territory / Region</th><th className="px-3 py-2.5">Reports to</th><th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 && <tr><td colSpan={8} className="px-3 py-10 text-center text-slate-400">No members match these filters.</td></tr>}
              {pageRows.map((m) => {
                const st = statusOf(m);
                const isMe = m.email.toLowerCase() === (user?.email || "").toLowerCase();
                const r = m.entRole || "sdr";
                return (
                  <tr key={m.id} className={cx("hover:bg-slate-50/60", busy === m.id && "opacity-50")}>
                    <td className="px-3 py-3"><input type="checkbox" checked={selected.has(m.id)} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })} /></td>
                    <td className="px-3 py-3"><span className="inline-flex items-center gap-3"><Avatar name={m.name || m.email} size={38} /><span className="text-[14px] font-medium text-slate-800">{m.name || m.email}</span></span></td>
                    <td className="px-3 py-3 text-slate-600">{m.email}</td>
                    <td className="px-3 py-3">
                      <CellDropdown disabled={!!m.demo || isMe} title="Change role" label={<Badge tone={ROLE_TONE[r] || "slate"}>{ROLE_LABEL[r] || "SDR"}</Badge>}>
                        {(close) => (["ent_admin", "sdr", "ae"] as const).map((k) => (
                          <MenuOption key={k} on={r === k} onClick={() => { close(); if (r !== k) void patch(m, { entRole: k }, `${m.name || m.email} is now ${k === "ae" ? "an Account Executive" : k === "sdr" ? "an SDR" : "Head of SDR"}`); }}>{ROLE_LABEL[k]}</MenuOption>
                        ))}
                      </CellDropdown>
                    </td>
                    <td className="px-3 py-3">
                      <CellDropdown disabled={!!m.demo} title="Change territory" label={<span className="px-2.5 py-1 rounded-md bg-slate-100 text-[12.5px] text-slate-700">{m.region || "All"}</span>}>
                        {(close) => (
                          <>
                            {Array.from(new Set(["All", ...territories])).map((t) => (
                              <MenuOption key={t} on={(m.region || "All") === t} onClick={() => { close(); if ((m.region || "All") !== t) void patch(m, { region: t === "All" ? "" : t }, `${m.name || m.email} now covers ${t}`); }}>{t}</MenuOption>
                            ))}
                            <NewTerritory onAdd={(t) => { close(); void patch(m, { region: t }, `${m.name || m.email} now covers ${t}`); }} />
                          </>
                        )}
                      </CellDropdown>
                    </td>
                    <td className="px-3 py-3 text-slate-600 max-w-[280px]">
                      {!m.demo && r === "sdr" ? (
                        aesOf(m).length > 0 ? (
                          <CellDropdown title="Change reporting AEs" label={
                            <span className="flex flex-wrap gap-1">
                              {aesOf(m).slice(0, 2).map((e) => (
                                <span key={e} className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[12px] text-emerald-800">{byEmail.get(e)?.name || e}</span>
                              ))}
                              {aesOf(m).length > 2 && <span className="px-1.5 py-0.5 text-[12px] text-slate-500">+{aesOf(m).length - 2}</span>}
                            </span>
                          }>
                            {() => aeOptions.map((a) => {
                              const cur = aesOf(m);
                              const on = cur.includes(a.email);
                              return (
                                <MenuOption key={a.email} on={on} onClick={() => {
                                  const next = on ? cur.filter((x) => x !== a.email) : [...cur, a.email];
                                  if (next.length === 0) { flash("err", "Every SDR needs at least one account executive."); return; }
                                  void patch(m, { reportsToAes: next }, `${m.name || m.email} now reports to ${next.map((e) => byEmail.get(e)?.name || e).join(", ")}`);
                                }}>{a.name || a.email}{a.region ? <span className="text-slate-400"> · {a.region}</span> : null}</MenuOption>
                              );
                            })}
                          </CellDropdown>
                        ) : aeOptions.length > 0 ? (
                          <button type="button" onClick={() => setAeEdit({ member: m, aes: [] })} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-amber-300 bg-amber-50 text-[12px] font-semibold text-amber-800 hover:bg-amber-100">
                            <AlertTriangle size={12} /> Assign AE
                          </button>
                        ) : <span className="text-[12px] text-amber-700">No AEs yet</span>
                      ) : (
                        <>
                          <span>{reportsToName(m) || "—"}</span>
                          {!m.demo && r === "ae" && sdrsUnder(m).length > 0 && (
                            <span className="block text-[11.5px] text-slate-400">{sdrsUnder(m).length === 1 ? "1 SDR reports" : `${sdrsUnder(m).length} SDRs report`} to them</span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3"><Badge tone={st === "Active" ? "green" : st === "Invited" ? "amber" : "red"} dot>{st}</Badge></td>
                    <td className="px-3 py-3 text-right relative whitespace-nowrap">
                      {st === "Invited" && <button type="button" onClick={() => void sendInvite(m)} className="mr-6 text-[13px] font-semibold text-blue-600 underline underline-offset-2 hover:text-blue-700">Resend</button>}
                      <button type="button" onClick={() => setMenu(menu === m.id ? "" : m.id)} className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"><MoreHorizontal size={17} /></button>
                      {menu === m.id && (
                        <>
                          <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                          <FloatingMenu onClose={() => setMenu("")} className="z-40 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
                            {m.demo ? (
                              <p className="px-3.5 py-2 text-[12.5px] text-slate-500">Invite your team to manage roles here.</p>
                            ) : (
                              <>
                                {!isMe && r !== "ent_admin" && <button type="button" onClick={() => { setMenu(""); void patch(m, { entRole: "ent_admin" }, `${m.name} is now Head of SDR`); }} className="block w-full px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 text-left">Make Head of SDR</button>}
                                {!isMe && r !== "sdr" && <button type="button" onClick={() => { setMenu(""); void patch(m, { entRole: "sdr" }, `${m.name} is now an SDR`); }} className="block w-full px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 text-left">Make SDR</button>}
                                {!isMe && r !== "ae" && <button type="button" onClick={() => { setMenu(""); void patch(m, { entRole: "ae" }, `${m.name} is now an Account Executive`); }} className="block w-full px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 text-left">Make Account Executive</button>}
                                {r === "sdr" && aeOptions.length > 0 && <button type="button" onClick={() => { setMenu(""); setAeEdit({ member: m, aes: aesOf(m) }); }} className="block w-full px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 text-left">Change reporting AEs</button>}
                                {!isMe && <button type="button" onClick={() => { setMenu(""); setConfirmDelete(m); }} className="w-full px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50 inline-flex items-center gap-2"><Trash2 size={13} /> Remove from team</button>}
                                {isMe && <p className="px-3.5 py-2 text-[12.5px] text-slate-500">This is you.</p>}
                              </>
                            )}
                          </FloatingMenu>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} onChange={setPage} summary={`Showing ${filtered.length === 0 ? 0 : (page - 1) * PER_PAGE + 1}-${Math.min(page * PER_PAGE, filtered.length)} of ${filtered.length} members`} />
        </>)}
      </Card>

      {invite && (
        <Overlay title="Invite member" onClose={() => setInvite(false)}>
          <div className="space-y-4">
            {(["name", "email", "region"] as const).map((k) => (
              <label key={k} className="block text-[13px] font-semibold text-slate-700">{k === "name" ? "Full name" : k === "email" ? "Work email" : "Territory / Region"}
                <input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} placeholder={k === "region" ? "For example, EMEA" : ""}
                  className="mt-1.5 w-full h-10 px-3 rounded-xl border border-slate-200 text-[14px] font-normal focus:outline-none focus:border-[#8B2E3A]" />
              </label>
            ))}
            <label className="block text-[13px] font-semibold text-slate-700">Role
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as "sdr" | "ae" })}
                className="mt-1.5 w-full h-10 px-3 rounded-xl border border-slate-200 text-[14px] font-normal bg-white focus:outline-none focus:border-[#8B2E3A]">
                <option value="sdr">SDR</option><option value="ae">Account Executive</option>
              </select>
            </label>
            {form.role === "sdr" && (
              <div>
                <p className="text-[13px] font-semibold text-slate-700 mb-1.5">Reports to <span className="font-normal text-slate-500">(at least one account executive)</span></p>
                {aeOptions.length > 0
                  ? <AePicker options={aeOptions} value={form.aes} onChange={(aes) => setForm({ ...form, aes })} />
                  : <p className="text-[12.5px] text-amber-700">No account executives yet. Invite one, then assign this SDR to them.</p>}
              </div>
            )}
            {inviteErr && <p className="text-[12.5px] text-rose-600">{inviteErr}</p>}
            <Button variant="primary" onClick={() => void sendInvite()} className="w-full">{inviteBusy ? "Sending…" : "Send invite"}</Button>
          </div>
        </Overlay>
      )}

      {aeEdit && (
        <Overlay title={`Who does ${aeEdit.member.name || aeEdit.member.email} report to?`} onClose={() => setAeEdit(null)}>
          <p className="text-[13px] text-slate-600 mb-3">Choose the account executives this SDR books meetings for and reports to.</p>
          <AePicker options={aeOptions} value={aeEdit.aes} onChange={(aes) => setAeEdit({ ...aeEdit, aes })} />
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => setAeEdit(null)}>Cancel</Button>
            <button type="button" disabled={aeEdit.aes.length === 0 || busy === aeEdit.member.id} onClick={() => void saveAes()}
              className="h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] disabled:opacity-40 disabled:cursor-not-allowed">Save changes</button>
          </div>
        </Overlay>
      )}

      {confirmDelete && (
        <Overlay title={`Remove ${confirmDelete.name || confirmDelete.email}?`} onClose={() => setConfirmDelete(null)}>
          <p className="text-[13.5px] text-slate-600">They&apos;ll lose access to this workspace. If they own any work, you&apos;ll choose who takes it over next.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button variant="primary" icon={Trash2} onClick={() => void remove(confirmDelete)}>Remove</Button>
          </div>
        </Overlay>
      )}

      {handover && (() => {
        const t = handover.member;
        const candidates = rows.filter((m) => m.id !== t.id && !m.demo && statusOf(m) === "Active");
        const items = FOOTPRINT_LABELS.filter(([k]) => (handover.footprint[k] || 0) > 0);
        return (
          <Overlay title={`Transfer ${t.name || t.email}'s work and remove`} onClose={() => setHandover(null)}>
            <p className="text-[13px] text-slate-600">They currently own:</p>
            <ul className="mt-1.5 text-[13px] text-slate-700 space-y-0.5">
              {items.map(([k, label]) => <li key={k}><b className="tabular-nums">{(handover.footprint[k] || 0).toLocaleString()}</b> {label}</li>)}
            </ul>
            <label className="block mt-4 text-[12.5px] font-semibold text-slate-700">Transfer everything to</label>
            <select value={handover.toId} onChange={(e) => setHandover({ ...handover, toId: e.target.value })}
              className="mt-1 w-full h-10 px-3 rounded-xl border border-slate-200 text-[13.5px] bg-white focus:outline-none focus:border-[#8B2E3A]">
              <option value="">Choose a person…</option>
              {candidates.map((m) => <option key={m.id} value={m.id}>{m.name || m.email} · {m.email}</option>)}
            </select>
            {((handover.footprint.meetings || 0) + (handover.footprint.masterMeetings || 0)) > 0 && (
              <label className="mt-3 flex items-start gap-2 text-[12.5px] text-slate-600">
                <input type="checkbox" checked={handover.keepMeetings} onChange={(e) => setHandover({ ...handover, keepMeetings: e.target.checked })} className="mt-0.5" />
                Keep {t.name ? `${t.name}'s` : "their"} name on past meetings instead of reassigning them
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button onClick={() => setHandover(null)}>Cancel</Button>
              <Button variant="primary" onClick={() => handover.toId && void remove(t, { toId: handover.toId, keepMeetings: handover.keepMeetings })}>Transfer and remove</Button>
            </div>
          </Overlay>
        );
      })()}
    </Page>
  );
}
