"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Trash2, UserMinus, Shield, AlertTriangle, Check, X, RefreshCcw, UserPlus, Clock, Send, Loader2, Copy, LogIn } from "lucide-react";
import { useAuth, type User } from "@/lib/auth-context";
import { usePods } from "@/lib/thyleads/pod-context";
import { UserAvatar } from "@/components/user-avatar";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import HeadTeamSettings from "@/components/enterprise/head/settings/head-team-settings";
import AdminTeamSettings from "@/components/enterprise/head/settings/admin-team-settings";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";

const PRIMARY_SUPERADMIN_EMAIL = "akash@thyleads.com";

const ROLE_LABEL: Record<string, string> = {
  superadmin: "Super Admin",
  admin: "Admin",
  pod: "Member",
  client: "Client",
};

const ENT_ROLE_LABEL: Record<string, string> = {
  ent_admin: "Head of SDR",
  sdr: "SDR",
  ae: "Account Executive",
};

function roleLabelFor(m: { role: string; accountType?: string; entRole?: string }): string {
  if (m.accountType === "enterprise") return ENT_ROLE_LABEL[m.entRole || "sdr"] || "SDR";
  return ROLE_LABEL[m.role] || m.role;
}

const isEnterpriseRow = (m: { accountType?: string }) => m.accountType === "enterprise";

interface MemberRow {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: string;
  podId: string;
  status: string;
  verified: boolean;
  createdAt: string;
  accountType?: string;
  entRole?: string;
  rosterOnly?: boolean;
  region?: string;
  reportsTo?: string;
}

const AVATAR_PX = 256;

async function squareDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_PX;
  canvas.height = AVATAR_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function AvatarPicker({ member, actor, canEdit, onSaved, onError }: {
  member: MemberRow; actor: string; canEdit: boolean;
  onSaved: (url: string) => void; onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const dataUrl = await squareDataUrl(file);
      const res = await fetch("/api/users", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, id: member.id, avatarUrl: dataUrl }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { onError(j.error || "Couldn't save that photo"); return; }
      onSaved(dataUrl);
    } catch { onError("Couldn't read that image"); } finally { setBusy(false); }
  }

  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={() => canEdit && inputRef.current?.click()}
        title={canEdit ? "Set a photo" : member.name}
        disabled={!canEdit || busy}
        className={`rounded-full ${canEdit ? "cursor-pointer hover:opacity-80" : "cursor-default"} ${busy ? "opacity-50" : ""} transition-opacity`}
      >
        <UserAvatar src={member.avatarUrl} name={member.name} email={member.email} size={28} />
      </button>
      <input ref={inputRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
    </span>
  );
}

interface PendingRow {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

function MembersPage() {
  const { user, hydrated, setUser } = useAuth();
  const router = useRouter();
  const { pods, podMap, updatePodMembers } = usePods();
  const isPrimarySuperadmin = (user?.email || "").toLowerCase() === PRIMARY_SUPERADMIN_EMAIL;
  const [impersonateTarget, setImpersonateTarget] = useState<MemberRow | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [pending, setPending] = useState<PendingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<string>("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>("");
  const [confirmPurge, setConfirmPurge] = useState<{ member: MemberRow; clientName: string } | null>(null);
  const [handover, setHandover] = useState<{ member: MemberRow; footprint: Record<string, number>; toId: string; keepMeetings: boolean } | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "pod" | "client">("pod");
  const [inviteEntRole, setInviteEntRole] = useState<"sdr" | "ae">("ae");
  const [inviteRegion, setInviteRegion] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteResult, setInviteResult] = useState<{ kind: "ok" | "err"; text: string; url?: string } | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "err" } | null>(null);

  function showToast(msg: string, kind: "ok" | "err" = "ok") {
    setToast({ msg, kind });
    window.setTimeout(() => setToast(null), 3500);
  }

