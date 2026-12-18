"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Trash2, UserMinus, Shield, AlertTriangle, Check, X, RefreshCcw, UserPlus, Clock, Send, Loader2, Copy, LogIn, Users, Building2, LayoutGrid } from "lucide-react";
import CompanyMembersDrawer, { type DrawerTab } from "@/components/thyleads/company-members-drawer";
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

interface CompanyRow {
  companyId: string;
  name: string;
  domain: string;
  logoUrl: string;
  seats: number;
  members: number;
  projects: number;
  admin: { name: string; email: string } | null;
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
  const [view, setView] = useState<"all" | "team" | "clients" | "companies">("all");
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [companiesLoading, setCompaniesLoading] = useState(false);
  const [openCompany, setOpenCompany] = useState<{ id: string; tab: DrawerTab } | null>(null);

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

  async function fetchCompanies() {
    if (!user?.email || user.role !== "superadmin" || isEnterprise) return;
    setCompaniesLoading(true);
    try {
      const r = await fetch(`/api/admin/companies?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setCompanies(j.companies || []);
    } catch { setCompanies([]); } finally { setCompaniesLoading(false); }
  }

  useEffect(() => { if (hydrated) void fetchCompanies(); }, [hydrated, user?.email, user?.role, isEnterprise]);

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

  const isTeamRow = (m: MemberRow) => !isEnterpriseRow(m) && m.role !== "client";
  const teamCount = members.filter(isTeamRow).length;
  const clientCount = members.filter((m) => !isEnterpriseRow(m) && m.role === "client").length;
  const showCompanies = !isEnterprise && user?.role === "superadmin";
  const rows = view === "team" ? visible.filter(isTeamRow) : view === "clients" ? visible.filter((m) => m.role === "client") : visible;
  const needle = q.trim().toLowerCase();
  const shownCompanies = needle ? companies.filter((c) => `${c.name} ${c.domain} ${c.admin?.name || ""} ${c.admin?.email || ""}`.toLowerCase().includes(needle)) : companies;
  const cols = isEnterprise ? 6 : 5;
  const ROLE_TONE: Record<string, string> = {
    superadmin: "bg-[#FAEFF1] text-[#8B2E3A]",
    admin: "bg-amber-50 text-amber-700",
    client: "bg-sky-50 text-sky-700",
  };
  const pill = "text-[11px] font-semibold px-2.5 py-1 rounded-full";
  const tabs: Array<{ key: typeof view; label: string; count: number }> = [
    { key: "all", label: "All", count: members.length },
    ...(isEnterprise ? [] : [
      { key: "team" as const, label: "Team", count: teamCount },
      { key: "clients" as const, label: "Clients", count: clientCount },
    ]),
    ...(showCompanies ? [{ key: "companies" as const, label: "Companies", count: companies.length }] : []),
  ];

  return (
    <div className="p-6 space-y-5 max-w-6xl">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[22px] font-bold text-slate-900 tracking-tight">Members</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">{isEnterprise ? "Everyone on your team and what they can do." : "Your team, client logins and enterprise companies in one place."}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchMembers} disabled={loading} title="Refresh" className="w-9 h-9 grid place-items-center bg-white border border-slate-200 hover:border-slate-300 text-slate-600 rounded-lg disabled:opacity-50">
            <RefreshCcw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button onClick={() => { setShowInvite((v) => !v); setInviteResult(null); }} className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[13px] font-semibold rounded-lg">
            <UserPlus size={14} /> Invite member
          </button>
        </div>
      </div>

      <div className={`grid gap-3 ${isEnterprise ? "grid-cols-2" : showCompanies ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
        {[
          { label: isEnterprise ? "Members" : "Team", value: isEnterprise ? members.length : teamCount, icon: Users, go: isEnterprise ? "all" : "team" },
          ...(isEnterprise ? [] : [{ label: "Client logins", value: clientCount, icon: Building2, go: "clients" }]),
          ...(showCompanies ? [{ label: "Companies", value: companies.length, icon: LayoutGrid, go: "companies" }] : []),
          { label: "Pending requests", value: pending.length, icon: Clock, go: "" },
        ].map((c) => (
          <button key={c.label} type="button" disabled={!c.go} onClick={() => c.go && setView(c.go as typeof view)}
            className={`text-left rounded-2xl border bg-white px-4 py-3.5 transition-colors ${c.go && view === c.go ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200"} ${c.go ? "hover:border-slate-300" : "cursor-default"} ${c.label === "Pending requests" && c.value > 0 ? "border-amber-300 bg-amber-50/60" : ""}`}>
            <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5"><c.icon size={13} className="text-slate-400" /> {c.label}</p>
            <p className="text-[24px] font-bold text-slate-900 tabular-nums mt-1 leading-none">{c.value}</p>
          </button>
        ))}
      </div>

      {showInvite && (
        <div className="bg-white rounded-2xl border border-[#8B2E3A]/30 ring-1 ring-[#8B2E3A]/10 p-5 space-y-3">
          <div>
            <p className="text-[14px] font-bold text-slate-900 inline-flex items-center gap-1.5">
              <UserPlus size={15} className="text-[#8B2E3A]" /> {isEnterprise ? "Add someone to your team" : "Invite a team member"}
            </p>
            <p className="text-[12px] text-slate-500 mt-0.5">
              {isEnterprise
                ? "Sends a one-time invitation email. They set a password from the link. An account executive only ever sees meetings in the region you give them here."
                : "Sends a one-time invitation email. They can sign in with their Google Workspace account or set a password from the link."}
            </p>
          </div>
          <div className={`grid grid-cols-1 gap-3 ${isEnterprise ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
            <label className="block">
              <span className="text-[11.5px] font-semibold text-slate-600">Name</span>
              <input type="text" value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder={isEnterprise ? "Priya Sharma" : "Riya Sharma"} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
            </label>
            <label className="block">
              <span className="text-[11.5px] font-semibold text-slate-600">{isEnterprise ? "Work email" : "Google Workspace email"}</span>
              <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder={isEnterprise ? "priya@yourcompany.com" : "riya@thyleads.com"} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg text-[13px] font-mono focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
            </label>
            <label className="block">
              <span className="text-[11.5px] font-semibold text-slate-600">Role</span>
              {isEnterprise ? (
                <select value={inviteEntRole} onChange={(e) => setInviteEntRole(e.target.value as "sdr" | "ae")} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg text-[13px] bg-white focus:outline-none focus:border-[#8B2E3A]">
                  <option value="ae">Account Executive</option>
                  {isEntAdmin && <option value="sdr">SDR</option>}
                </select>
              ) : (
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as "admin" | "pod" | "client")} className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg text-[13px] bg-white focus:outline-none focus:border-[#8B2E3A]">
                  <option value="pod">Member</option>
                  <option value="admin">Admin</option>
                  <option value="client">Client</option>
                </select>
              )}
            </label>
            {isEnterprise && (
              <label className="block">
                <span className="text-[11.5px] font-semibold text-slate-600">Region{inviteEntRole === "ae" ? "" : " (optional)"}</span>
                <input type="text" value={inviteRegion} onChange={(e) => setInviteRegion(e.target.value)} placeholder="APAC" className="w-full mt-1 px-3 py-2 border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
              </label>
            )}
          </div>
          {inviteResult && (
            <div className={`text-[12px] rounded-lg px-3 py-2 flex items-start gap-1.5 ${inviteResult.kind === "ok" ? "bg-emerald-50 border border-emerald-200 text-emerald-800" : "bg-red-50 border border-red-200 text-red-700"}`}>
              {inviteResult.kind === "ok" ? <Check size={13} className="mt-0.5 shrink-0" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0" />}
              <div>
                <p>{inviteResult.text}</p>
                {inviteResult.url && (
                  <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-[10.5px] break-all">
                    <a href={inviteResult.url} target="_blank" rel="noreferrer" className="underline">{inviteResult.url}</a>
                    <button onClick={() => navigator.clipboard.writeText(inviteResult.url || "")} className="text-slate-500 hover:text-slate-800" title="Copy link"><Copy size={11} /></button>
                  </p>
                )}
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button onClick={sendInvite} disabled={inviteBusy || !inviteName.trim() || !inviteEmail.trim()} className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50 text-white text-[13px] font-semibold rounded-lg">
              {inviteBusy ? <><Loader2 size={13} className="animate-spin" /> Sending…</> : <><Send size={13} /> Send invite</>}
            </button>
            <button onClick={() => { setShowInvite(false); setInviteResult(null); }} className="h-9 px-3 text-[13px] font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
          </div>
        </div>
      )}

      {err && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700 inline-flex items-center gap-1.5">
          <AlertTriangle size={13} /> {err}
        </div>
      )}

      {pending.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-amber-200">
            <p className="text-[13.5px] font-bold text-amber-900 inline-flex items-center gap-2">
              <UserPlus size={15} className="text-amber-700" /> {pending.length} waiting for approval
            </p>
            <span className="text-[11.5px] text-amber-800">Approve people you know · reject anyone you don&apos;t recognise</span>
          </div>
          <ul className="divide-y divide-amber-200/70">
            {pending.map((p) => (
              <li key={p.id} className="px-4 py-2.5 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-900 truncate">{p.name}</p>
                  <p className="text-[11.5px] text-slate-600 truncate"><span className="font-mono">{p.email}</span> · asked {new Date(p.createdAt).toLocaleString()}</p>
                </div>
                <button onClick={() => decidePending(p, "approve")} disabled={busyId === p.id} className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[12px] font-semibold rounded-lg">
                  <Check size={12} /> Approve
                </button>
                <button onClick={() => decidePending(p, "reject")} disabled={busyId === p.id} className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50 text-red-700 text-[12px] font-semibold rounded-lg">
                  <X size={12} /> Reject
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {tabs.map((t) => (
              <button key={t.key} onClick={() => setView(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-semibold transition-colors ${view === t.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
                {t.label}<span className="text-[10.5px] font-bold text-slate-400 tabular-nums">{t.count}</span>
              </button>
            ))}
          </div>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder={view === "companies" ? "Search companies…" : "Search name or email…"}
              className="pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-[13px] focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10 w-64"
            />
          </div>
        </div>

        {view === "companies" ? (
          shownCompanies.length === 0 ? (
            <p className="px-4 py-12 text-center text-[13px] text-slate-500">{companiesLoading ? "Loading companies…" : "No companies found."}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {shownCompanies.map((c) => (
                <li key={c.companyId} className="px-4 py-3 flex items-center gap-3 hover:bg-slate-50/60">
                  <span className="w-9 h-9 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center text-[13px] font-bold shrink-0 overflow-hidden">
                    {c.logoUrl ? <img src={c.logoUrl} alt="" className="w-full h-full object-cover" /> : (c.name || "?").charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-slate-900 truncate">{c.name}</p>
                    <p className="text-[11.5px] text-slate-500 truncate">{c.domain || "—"}{c.admin ? ` · ${c.admin.name || c.admin.email}` : ""}</p>
                  </div>
                  <span className="hidden sm:inline text-[12px] text-slate-500 tabular-nums shrink-0">{c.members}{c.seats ? ` / ${c.seats}` : ""} members</span>
                  <button onClick={() => setOpenCompany({ id: c.companyId, tab: "members" })} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shrink-0">
                    <Users size={12} /> Members
                  </button>
                  <button onClick={() => setOpenCompany({ id: c.companyId, tab: "modules" })} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] rounded-lg shrink-0">
                    <LayoutGrid size={12} /> Modules
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-[11px] font-semibold text-slate-500 bg-slate-50/70">
                <tr>
                  <th className="text-left px-4 py-2.5">Member</th>
                  <th className="text-left px-4 py-2.5">Role</th>
                  {isEnterprise && <th className="text-left px-4 py-2.5">Reports to</th>}
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-right px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && members.length === 0 ? (
                  [0, 1, 2, 3, 4].map((i) => <tr key={i}><td colSpan={cols} className="px-4 py-3"><div className="skln h-9 rounded-lg" /></td></tr>)
                ) : rows.length === 0 ? (
                  <tr><td colSpan={cols} className="text-center text-[13px] text-slate-500 py-12">No members found.</td></tr>
                ) : rows.map((m) => {
                  const isMe = m.email.toLowerCase() === (user?.email || "").toLowerCase();
                  const confirming = confirmDeleteId === m.id;
                  return (
                    <tr key={m.id} className={`group ${confirming ? "bg-red-50" : "hover:bg-slate-50/60"}`}>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-3 min-w-0">
                          <AvatarPicker
                            member={m}
                            actor={user?.email || ""}
                            canEdit={isSuperadmin}
                            onSaved={(url) => setMembers((prev) => prev.map((x) => x.id === m.id ? { ...x, avatarUrl: url } : x))}
                            onError={(msg) => { setErr(msg); showToast(msg, "err"); }}
                          />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <span className="truncate">{m.name}</span>
                              {isMe && <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#8B2E3A] bg-[#FAEFF1] px-1.5 py-px rounded">you</span>}
                            </span>
                            <span className="block text-[11.5px] text-slate-500 truncate">
                              {m.email || <span className="italic text-slate-400">no login yet{m.region ? ` · ${m.region}` : ""}</span>}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {isEntAdmin && isEnterpriseRow(m) && !m.rosterOnly && !isMe ? (
                          <select
                            value={m.entRole || "sdr"}
                            onChange={(e) => changeEntRole(m, e.target.value)}
                            disabled={busyId === m.id}
                            className={`${pill} border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 disabled:opacity-50 ${
                              m.entRole === "ent_admin" ? "bg-violet-50 text-violet-700" :
                              m.entRole === "ae" ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            <option value="ent_admin">Head of SDR</option>
                            <option value="sdr">SDR</option>
                            <option value="ae">Account Executive</option>
                          </select>
                        ) : isMe || isEnterpriseRow(m) || m.rosterOnly ? (
                          <span className={`${pill} ${isEnterpriseRow(m) ? "bg-violet-50 text-violet-700" : ROLE_TONE[m.role] || "bg-slate-100 text-slate-600"}`}>{roleLabelFor(m)}</span>
                        ) : (
                          <select
                            value={m.role}
                            onChange={(e) => changeRole(m, e.target.value)}
                            disabled={busyId === m.id}
                            className={`${pill} border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 disabled:opacity-50 ${ROLE_TONE[m.role] || "bg-slate-100 text-slate-600"}`}
                          >
                            <option value="superadmin">Super Admin</option>
                            <option value="admin">Admin</option>
                            <option value="pod">Member</option>
                            <option value="client">Client</option>
                          </select>
                        )}
                      </td>
                      {isEnterprise && (
                        <td className="px-4 py-2.5">
                          {isEnterpriseRow(m) && m.entRole === "ae" && !m.rosterOnly ? (
                            isEntAdmin ? (
                              <select
                                value={m.reportsTo || ""}
                                onChange={(e) => changeReportsTo(m, e.target.value)}
                                disabled={busyId === m.id}
                                className="text-[12px] px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 disabled:opacity-50 max-w-[200px]"
                              >
                                <option value="">Unassigned{m.region ? ` · ${m.region} only` : ""}</option>
                                {sdrOptions.map((o) => (
                                  <option key={o.email} value={o.email}>{o.name || o.email}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-[12px] text-slate-600">
                                {sdrOptions.find((o) => o.email === m.reportsTo)?.name || m.reportsTo || <span className="text-slate-400 italic">unassigned</span>}
                              </span>
                            )
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium capitalize ${m.status === "approved" ? "text-emerald-700" : m.status === "pending" ? "text-amber-700" : "text-red-700"}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${m.status === "approved" ? "bg-emerald-500" : m.status === "pending" ? "bg-amber-500" : "bg-red-500"}`} />
                          {m.status === "approved" ? "Active" : m.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {confirming ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-[12px] font-semibold text-red-700">Delete permanently?</span>
                            <button onClick={() => deletePermanently(m)} disabled={busyId === m.id} className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white text-[12px] font-semibold rounded-lg disabled:opacity-50">
                              <Check size={12} /> Yes
                            </button>
                            <button onClick={() => setConfirmDeleteId("")} className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[12px] font-semibold rounded-lg">
                              <X size={12} /> No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {isPrimarySuperadmin && m.role === "client" && (
                              <button onClick={() => setImpersonateTarget(m)} className="inline-flex items-center gap-1 px-2.5 py-1 text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] text-[12px] font-semibold rounded-lg" title={`Sign in to ${m.email}'s client portal`}>
                                <LogIn size={12} /> Login as
                              </button>
                            )}
                            {m.podId && (
                              <button onClick={() => removeFromPod(m)} disabled={busyId === m.id || isMe} className="p-1.5 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 disabled:opacity-40" title={isMe ? "You can't remove yourself" : "Remove from pod"}>
                                <UserMinus size={14} />
                              </button>
                            )}
                            {!m.rosterOnly && canRemoveMembers && (
                              <button onClick={() => setConfirmDeleteId(m.id)} disabled={busyId === m.id || isMe} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40" title={isMe ? "You can't delete yourself" : "Delete this login permanently"}>
                                <Trash2 size={14} />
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
        )}
      </div>

      <p className="text-[11.5px] text-slate-400 max-w-2xl">
        Delete removes a login permanently and frees the email to register again. Use the bin icon on a row; you&apos;ll be asked to confirm.
      </p>

      {openCompany && user?.email && (
        <CompanyMembersDrawer
          actorEmail={user.email}
          companyId={openCompany.id}
          initialTab={openCompany.tab}
          canManage={user.role === "superadmin"}
          onClose={() => setOpenCompany(null)}
          onChanged={() => void fetchCompanies()}
        />
      )}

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
                className="mt-1 w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A]"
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
            <span className="w-8 h-8 rounded-md bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center">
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
            className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10"
          />
          {error && <p className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">{error}</p>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors">Cancel</button>
          <button
            onClick={submit}
            disabled={busy || !password}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50 rounded-lg transition-colors"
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
