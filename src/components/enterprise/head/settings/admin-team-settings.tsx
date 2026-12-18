"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cachedTeam, loadTeam, type TeamMember, type TeamPending } from "@/lib/enterprise/team-cache";
import { ArrowDownWideNarrow, Download, MoreHorizontal, Pencil, Search, UserPlus, Users, X } from "lucide-react";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { BOX, BTN, BTN_PRIMARY, FIELD, Dot, Notice } from "@/components/enterprise/head/dialer/ui";

type Member = TeamMember;
type Pending = TeamPending;
type CreditTeam = { on: boolean; total: number; reserved: number; headPool: number; members: Array<{ email: string; name: string; head: boolean; allocated: number; used: number; left: number; spent: number }> };

function RowMenu({ items, disabled, label }: { items: Array<{ label: string; onSelect: () => void; danger?: boolean }>; disabled?: boolean; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);
  if (items.length === 0) return null;
  return (
    <div ref={ref} className="relative inline-block">
      <button type="button" disabled={disabled} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={label}
        className="grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"><MoreHorizontal size={17} /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-40 w-52 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg text-left">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" onClick={() => { setOpen(false); it.onSelect(); }}
              className={cx("w-full px-3.5 py-2 text-left text-[13px]", it.danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50")}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const ROLES: Array<{ value: "sdr" | "ent_admin"; label: string; sub: string }> = [
  { value: "sdr", label: "Member", sub: "Sees assigned companies and their signals" },
  { value: "ent_admin", label: "Admin", sub: "Builds lists, assigns companies and manages the team" },
];
const roleOf = (m: Member): "sdr" | "ent_admin" => (m.entRole === "ent_admin" ? "ent_admin" : "sdr");
const legacy = (m: Member) => m.entRole === "ae";

const isActive = (m: Member) => m.status !== "rejected" && (m.verified || m.status === "Active");

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/30" onClick={onClose} />
      <div className={cx(BOX, "fixed z-[71] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-md shadow-xl")}>
        <div className="flex items-center justify-between gap-3 h-12 px-5 border-b border-slate-200">
          <h3 className="text-[14px] font-semibold text-slate-900 truncate">{title}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </>
  );
}

export default function AdminTeamSettings({ actorEmail }: { actorEmail: string }) {
  const me = actorEmail.toLowerCase();
  const [members, setMembers] = useState<Member[] | null>(() => cachedTeam(me)?.members ?? null);
  const [pending, setPending] = useState<Pending[]>(() => cachedTeam(me)?.pending ?? []);
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState<{ kind: "good" | "error"; text: string } | null>(null);
  const [invite, setInvite] = useState(false);
  const [form, setForm] = useState<{ name: string; email: string; role: "sdr" | "ent_admin" }>({ name: "", email: "", role: "sdr" });
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteErr, setInviteErr] = useState("");
  const [confirm, setConfirm] = useState<Member | null>(null);
  const [tab, setTab] = useState<"current" | "pending">("current");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"name" | "role" | "credits">("name");
  const [credits, setCredits] = useState<CreditTeam | null>(null);
  const [editCredits, setEditCredits] = useState<{ member: Member; value: string } | null>(null);
  const credit = new Map((credits?.members || []).map((c) => [c.email.toLowerCase(), c]));
  const limitsOn = !!credits?.on;

  useEffect(() => {
    let off = false;
    fetch(`/api/enterprise/credits?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j?.team) setCredits(j.team); }).catch(() => undefined);
    return () => { off = true; };
  }, [actorEmail, members]);

  async function postCredits(body: Record<string, unknown>, ok: string) {
    const r = await fetch("/api/enterprise/credits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, action: "allocate", ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { flash("error", j.error || "Couldn't save credits. Try again."); return false; }
    if (j.team) setCredits(j.team);
    flash("good", ok);
    return true;
  }

  async function saveCredits() {
    if (!editCredits) return;
    const n = Math.floor(Number(editCredits.value));
    if (!Number.isFinite(n) || n < 0) { flash("error", "Credits must be zero or more."); return; }
    setBusy("credits");
    try { if (await postCredits({ allocations: [{ email: editCredits.member.email, credits: n }] }, `${editCredits.member.name || editCredits.member.email} can now use ${n.toLocaleString("en-US")} credits.`)) setEditCredits(null); }
    catch { flash("error", "Couldn't connect. Try again."); } finally { setBusy(""); }
  }

  async function toggleLimits() {
    setBusy("limits");
    try { await postCredits({ on: !limitsOn, allocations: [] }, !limitsOn ? "Per-person credit limits are on. Set each person's limit in the Credits column." : "Everyone now draws from the team's credits."); }
    catch { flash("error", "Couldn't connect. Try again."); } finally { setBusy(""); }
  }

  const flash = (kind: "good" | "error", text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 4000); };

  const load = useCallback(async () => {
    const data = await loadTeam(actorEmail);
    if (data) { setMembers(data.members); setPending(data.pending); }
    else setMembers((cur) => cur ?? []);
  }, [actorEmail]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function sendInvite(again?: Member) {
    const payload = { actor: actorEmail, role: again ? roleOf(again) : form.role, name: (again ? again.name : form.name).trim(), email: (again ? again.email : form.email).trim().toLowerCase() };
    if (!payload.email) { setInviteErr("Enter an email address."); return; }
    if (again) setBusy(again.id); else setInviteBusy(true);
    setInviteErr("");
    try {
      const r = await fetch("/api/enterprise/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (again) flash("error", j.error || "Couldn't resend the invite. Try again."); else setInviteErr(j.error || "Couldn't send the invite. Try again."); return; }
      flash("good", again ? `Invite resent to ${payload.email}.` : `Invite sent to ${payload.email}.`);
      if (!again) { setInvite(false); setForm({ name: "", email: "", role: "sdr" }); }
      void load();
    } catch { if (again) flash("error", "Couldn't connect. Try again."); else setInviteErr("Couldn't connect. Try again."); }
    finally { setBusy(""); setInviteBusy(false); }
  }

  async function changeRole(m: Member, entRole: "sdr" | "ent_admin") {
    if (!legacy(m) && roleOf(m) === entRole) return;
    setBusy(m.id);
    try {
      const r = await fetch("/api/enterprise/invite", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, email: m.email, entRole }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { flash("error", j.error || "Couldn't change this role. Try again."); return; }
      setMembers((prev) => (prev || []).map((x) => (x.id === m.id ? { ...x, entRole } : x)));
      flash("good", `${m.name || m.email} is now ${entRole === "ent_admin" ? "an Admin" : "a Member"}.`);
    } catch { flash("error", "Couldn't connect. Try again."); } finally { setBusy(""); }
  }

  async function decide(p: Pending, action: "approve" | "reject") {
    setBusy(p.id);
    try {
      const r = await fetch("/api/auth/approvals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requester: actorEmail, email: p.email, action }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) flash("error", j.error || `Couldn't ${action} this request. Try again.`);
      else { setPending((prev) => prev.filter((x) => x.id !== p.id)); void load(); }
    } finally { setBusy(""); }
  }

  async function remove(m: Member) {
    setBusy(m.id);
    try {
      const del = (transferTo?: string) => fetch(`/api/users?actor=${encodeURIComponent(actorEmail)}&id=${encodeURIComponent(m.id)}${transferTo ? `&transferTo=${encodeURIComponent(transferTo)}` : ""}`, { method: "DELETE" });
      let r = await del();
      let j = await r.json().catch(() => ({}));
      const self = (members || []).find((x) => x.email.toLowerCase() === me);
      if (r.status === 409 && j.needsHandover && self) {
        r = await del(self.id);
        j = await r.json().catch(() => ({}));
      }
      if (!r.ok) { flash("error", j.error || "Couldn't remove this member. Try again."); return; }
      setMembers((prev) => (prev || []).filter((x) => x.id !== m.id));
      setConfirm(null);
      flash("good", `${m.name || m.email} was removed.`);
    } catch { flash("error", "Couldn't connect. Try again."); } finally { setBusy(""); }
  }

  const rows = members || [];
  const current = rows.filter(isActive);
  const invited = rows.filter((m) => !isActive(m));
  const pendingCount = invited.length + pending.length;
  const q = search.trim().toLowerCase();
  const sorted = [...current].sort((a, b) => sort === "name" ? (a.name || a.email).localeCompare(b.name || b.email) : sort === "role" ? roleOf(b).localeCompare(roleOf(a)) || (a.name || a.email).localeCompare(b.name || b.email) : (credit.get(b.email.toLowerCase())?.spent || 0) - (credit.get(a.email.toLowerCase())?.spent || 0));
  const shown = (tab === "current" ? sorted : invited).filter((m) => !q || `${m.name} ${m.email}`.toLowerCase().includes(q));
  const exportCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [["Name", "Email", "Permission profile", "Status", "Credit limit", "Credits left", "Credits used this month"], ...rows.map((m) => {
      const c = credit.get(m.email.toLowerCase());
      return [m.name || "", m.email, roleOf(m) === "ent_admin" ? "Admin" : "Member", isActive(m) ? "Active" : "Invited", c && !c.head && limitsOn ? c.allocated : "", c && !c.head && limitsOn ? c.left : "", c ? c.spent : 0];
    })];
    const url = URL.createObjectURL(new Blob([lines.map((l) => l.map(esc).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "users.csv"; a.click(); URL.revokeObjectURL(url);
  };
  const openInvite = () => { setInviteErr(""); setInvite(true); };

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h1 className="text-[22px] leading-tight font-semibold text-slate-900 tracking-tight">Users</h1>
          <div className="flex items-center gap-2.5 flex-wrap">
            <button type="button" onClick={openInvite} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#8B2E3A] text-[13px] font-semibold text-white hover:bg-[#7A2833]"><UserPlus size={15} />New user</button>
            <button type="button" onClick={exportCsv} disabled={!members} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download size={15} />Export to CSV</button>
            <HeadCorner />
          </div>
        </div>

        <div role="tablist" className="flex items-end gap-6 border-b border-slate-200">
          {([["current", "Current users", current.length], ["pending", "Pending users", pendingCount]] as const).map(([k, l, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={cx("relative pb-2.5 text-[14px] font-medium transition-colors", tab === k ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
              {l}{members !== null && <span className="ml-1.5 text-slate-400 tabular-nums">{n}</span>}
              {tab === k && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full bg-[var(--select)]" />}
            </button>
          ))}
        </div>

        {toast && <Notice tone={toast.kind}>{toast.text}</Notice>}

        {tab === "current" && (
          <div className="flex flex-wrap items-center gap-5 rounded-xl border border-slate-200 bg-slate-50 px-6 py-5">
            <span className="grid place-items-center w-12 h-12 shrink-0 rounded-xl bg-[#8B2E3A] text-white"><Users size={22} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[17px] font-semibold text-slate-900">Invite your team &amp; build more lists with Harvin</p>
              <p className="text-[13.5px] text-slate-600 mt-0.5">Invite teammates to share credits, lists and company profiles.</p>
            </div>
            <button type="button" onClick={openInvite} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#8B2E3A] text-[13px] font-semibold text-white hover:bg-[#7A2833]"><UserPlus size={15} />Add teammates</button>
          </div>
        )}

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-3 px-5 py-4">
            <label className="flex items-center gap-2 h-10 w-full max-w-[340px] px-3 rounded-lg border border-slate-200 bg-white focus-within:border-[var(--focus)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)]">
              <Search size={15} className="text-slate-400 shrink-0" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search users" className="w-full bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            </label>
            {tab === "current" && credits && (
              <label className="inline-flex items-center gap-2.5 text-[13px] text-slate-600">
                <button type="button" role="switch" aria-checked={limitsOn} disabled={busy === "limits"} onClick={() => void toggleLimits()}
                  className={cx("relative w-9 h-5 rounded-full transition-colors disabled:opacity-50", limitsOn ? "bg-[var(--select-fill)] ring-1 ring-[var(--select-border)]" : "bg-slate-200")}>
                  <span className={cx("absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all", limitsOn ? "left-[18px]" : "left-0.5")} />
                </button>
                Per-person credit limits
              </label>
            )}
            {tab === "current" && (
              <div className="ml-auto w-[190px]">
                <Dropdown value={sort} onChange={(v) => setSort(v as typeof sort)} ariaLabel="Sort users" prefix={<ArrowDownWideNarrow size={15} className="mr-2 text-slate-500" />}
                  options={[{ value: "name", label: "Name" }, { value: "role", label: "Permission" }, { value: "credits", label: "Credits used" }]} />
              </div>
            )}
          </div>

          {tab === "pending" && pending.length > 0 && (
            <div className="border-t border-slate-200">
              <p className="px-5 pt-4 pb-2 text-[11.5px] font-medium uppercase tracking-wide text-slate-500">Requests to join</p>
              <ul className="divide-y divide-slate-100">
                {pending.filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q)).map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-5 h-[60px]">
                    <Avatar name={p.name || p.email} size={30} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[13.5px] font-medium text-slate-900 truncate">{p.name || p.email}</p>
                      <p className="text-[12.5px] text-slate-500 truncate">{p.email}</p>
                    </div>
                    <button type="button" disabled={busy === p.id} onClick={() => void decide(p, "reject")} className={BTN}>Decline</button>
                    <button type="button" disabled={busy === p.id} onClick={() => void decide(p, "approve")} className={BTN_PRIMARY}>Approve</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {members === null ? (
            <div className="p-5 space-y-2 border-t border-slate-200" aria-busy>{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-12 rounded-md skln" />)}</div>
          ) : shown.length === 0 && !(tab === "pending" && pending.length > 0) ? (
            <div className="px-5 py-14 text-center border-t border-slate-200">
              <p className="text-[13.5px] text-slate-700">{q ? "No users match your search" : tab === "pending" ? "No pending invites" : "No teammates yet"}</p>
              {!q && <p className="mt-1 text-[12.5px] text-slate-500">{tab === "pending" ? "People you invite appear here until they join." : "Invite colleagues to build lists with you."}</p>}
            </div>
          ) : shown.length > 0 && (
            <div className="overflow-x-auto">
              {tab === "pending" && pending.length > 0 && <p className="px-5 pt-4 pb-2 text-[11.5px] font-medium uppercase tracking-wide text-slate-500 border-t border-slate-200">Invited</p>}
              <table className="w-full text-[13.5px]">
                <thead>
                  <tr className="h-11 border-y border-slate-200 text-left text-[11.5px] font-medium uppercase tracking-wide text-slate-500">
                    <th className="pl-5 pr-3 font-medium">Users</th>
                    <th className="px-3 font-medium border-l border-slate-200">Permission profile</th>
                    <th className="px-3 font-medium">{tab === "pending" ? "Status" : "Credits"}</th>
                    <th className="pr-5 pl-3 w-14"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((m) => {
                    const self = m.email.toLowerCase() === me;
                    const c = credit.get(m.email.toLowerCase());
                    return (
                      <tr key={m.id} className="h-[64px] hover:bg-slate-50">
                        <td className="pl-5 pr-3">
                          <span className="flex items-center gap-3 min-w-0">
                            <Avatar name={m.name || m.email} size={32} />
                            <span className="min-w-0">
                              <span className="block font-medium text-slate-900 truncate">{m.name || m.email}{self && <span className="font-normal text-slate-500"> (You)</span>}</span>
                              <span className="block text-[12.5px] text-slate-500 truncate">{m.email}</span>
                            </span>
                          </span>
                        </td>
                        <td className="px-3 border-l border-slate-100">
                          <span className={cx("inline-flex items-center h-7 px-2.5 rounded-md text-[12.5px] font-medium", legacy(m) ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-700")}>
                            {legacy(m) ? "Account Executive (legacy)" : roleOf(m) === "ent_admin" ? "Admin" : "Member"}
                          </span>
                        </td>
                        <td className="px-3">
                          {tab === "pending" ? (
                            <span className="inline-flex items-center gap-2 text-slate-700"><Dot className="bg-amber-500" />Invited</span>
                          ) : !c ? <span className="text-slate-400">—</span> : c.head || !limitsOn ? (
                            <span className="text-[12.5px] text-slate-500"><span className="text-slate-800 font-medium tabular-nums">{c.spent.toLocaleString("en-US")}</span> used this month · team pool</span>
                          ) : (
                            <button type="button" onClick={() => setEditCredits({ member: m, value: String(c.left) })} title="Change this person's credit limit"
                              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-slate-200 text-[12.5px] text-slate-700 hover:bg-slate-50">
                              <Pencil size={12} className="text-slate-500" /><span className="tabular-nums">{c.left.toLocaleString("en-US")} credits</span><span className="text-slate-400">left</span>
                            </button>
                          )}
                        </td>
                        <td className="pr-5 pl-3 text-right">
                          <RowMenu
                            items={[
                              ...(!self && tab === "current" && !legacy(m) && roleOf(m) === "sdr" ? [{ label: "Make Admin", onSelect: () => void changeRole(m, "ent_admin") }] : []),
                              ...(!self && tab === "current" && (legacy(m) || roleOf(m) === "ent_admin") ? [{ label: "Make Member", onSelect: () => void changeRole(m, "sdr") }] : []),
                              ...(!self && tab === "current" && c && !c.head && limitsOn ? [{ label: "Set credit limit", onSelect: () => setEditCredits({ member: m, value: String(c.left) }) }] : []),
                              ...(tab === "pending" ? [{ label: "Resend invite", onSelect: () => void sendInvite(m) }] : []),
                              ...(!self ? [{ label: tab === "pending" ? "Cancel invite" : "Remove from workspace", danger: true, onSelect: () => setConfirm(m) }] : []),
                            ]}
                            disabled={busy === m.id} label={`Actions for ${m.name || m.email}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {invite && (
        <Modal title="Invite people" onClose={() => setInvite(false)}>
          <div className="space-y-3">
            <label className="block">
              <span className="block text-[12.5px] text-slate-600 mb-1">Work email</span>
              <input type="email" autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@company.com" className={cx(FIELD, "w-full h-9")} />
            </label>
            <label className="block">
              <span className="block text-[12.5px] text-slate-600 mb-1">Name <span className="text-slate-400">(optional)</span></span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={cx(FIELD, "w-full h-9")} />
            </label>
            <fieldset>
              <legend className="block text-[12.5px] text-slate-600 mb-1">Role</legend>
              <div className="grid grid-cols-2 gap-2">
                {ROLES.map((r) => (
                  <label key={r.value} className={cx("rounded-md border px-3 py-2 cursor-pointer", form.role === r.value ? "border-[var(--primary)] bg-slate-50" : "border-slate-200 hover:border-slate-300")}>
                    <input type="radio" name="role" value={r.value} checked={form.role === r.value} onChange={() => setForm({ ...form, role: r.value })} className="sr-only" />
                    <span className="block text-[13px] font-medium text-slate-900">{r.label}</span>
                    <span className="block text-[12px] text-slate-500 leading-snug mt-0.5">{r.sub}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-[12.5px] text-slate-500">They&apos;ll receive an email with a link to set up their account.</p>
            {inviteErr && <Notice tone="error">{inviteErr}</Notice>}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setInvite(false)} className={BTN}>Cancel</button>
            <button type="button" disabled={inviteBusy || !form.email.trim()} onClick={() => void sendInvite()} className={BTN_PRIMARY}>{inviteBusy ? "Sending…" : "Send invite"}</button>
          </div>
        </Modal>
      )}

      {confirm && (
        <Modal title={`Remove ${confirm.name || confirm.email}?`} onClose={() => setConfirm(null)}>
          <p className="text-[13px] text-slate-600">They lose access to this workspace immediately. Anything they own, such as lists and saved profiles, transfers to you.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirm(null)} className={BTN}>Cancel</button>
            <button type="button" disabled={busy === confirm.id} onClick={() => void remove(confirm)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-rose-600 text-white text-[12.5px] font-medium hover:bg-rose-700 disabled:opacity-50">Remove</button>
          </div>
        </Modal>
      )}
      {editCredits && (
        <Modal title={`Credit limit for ${editCredits.member.name || editCredits.member.email}`} onClose={() => setEditCredits(null)}>
          <label className="block">
            <span className="block text-[12.5px] text-slate-600 mb-1">Credits they can still use</span>
            <input type="number" min={0} autoFocus value={editCredits.value} onChange={(e) => setEditCredits({ ...editCredits, value: e.target.value })} className={cx(FIELD, "w-full h-9 tabular-nums")} />
          </label>
          <p className="mt-2 text-[12.5px] text-slate-500">They draw from the team&apos;s {credits ? Math.floor(credits.total).toLocaleString("en-US") : ""} credits until they reach this limit.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setEditCredits(null)} className={BTN}>Cancel</button>
            <button type="button" disabled={busy === "credits"} onClick={() => void saveCredits()} className={BTN_PRIMARY}>{busy === "credits" ? "Saving…" : "Save"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
