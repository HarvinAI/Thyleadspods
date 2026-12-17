"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Trash2, X } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { BOX, BTN, BTN_PRIMARY, FIELD, Dot, Notice, Section } from "@/components/enterprise/head/dialer/ui";
import CreditsPanel from "./credits-panel";

type Member = { id: string; name: string; email: string; role: string; status: string; verified: boolean; accountType?: string; entRole?: string; rosterOnly?: boolean };
type Pending = { id: string; name: string; email: string; createdAt?: string };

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

const LAST = new Map<string, { members: Member[]; pending: Pending[] }>();

export default function AdminTeamSettings({ actorEmail }: { actorEmail: string }) {
  const me = actorEmail.toLowerCase();
  const [members, setMembers] = useState<Member[] | null>(() => LAST.get(me)?.members ?? null);
  const [pending, setPending] = useState<Pending[]>(() => LAST.get(me)?.pending ?? []);
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState<{ kind: "good" | "error"; text: string } | null>(null);
  const [invite, setInvite] = useState(false);
  const [form, setForm] = useState<{ name: string; email: string; role: "sdr" | "ent_admin" }>({ name: "", email: "", role: "sdr" });
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteErr, setInviteErr] = useState("");
  const [confirm, setConfirm] = useState<Member | null>(null);

  const flash = (kind: "good" | "error", text: string) => { setToast({ kind, text }); setTimeout(() => setToast(null), 4000); };

  const load = useCallback(async () => {
    try {
      const [u, a] = await Promise.all([
        fetch(`/api/users?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
        fetch(`/api/auth/approvals?requester=${encodeURIComponent(actorEmail)}`, { cache: "no-store" }),
      ]);
      const uj = await u.json().catch(() => ({}));
      const aj = await a.json().catch(() => ({}));
      const nextMembers: Member[] = u.ok ? (uj.users || []).filter((m: Member) => m.accountType === "enterprise" && !m.rosterOnly) : [];
      const nextPending: Pending[] = a.ok ? aj.pending || [] : [];
      if (u.ok) LAST.set(me, { members: nextMembers, pending: nextPending });
      setMembers(nextMembers);
      setPending(nextPending);
    } catch { setMembers((cur) => cur ?? []); }
  }, [actorEmail, me]);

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
  const active = rows.filter(isActive).length;

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap pb-2">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-tight font-semibold text-slate-900 tracking-tight">Team settings</h1>
            <p className="text-[13px] text-slate-500 mt-1">Invite teammates, assign roles and control who builds lists and who works accounts.</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => { setInviteErr(""); setInvite(true); }} className={BTN_PRIMARY}><Plus size={13} />Invite people</button>
            <HeadCorner />
          </div>
        </div>

        {toast && <Notice tone={toast.kind}>{toast.text}</Notice>}

        {pending.length > 0 && (
          <Section title="Requests to join" meta={`${pending.length} pending`} flush>
            <ul className="divide-y divide-slate-100">
              {pending.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-5 h-[60px]">
                  <Avatar name={p.name || p.email} size={30} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-medium text-slate-900 truncate">{p.name || p.email}</p>
                    <p className="text-[12px] text-slate-500 truncate">{p.email}</p>
                  </div>
                  <button type="button" disabled={busy === p.id} onClick={() => void decide(p, "reject")} className={BTN}>Decline</button>
                  <button type="button" disabled={busy === p.id} onClick={() => void decide(p, "approve")} className={BTN_PRIMARY}>Approve</button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="People" meta={members === null ? undefined : `${active} active${rows.length > active ? `, ${rows.length - active} invited` : ""}`} flush>
          {members === null ? (
            <div className="p-5 space-y-2" aria-busy>{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-10 rounded-md skln" />)}</div>
          ) : rows.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-[13px] text-slate-700">No teammates yet</p>
              <p className="mt-1 text-[12.5px] text-slate-500">Invite colleagues to build lists with you.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                    <th className="pl-5 pr-3 font-medium">Name</th>
                    <th className="px-3 font-medium">Role</th>
                    <th className="px-3 font-medium">Status</th>
                    <th className="pr-5 pl-3 font-medium text-right"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((m) => {
                    const on = isActive(m);
                    const self = m.email.toLowerCase() === me;
                    return (
                      <tr key={m.id} className="h-[52px] hover:bg-slate-50">
                        <td className="pl-5 pr-3">
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Avatar name={m.name || m.email} size={28} />
                            <span className="min-w-0">
                              <span className="block font-medium text-slate-900 truncate">{m.name || m.email}{self && <span className="font-normal text-slate-500"> (you)</span>}</span>
                              <span className="block text-[12px] text-slate-500 truncate">{m.email}</span>
                            </span>
                          </span>
                        </td>
                        <td className="px-3 text-slate-700">
                          {self ? "Admin" : (
                            <select value={legacy(m) ? "ae" : roleOf(m)} disabled={busy === m.id} onChange={(e) => void changeRole(m, e.target.value as "sdr" | "ent_admin")}
                              aria-label={`Role for ${m.name || m.email}`} title={legacy(m) ? "Account Executive is a legacy role. Choose Member or Admin to restore access." : undefined}
                              className={cx(FIELD, "h-8 pr-7", legacy(m) && "text-amber-700")}>
                              {legacy(m) && <option value="ae" disabled>Account Executive (legacy)</option>}
                              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                            </select>
                          )}
                        </td>
                        <td className="px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2 text-slate-700"><Dot className={on ? "bg-emerald-500" : "bg-amber-500"} />{on ? "Active" : "Invited"}</span>
                        </td>
                        <td className="pr-5 pl-3">
                          <span className="flex items-center justify-end gap-1.5">
                            {!on && <button type="button" disabled={busy === m.id} onClick={() => void sendInvite(m)} className={BTN}><RefreshCw size={13} />Resend invite</button>}
                            {!self && <button type="button" disabled={busy === m.id} onClick={() => setConfirm(m)} className={cx(BTN, "text-rose-600 hover:bg-rose-50")} aria-label={`Remove ${m.name || m.email}`}><Trash2 size={13} />Remove</button>}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <CreditsPanel actorEmail={actorEmail} />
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
    </div>
  );
}