  const isEnterprise = user?.accountType === "enterprise";
  const isEntAdmin = isEnterprise && user?.entRole === "ent_admin";
  const isEntSdr = isEnterprise && user?.entRole === "sdr";
  const isSuperadmin = user?.role === "superadmin" || isEntAdmin || isEntSdr;
  const canRemoveMembers = user?.role === "superadmin" || isEntAdmin || isEntSdr;
  const sdrOptions = useMemo(
    () => members
      .filter((m) => isEnterpriseRow(m) && !m.rosterOnly && (m.entRole === "sdr" || m.entRole === "ent_admin") && m.email)
      .map((m) => ({ email: m.email, name: m.name }))
      .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email)),
    [members],
  );

  async function fetchMembers() {
    if (!user?.email) return;
    setLoading(true);
    setErr("");
    try {
      const [usersRes, approvalsRes] = await Promise.all([
        fetch(`/api/users?actor=${encodeURIComponent(user.email)}`),
        fetch(`/api/auth/approvals?requester=${encodeURIComponent(user.email)}`),
      ]);
      const usersData = await usersRes.json();
      const approvalsData = await approvalsRes.json();
      if (!usersRes.ok) {
        setErr(usersData.error || "Failed to load members");
        setMembers([]);
      } else {
        setMembers(usersData.users || []);
      }
      if (approvalsRes.ok) {
        setPending(approvalsData.pending || []);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    }
    setLoading(false);
  }

  useEffect(() => { if (hydrated && isSuperadmin) fetchMembers(); }, [hydrated, isSuperadmin, user?.email]);

  async function sendInvite() {
    if (!user?.email) return;
    if (!inviteName.trim() || !inviteEmail.trim()) {
      setInviteResult({ kind: "err", text: "Name and email required" });
      return;
    }
    setInviteBusy(true);
    setInviteResult(null);
    try {
      const res = isEnterprise
        ? await fetch(`/api/enterprise/invite`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              actor: user.email,
              name: inviteName.trim(),
              email: inviteEmail.trim().toLowerCase(),
              role: inviteEntRole,
              region: inviteRegion.trim(),
            }),
          })
        : await fetch(`/api/users/invite`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actor: user.email, name: inviteName.trim(), email: inviteEmail.trim().toLowerCase(), role: inviteRole, podId: "" }),
          });
      const data = await res.json();
      if (!res.ok) {
        setInviteResult({ kind: "err", text: data.error || `Failed (${res.status})` });
      } else if (isEnterprise) {
        setInviteResult({
          kind: "ok",
          text: `${inviteEntRole === "ae" ? "Account executive" : "SDR"} added and invited: ${data.invited}${inviteRegion.trim() ? ` — ${inviteRegion.trim()}` : ""}.`,
        });
        setInviteName(""); setInviteEmail(""); setInviteRegion("");
        fetchMembers();
      } else {
        const sent = data.invite?.sent;
        const provider = data.invite?.provider;
        const note = sent
          ? (provider === "mock" ? "Invite created (email mocked — SMTP_USER/SMTP_PASS not set; use the dev URL below)." : `Invite emailed via ${provider} to ${data.email}.`)
          : `Invite created but email failed: ${data.invite?.error || "unknown"}.`;
        setInviteResult({ kind: "ok", text: note, url: data.inviteUrl });
        setInviteName("");
        setInviteEmail("");
        fetchMembers();
      }
    } catch (e) {
      setInviteResult({ kind: "err", text: e instanceof Error ? e.message : "Network error" });
    }
    setInviteBusy(false);
  }

  async function decidePending(p: PendingRow, action: "approve" | "reject") {
    if (!user?.email) return;
    setBusyId(p.id);
    setErr("");
    try {
      const res = await fetch(`/api/auth/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requester: user.email, email: p.email, action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || `Failed to ${action}`);
        setBusyId("");
        return;
      }
      setPending((prev) => prev.filter((x) => x.id !== p.id));
      fetchMembers();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    }
    setBusyId("");
  }

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return members;
    return members.filter((m) =>
      m.name.toLowerCase().includes(s) ||
      m.email.toLowerCase().includes(s) ||
      m.role.toLowerCase().includes(s) ||
      (podMap[m.podId]?.name || "").toLowerCase().includes(s),
    );
  }, [members, q, podMap]);

  function stripFromPodLocal(member: MemberRow) {
    if (!member.podId) return;
    const pod = podMap[member.podId];
    if (!pod) return;
    const remaining = pod.members.filter((mn) => mn.toLowerCase() !== member.name.toLowerCase());
    if (remaining.length !== pod.members.length) updatePodMembers(pod.id, remaining);
  }

  async function removeFromPod(member: MemberRow) {
    if (!member.podId) return;
    setBusyId(member.id);
    setErr("");
    try {
      const res = await fetch(`/api/users`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user?.email, id: member.id, podId: "" }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Failed to remove from pod"); setBusyId(""); return; }
      stripFromPodLocal(member);
      setMembers((prev) => prev.map((m) => m.id === member.id ? { ...m, podId: "" } : m));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    }
    setBusyId("");
  }

  async function deletePermanently(member: MemberRow, purgeClient = false, transfer?: { toId: string; keepMeetings: boolean }) {
    setBusyId(member.id);
    setErr("");
    try {
      const url = `/api/users?actor=${encodeURIComponent(user?.email || "")}&id=${encodeURIComponent(member.id)}${purgeClient ? "&purgeClient=1" : ""}${transfer ? `&transferTo=${encodeURIComponent(transfer.toId)}${transfer.keepMeetings ? "&keepMeetings=1" : ""}` : ""}`;
      const res = await fetch(url, { method: "DELETE" });
      const data = await res.json();

      if (res.status === 409 && data.needsHandover) {
        setBusyId("");
        setConfirmDeleteId("");
        setHandover({ member, footprint: data.footprint || {}, toId: "", keepMeetings: false });
        return;
      }

      if (res.status === 409 && data.needsClientPurge) {
        setBusyId("");
        setConfirmPurge({ member, clientName: data.clientName || member.name || member.email });
        return;
      }
      if (!res.ok) { setErr(data.error || "Failed to delete user"); showToast(data.error || "Failed to delete user", "err"); setBusyId(""); setConfirmDeleteId(""); return; }

      stripFromPodLocal(member);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      showToast(
        data.purged ? `${member.name || member.email} and all of its data have been removed` : `${member.name || member.email} has been removed`,
        "ok",
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
      showToast("Network error — could not delete", "err");
    }
    setBusyId("");
    setConfirmDeleteId("");
    setConfirmPurge(null);
    setHandover(null);
  }

  async function changeRole(member: MemberRow, newRole: string) {
    if (!user?.email) return;
    setBusyId(member.id);
    setErr("");
    try {
      const body: Record<string, unknown> = { actor: user.email, id: member.id, role: newRole };
      if (newRole !== "pod") body.podId = "";
      const res = await fetch(`/api/users`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Failed to change role"); showToast(data.error || "Failed to change role", "err"); setBusyId(""); return; }
      setMembers((prev) => prev.map((m) => m.id === member.id ? { ...m, role: newRole, podId: newRole === "pod" ? m.podId : "" } : m));
      showToast(`${member.name || member.email} is now ${ROLE_LABEL[newRole] || newRole}`, "ok");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
      showToast("Network error — role not changed", "err");
    }
    setBusyId("");
  }

  async function changeReportsTo(member: MemberRow, sdrEmail: string) {
    if (!user?.email) return;
    setBusyId(member.id);
    setErr("");
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, id: member.id, reportsTo: sdrEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(data.error || "Could not reassign"); showToast(data.error || "Could not reassign", "err"); return; }
      setMembers((prev) => prev.map((m) => (m.id === member.id ? { ...m, reportsTo: sdrEmail } : m)));
      showToast(sdrEmail ? `${member.name || member.email} now reports to ${sdrEmail}` : `${member.name || member.email} is unassigned`, "ok");
    } catch {
      setErr("Network error"); showToast("Network error", "err");
    } finally {
      setBusyId("");
    }
  }

  async function changeEntRole(member: MemberRow, newEntRole: string) {
    if (!user?.email) return;
    setBusyId(member.id);
    setErr("");
    try {
      const res = await fetch(`/api/users`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, id: member.id, entRole: newEntRole }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Failed to change role"); showToast(data.error || "Failed to change role", "err"); setBusyId(""); return; }
      setMembers((prev) => prev.map((m) => m.id === member.id ? { ...m, entRole: newEntRole } : m));
      showToast(`${member.name || member.email} is now ${ENT_ROLE_LABEL[newEntRole] || newEntRole}`, "ok");
    } catch {
      setErr("Network error");
      showToast("Network error — role not changed", "err");
    }
    setBusyId("");
  }

  async function changePod(member: MemberRow, newPodId: string) {
    if (!user?.email) return;
    setBusyId(member.id);
    setErr("");
    try {
      const res = await fetch(`/api/users`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, id: member.id, podId: newPodId }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Failed to change pod"); setBusyId(""); return; }
      stripFromPodLocal(member);
      const targetPod = pods.find((p) => p.id === newPodId);
      if (targetPod && member.name) {
        const firstName = member.name.split(" ")[0];
        if (!targetPod.members.some((m) => m.toLowerCase() === firstName.toLowerCase())) {
          updatePodMembers(targetPod.id, [...targetPod.members, firstName]);
        }
      }
      setMembers((prev) => prev.map((m) => m.id === member.id ? { ...m, podId: newPodId } : m));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    }
    setBusyId("");
  }

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!isSuperadmin) {
    return (
      <div className="p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto">
          <Shield className="mx-auto text-slate-300 mb-2" size={28} />
          <p className="text-sm font-bold text-slate-700">Restricted</p>
          <p className="text-xs text-slate-500 mt-1">Only the superadmin can manage members.</p>
        </div>
      </div>
    );
  }

  const podCount = members.filter((m) => m.podId).length;

  return (
    <div className="p-6 space-y-4 max-w-6xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Members</h1>
          <p className="text-xs text-slate-500 mt-0.5">{members.length} total · {podCount} assigned to pods</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, email, pod…"
              className="pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15 w-64"
            />
          </div>
          <button onClick={() => { setShowInvite((v) => !v); setInviteResult(null); }} className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-xs font-semibold rounded-lg">
            <UserPlus size={13} /> Invite member
          </button>
          <button onClick={fetchMembers} disabled={loading} className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-semibold rounded-lg disabled:opacity-50">
            <RefreshCcw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {showInvite && (
        <div className="bg-white rounded-2xl border border-[#C94C1E]/30 ring-1 ring-[#C94C1E]/10 p-4 space-y-3 max-w-2xl">
          <p className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
            <UserPlus size={14} className="text-[#C94C1E]" /> {isEnterprise ? "Add someone to your team" : "Invite a Harvin employee"}
          </p>
          <p className="text-[11px] text-slate-500">
            {isEnterprise
              ? "Sends a one-time invitation email. They set a password from the link. An account executive only ever sees meetings in the region you give them here."
              : "Sends a one-time invitation email. They can sign in with their Google Workspace account or set a password from the link."}
          </p>
          <div className={`grid grid-cols-1 gap-2 ${isEnterprise ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
            <div className="sm:col-span-1">
              <label className="text-[11px] font-medium text-slate-600">Name</label>
              <input type="text" value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder={isEnterprise ? "Priya Sharma" : "Riya Sharma"} className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-sm focus:outline-none focus:border-[#C94C1E]" />
            </div>
            <div className="sm:col-span-1">
              <label className="text-[11px] font-medium text-slate-600">{isEnterprise ? "Work email" : "Google Workspace email"}</label>
              <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder={isEnterprise ? "priya@yourcompany.com" : "riya@thyleads.com"} className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-sm font-mono focus:outline-none focus:border-[#C94C1E]" />
            </div>
            <div className="sm:col-span-1">
              <label className="text-[11px] font-medium text-slate-600">Role</label>
              {isEnterprise ? (
                <select value={inviteEntRole} onChange={(e) => setInviteEntRole(e.target.value as "sdr" | "ae")} className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-sm focus:outline-none focus:border-[#C94C1E]">
                  <option value="ae">Account Executive</option>
                  {isEntAdmin && <option value="sdr">SDR</option>}
                </select>
              ) : (
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as "admin" | "pod" | "client")} className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-sm focus:outline-none focus:border-[#C94C1E]">
                  <option value="pod">Member</option>
                  <option value="admin">Admin</option>
                  <option value="client">Client</option>
                </select>
              )}
            </div>
            {isEnterprise && (
              <div className="sm:col-span-1">
                <label className="text-[11px] font-medium text-slate-600">Region{inviteEntRole === "ae" ? "" : " (optional)"}</label>
                <input type="text" value={inviteRegion} onChange={(e) => setInviteRegion(e.target.value)} placeholder="APAC" className="w-full mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-sm focus:outline-none focus:border-[#C94C1E]" />
              </div>
            )}
          </div>
          {inviteResult && (
            <div className={`text-[11px] rounded-lg px-3 py-2 inline-flex items-start gap-1.5 ${inviteResult.kind === "ok" ? "bg-emerald-50 border border-emerald-200 text-emerald-800" : "bg-red-50 border border-red-200 text-red-700"}`}>
              {inviteResult.kind === "ok" ? <Check size={12} className="mt-0.5 shrink-0" /> : <AlertTriangle size={12} className="mt-0.5 shrink-0" />}
              <div>
                <p>{inviteResult.text}</p>
                {inviteResult.url && (
                  <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-[10px] break-all">
                    <a href={inviteResult.url} target="_blank" rel="noreferrer" className="underline">{inviteResult.url}</a>
                    <button onClick={() => navigator.clipboard.writeText(inviteResult.url || "")} className="text-slate-500 hover:text-slate-800" title="Copy link"><Copy size={10} /></button>
                  </p>
                )}
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button onClick={sendInvite} disabled={inviteBusy || !inviteName.trim() || !inviteEmail.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 text-white text-xs font-semibold rounded-md">
              {inviteBusy ? <><Loader2 size={12} className="animate-spin" /> Sending…</> : <><Send size={12} /> Send invite</>}
            </button>
            <button onClick={() => { setShowInvite(false); setInviteResult(null); }} className="text-xs font-medium text-slate-500 hover:text-slate-800">Cancel</button>
          </div>
        </div>
      )}

      {err && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700 inline-flex items-center gap-1.5">
          <AlertTriangle size={13} /> {err}
        </div>
      )}

      <div className={`rounded-2xl border overflow-hidden ${pending.length > 0 ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}>
        <div className={`px-4 py-2.5 flex items-center justify-between gap-2 ${pending.length > 0 ? "bg-amber-100/50 border-b border-amber-200" : "bg-slate-50 border-b border-slate-200"}`}>
          <div className="inline-flex items-center gap-2">
            <UserPlus size={14} className={pending.length > 0 ? "text-amber-700" : "text-slate-400"} />
            <p className={`text-sm font-bold ${pending.length > 0 ? "text-amber-900" : "text-slate-700"}`}>
              Pending login requests
              <span className={`ml-2 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${pending.length > 0 ? "bg-amber-600 text-white" : "bg-slate-200 text-slate-600"}`}>{pending.length}</span>
            </p>
          </div>
          {pending.length > 0 && <span className="text-[11px] text-amber-800">Approve verified Harvin employees · reject anyone you don&apos;t recognize</span>}
        </div>
        {pending.length === 0 ? (
          <p className="px-4 py-6 text-xs text-slate-500 text-center">No pending requests. New signups will appear here for you to approve.</p>
        ) : (
          <table className="w-full text-sm [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
            <thead className="bg-amber-50 text-[10px] font-bold text-amber-700 uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-2">Name</th>
                <th className="text-left px-4 py-2">Email</th>
                <th className="text-left px-4 py-2">Requested at</th>
                <th className="text-right px-4 py-2">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-amber-200/60">
              {pending.map((p) => (
                <tr key={p.id} className="hover:bg-amber-100/30">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{p.name}</td>
                  <td className="px-4 py-2.5 text-slate-700 font-mono text-xs">{p.email}</td>
                  <td className="px-4 py-2.5 text-slate-600 text-xs inline-flex items-center gap-1">
                    <Clock size={11} className="text-slate-400" />
                    {new Date(p.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => decidePending(p, "approve")}
                        disabled={busyId === p.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold rounded"
                      >
                        <Check size={11} /> Approve
                      </button>
                      <button
                        onClick={() => decidePending(p, "reject")}
                        disabled={busyId === p.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50 text-red-700 text-[11px] font-semibold rounded"
                      >
                        <X size={11} /> Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <table className="w-full text-sm [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
          <thead className="bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            <tr>
              <th className="text-left px-3 py-2.5">Name</th>
              <th className="text-left px-3 py-2.5">Email</th>
              <th className="text-left px-3 py-2.5">Role</th>
              {isEnterprise && <th className="text-left px-3 py-2.5">Reports to</th>}
              <th className="text-left px-3 py-2.5">Status</th>
              <th className="text-right px-3 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && members.length === 0 ? (
              <tr><td colSpan={isEnterprise ? 6 : 5} className="text-center text-xs text-slate-500 py-8">Loading…</td></tr>
            ) : visible.length === 0 ? (
              <tr><td colSpan={isEnterprise ? 6 : 5} className="text-center text-xs text-slate-500 py-8">No members found.</td></tr>
            ) : visible.map((m) => {
              const pod = m.podId ? podMap[m.podId] : null;
              const isMe = m.email.toLowerCase() === (user?.email || "").toLowerCase();
              const confirming = confirmDeleteId === m.id;
              return (
                <tr key={m.id} className={`hover:bg-slate-50 ${confirming ? "bg-red-50" : ""}`}>
                  <td className="px-3 py-2 font-medium text-slate-900">
                    <span className="flex items-center gap-2.5">
                      <AvatarPicker
                        member={m}
                        actor={user?.email || ""}
                        canEdit={isSuperadmin}
                        onSaved={(url) => setMembers((prev) => prev.map((x) => x.id === m.id ? { ...x, avatarUrl: url } : x))}
                        onError={(msg) => { setErr(msg); showToast(msg, "err"); }}
                      />
                      <span>
                        {m.name}
                        {isMe && <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wider text-[#C94C1E]">you</span>}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-slate-600 font-mono text-xs">
                    {m.email || <span className="font-sans italic text-slate-400">no login yet{m.region ? ` · ${m.region}` : ""}</span>}
                  </td>
                  <td className="px-3 py-2">
                    {isEntAdmin && isEnterpriseRow(m) && !m.rosterOnly && !isMe ? (
                      <select
                        value={m.entRole || "sdr"}
                        onChange={(e) => changeEntRole(m, e.target.value)}
                        disabled={busyId === m.id}
                        className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 disabled:opacity-50 ${
                          m.entRole === "ent_admin" ? "bg-violet-50 text-violet-700" :
                          m.entRole === "ae" ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <option value="ent_admin">Head of SDR</option>
                        <option value="sdr">SDR</option>
                        <option value="ae">Account Executive</option>
                      </select>
                    ) : isMe || isEnterpriseRow(m) || m.rosterOnly ? (
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                        isEnterpriseRow(m) ? "bg-violet-50 text-violet-700" :
                        m.role === "superadmin" ? "bg-[#FEF3EE] text-[#C94C1E]" :
                        m.role === "admin" ? "bg-amber-50 text-amber-700" :
                        m.role === "client" ? "bg-sky-50 text-sky-700" :
                        "bg-slate-100 text-slate-600"
                      }`}>{roleLabelFor(m)}</span>
                    ) : (
                      <select
                        value={m.role}
                        onChange={(e) => changeRole(m, e.target.value)}
                        disabled={busyId === m.id}
                        className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 disabled:opacity-50 ${
                          m.role === "superadmin" ? "bg-[#FEF3EE] text-[#C94C1E]" :
                          m.role === "admin" ? "bg-amber-50 text-amber-700" :
                          m.role === "client" ? "bg-sky-50 text-sky-700" :
                          "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <option value="superadmin">Super Admin</option>
                        <option value="admin">Admin</option>
                        <option value="pod">Member</option>
                        <option value="client">Client</option>
                      </select>
                    )}
                  </td>
                  {isEnterprise && (
                    <td className="px-3 py-2">
                      {isEnterpriseRow(m) && m.entRole === "ae" && !m.rosterOnly ? (
                        isEntAdmin ? (
                          <select
                            value={m.reportsTo || ""}
                            onChange={(e) => changeReportsTo(m, e.target.value)}
                            disabled={busyId === m.id}
                            className="text-[11px] px-1.5 py-1 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 disabled:opacity-50 max-w-[190px]"
                          >
                            <option value="">Unassigned{m.region ? ` — ${m.region} only` : ""}</option>
                            {sdrOptions.map((o) => (
                              <option key={o.email} value={o.email}>{o.name || o.email}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[12px] text-slate-600">
                            {sdrOptions.find((o) => o.email === m.reportsTo)?.name || m.reportsTo || (
                              <span className="text-slate-400 italic">unassigned</span>
                            )}
                          </span>
                        )
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                      m.status === "approved" ? "bg-emerald-50 text-emerald-700" :
                      m.status === "pending" ? "bg-amber-50 text-amber-700" :
                      "bg-red-50 text-red-700"
                    }`}>{m.status}</span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    {confirming ? (
                      <div className="inline-flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-red-700">Delete permanently?</span>
                        <button
                          onClick={() => deletePermanently(m)}
                          disabled={busyId === m.id}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold rounded disabled:opacity-50"
                        >
                          <Check size={11} /> Yes
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId("")}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] font-semibold rounded"
                        >
                          <X size={11} /> No
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5">
                        {isPrimarySuperadmin && m.role === "client" && (
                          <button
                            onClick={() => setImpersonateTarget(m)}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-[#FEF3EE] border border-[#C94C1E]/30 text-[#C94C1E] hover:bg-[#e7d8ff] text-[11px] font-semibold rounded"
                            title={`Sign in to ${m.email}'s client portal`}
                          >
                            <LogIn size={11} /> Login as
                          </button>
                        )}
                        {m.podId && (
                          <button
                            onClick={() => removeFromPod(m)}
                            disabled={busyId === m.id || isMe}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-amber-300 text-amber-700 hover:bg-amber-50 text-[11px] font-semibold rounded disabled:opacity-40"
                            title={isMe ? "You can't remove yourself" : "Remove from pod"}
                          >
                            <UserMinus size={11} /> Remove from pod
                          </button>
                        )}
                        {!m.rosterOnly && canRemoveMembers && (
                          <button
                            onClick={() => setConfirmDeleteId(m.id)}
                            disabled={busyId === m.id || isMe}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-red-300 text-red-700 hover:bg-red-50 text-[11px] font-semibold rounded disabled:opacity-40"
                            title={isMe ? "You can't delete yourself" : "Delete user permanently"}
                          >
                            <Trash2 size={11} /> Delete
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-800 inline-flex items-start gap-1.5 max-w-2xl">
        <AlertTriangle size={12} className="mt-0.5 shrink-0" />
        <span>
          <strong>Remove from pod</strong> clears the user&apos;s pod assignment and strips their name from the pod&apos;s member list — they can still log in.
          <strong> Delete</strong> permanently removes the account from the database; the email becomes free to re-register.
        </span>
      </div>

      {impersonateTarget && (
        <ImpersonateModal
          target={impersonateTarget}
          onClose={() => setImpersonateTarget(null)}
          onSuccess={(clientUser) => {
            setImpersonateTarget(null);
            setUser(clientUser);
            router.push("/");
          }}
        />
      )}

      {handover && (() => {
        const t = handover.member;
        const side = (m: MemberRow) => (m.accountType === "enterprise" ? "enterprise" : "agency");
        const candidates = members
          .filter((m) => m.id !== t.id && m.role !== "client" && !m.rosterOnly && m.status !== "rejected" && m.status !== "pending" && side(m) === side(t))
          .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
        const LABELS: Array<[string, string]> = [
          ["projects", "projects they handle"], ["pods", "pods"], ["meetings", "meetings where they are the rep"],
          ["masterMeetings", "master meetings where they are the rep"], ["reports", "people reporting to them"],
          ["templates", "templates and folders"], ["watchlists", "watchlists"], ["campaigns", "campaigns"],
          ["scheduledSends", "scheduled emails waiting to send"], ["signatures", "signatures"], ["mailboxes", "mailboxes"],
          ["dialerCalls", "dialer calls"], ["dialerGrants", "dialer access grants (removed, not handed over)"],
        ];
        const items = LABELS.filter(([k]) => (handover.footprint[k] || 0) > 0);
        return (
          <>
            <div className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-sm" onClick={() => setHandover(null)} />
            <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 grid place-items-center shrink-0"><Trash2 size={18} /></span>
                <div className="min-w-0">
                  <h3 className="text-[15.5px] font-bold text-slate-900">Hand over {t.name || t.email}&apos;s work, then delete</h3>
                  <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">They still hold:</p>
                  <ul className="mt-1.5 text-[12.5px] text-slate-700 space-y-0.5">
                    {items.map(([k, label]) => (
                      <li key={k}><b className="tabular-nums">{(handover.footprint[k] || 0).toLocaleString()}</b> {label}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <label className="block mt-4 text-[12px] font-semibold text-slate-700">Hand everything over to</label>
              <select
                value={handover.toId}
                onChange={(e) => setHandover({ ...handover, toId: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]"
              >
                <option value="">Choose a person…</option>
                {candidates.map((m) => (
                  <option key={m.id} value={m.id}>{m.name || m.email} · {m.email}</option>
                ))}
              </select>
              {((handover.footprint.meetings || 0) + (handover.footprint.masterMeetings || 0)) > 0 && (
                <label className="mt-3 flex items-start gap-2 text-[12px] text-slate-600">
                  <input type="checkbox" checked={handover.keepMeetings} onChange={(e) => setHandover({ ...handover, keepMeetings: e.target.checked })} className="mt-0.5" />
                  Keep {t.name || "their"} name on past meetings instead of moving them
                </label>
              )}
              <p className="text-[12px] font-semibold text-red-600 mt-3">{t.name || t.email} is then removed everywhere. This cannot be undone.</p>
              <div className="mt-5 flex items-center justify-end gap-2">
                <button onClick={() => setHandover(null)} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
                <button
                  onClick={() => void deletePermanently(t, false, { toId: handover.toId, keepMeetings: handover.keepMeetings })}
                  disabled={!handover.toId || busyId === t.id}
                  className="px-4 py-2 text-[13px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
                >
                  Hand over and delete
                </button>
              </div>
            </div>
          </>
        );
      })()}

      {confirmPurge && (
        <>
          <div className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-sm" onClick={() => setConfirmPurge(null)} />
          <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-red-50 text-red-600 grid place-items-center shrink-0">
                <Trash2 size={18} />
              </span>
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-bold text-slate-900">Remove {confirmPurge.clientName}?</h3>
                <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">
                  This account is the client, not one of its team members. Removing it also removes the client
                  and everything under it — accounts, leads, campaigns, meetings and inbox threads.
                </p>
                <p className="text-[12.5px] font-semibold text-red-600 mt-2">This cannot be undone.</p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button onClick={() => setConfirmPurge(null)} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                Keep the client
              </button>
              <button
                onClick={() => void deletePermanently(confirmPurge.member, true)}
                disabled={busyId === confirmPurge.member.id}
                className="px-4 py-2 text-[13px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
              >
                Remove client and all data
              </button>
            </div>
          </div>
        </>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-[100] animate-[fadeIn_0.15s_ease-out]">
          <div className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-[13px] font-semibold ${toast.kind === "ok" ? "bg-white border-emerald-200 text-emerald-800" : "bg-white border-rose-200 text-rose-700"}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${toast.kind === "ok" ? "bg-emerald-100 text-emerald-600" : "bg-rose-100 text-rose-600"}`}>
              {toast.kind === "ok" ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}
            </span>
            <span>{toast.msg}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ImpersonateModal({ target, onClose, onSuccess }: {
  target: MemberRow;
  onClose: () => void;
  onSuccess: (user: User) => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!password) { setError("Enter your superadmin password"); return; }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: target.email, password }),
      });
      const json = await res.json();
      if (!res.ok || !json?.user) {
        setError(json?.error || "Login failed");
        return;
      }
      onSuccess(json.user as User);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center">
              <LogIn size={14} />
            </span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">Login as Client</h2>
              <p className="text-[11px] text-slate-500 truncate">{target.name} · <span className="font-mono">{target.email}</span></p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors">
            <X size={15} />
          </button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5 text-[11px] text-slate-600 leading-relaxed">
            Enter <strong>your</strong> superadmin password (not the client&apos;s). You&apos;ll be signed in as <span className="font-mono text-slate-800">{target.email}</span> and dropped into their portal.
          </div>
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void submit(); }}
            placeholder="Superadmin password"
            className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
          />
          {error && <p className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">{error}</p>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors">Cancel</button>
          <button
            onClick={submit}
            disabled={busy || !password}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg transition-colors"
          >
            {busy ? <Loader2 size={12} className="animate-spin" /> : <LogIn size={12} />}
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </div>
      </div>

    </div>
  );
}

export default function MembersPageRoute() {
  const { user } = useAuth();
  if (user && isHeadUser(user)) return DATA_BUILDING_ONLY ? <AdminTeamSettings actorEmail={user.email} /> : <HeadTeamSettings actorEmail={user.email} />;
  return <MembersPage />;
}
