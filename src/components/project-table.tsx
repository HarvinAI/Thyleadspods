"use client";

import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Building2,
  Search,
  Plus,
  Check,
  X,
  Download,
  Pencil,
  Archive,
  ArchiveRestore,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { usePods } from "@/lib/pod-context";
import type { PodInfo } from "@/lib/pod-context";
import { useData, type ClientProject } from "@/lib/data-context";
import { isClevertapC4sClient, isWiseClient } from "@/lib/client-data";
import { getWeeklyTargetFromMonthly, getExpectedMeetingsToDate } from "@/lib/week-range";
import { useAuth } from "@/lib/auth-context";
import { useNotifications } from "@/lib/notification-context";
import { staticLogoForName, extractDomain, logoFromWebsite } from "@/lib/client-logo";

type HealthStatus = "red" | "amber" | "green";

function getCompletionPercent(project: ClientProject): number {
  if (project.monthlyTargetInternal === 0) return 0;
  return Math.round(((project.meetingCompleted || 0) / project.monthlyTargetInternal) * 100);
}

function getHealthStatus(percent: number): HealthStatus {
  if (percent >= 75) return "green";
  if (percent >= 50) return "amber";
  return "red";
}

const healthConfig: Record<HealthStatus, { bg: string; text: string; border: string; label: string; icon: LucideIcon; iconColor: string }> = {
  red: { bg: "bg-red-100", text: "text-red-800", border: "border-red-300", label: "At Risk", icon: AlertCircle, iconColor: "text-red-600" },
  amber: { bg: "bg-amber-100", text: "text-amber-900", border: "border-amber-400", label: "Needs Attention", icon: AlertTriangle, iconColor: "text-amber-600" },
  green: { bg: "bg-emerald-100", text: "text-emerald-800", border: "border-emerald-300", label: "On Track", icon: CheckCircle2, iconColor: "text-emerald-600" },
};

// Soft, professional chip colors assigned per member (by name) so a row of
// assigned members reads as distinct people rather than one block of amber.
// Distinct cool tones only — NOT red/green/yellow (those signal health status) and
// no purple (off-theme), so a row reads as distinct people without color clashes.
const MEMBER_CHIP_PALETTE = [
  "bg-blue-50 border-blue-200 text-blue-700",
  "bg-sky-50 border-sky-200 text-sky-700",
  "bg-cyan-50 border-cyan-200 text-cyan-700",
  "bg-teal-50 border-teal-200 text-teal-700",
  "bg-slate-100 border-slate-300 text-slate-700",
  "bg-blue-100 border-blue-300 text-blue-800",
  "bg-cyan-100 border-cyan-300 text-cyan-800",
];
function memberChipColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return MEMBER_CHIP_PALETTE[h % MEMBER_CHIP_PALETTE.length];
}

function PodDropdown({ value, onChange, pods, podMap, editable = true }: { value: string; onChange: (pod: string) => void; pods: PodInfo[]; podMap: Record<string, PodInfo>; editable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number }>({ top: 0, left: 0, maxHeight: 320 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const current = podMap[value];

  const place = useCallback(() => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const vh = window.innerHeight;
    const spaceBelow = vh - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const desired = Math.min(320, pods.length * 56 + 8);
    const openUp = spaceBelow < desired && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, openUp ? spaceAbove : spaceBelow);
    const top = openUp ? Math.max(8, rect.top - Math.min(desired, maxHeight) - 4) : rect.bottom + 4;
    setPos({ top, left: rect.left, maxHeight });
  }, [pods.length]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => place();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, place]);

  if (!editable) {
    return (
      <span className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${current?.bgLight} ${current?.text}`}>
        <span className={`w-2 h-2 rounded-full shrink-0 ${current?.color}`} />
        {current?.name ?? value}
      </span>
    );
  }

  function toggle() {
    if (!open) place();
    setOpen(!open);
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium cursor-pointer transition-colors border border-transparent hover:border-slate-200 whitespace-nowrap ${current?.bgLight ?? "bg-slate-100"} ${current?.text ?? "text-slate-600"}`}
      >
        <div className={`w-2 h-2 rounded-full shrink-0 ${current?.color ?? "bg-slate-300"}`} />
        {current?.name ?? "Unassigned"}
        <svg className={`h-4 w-4 ml-1 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className="fixed z-50 w-56 bg-white rounded-lg border border-slate-200 shadow-lg py-1 overflow-y-auto"
            style={{ top: pos.top, left: pos.left, maxHeight: pos.maxHeight }}
          >
            {pods.map((pod) => (
              <button
                key={pod.id}
                type="button"
                onClick={() => { onChange(pod.id); setOpen(false); }}
                className={`w-full text-left px-3 py-2 flex items-start gap-2.5 hover:bg-slate-50 transition-colors ${pod.id === value ? "bg-slate-50" : ""}`}
              >
                <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${pod.color}`} />
                <div>
                  <p className={`text-sm font-medium ${pod.id === value ? pod.text : "text-slate-900"}`}>{pod.name}</p>
                  <p className="text-xs text-slate-500">{pod.members.join(", ")}</p>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

const columns = [
  { key: "client", label: "Client Name", short: "Client", breakpoint: 160, defaultWidth: 200, align: "left" as const },
  { key: "members", label: "Assigned Members", short: "Members", breakpoint: 160, defaultWidth: 240, align: "left" as const },
  { key: "monthlyInt", label: "Monthly Target", short: "Monthly", breakpoint: 130, defaultWidth: 110, align: "center" as const },
  { key: "weekly", label: "Weekly Target", short: "Weekly", breakpoint: 130, defaultWidth: 100, align: "center" as const },
  { key: "completion", label: "Completion %", short: "Comp %", breakpoint: 130, defaultWidth: 260, align: "center" as const },
  { key: "achieved", label: "Target Achieved", short: "Achieved", breakpoint: 140, defaultWidth: 120, align: "center" as const },
  { key: "pipeline", label: "Pipeline", short: "Pipeline", breakpoint: 100, defaultWidth: 90, align: "center" as const },
  { key: "health", label: "Health (to date)", short: "Health", breakpoint: 130, defaultWidth: 240, align: "center" as const },
];

function RegionCell({ value, editable, onSave }: { value: string; editable: boolean; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  if (editing && editable) {
    return (
      <td className="px-6 py-4">
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => { setEditing(false); if (draft.trim() !== value) onSave(draft.trim()); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { setEditing(false); if (draft.trim() !== value) onSave(draft.trim()); }
            if (e.key === "Escape") { setDraft(value); setEditing(false); }
          }}
          placeholder="e.g. EMEA"
          className="w-full px-2 py-1 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
        />
      </td>
    );
  }
  return (
    <td className="px-6 py-4">
      <button
        onClick={() => editable && setEditing(true)}
        className={`text-sm ${value ? "text-slate-700" : "text-slate-300"} ${editable ? "hover:text-[#C94C1E]" : "cursor-default"}`}
      >
        {value || (editable ? "Set territory" : "—")}
      </button>
    </td>
  );
}

function EditableNameCell({ project, editable, onSave, href, remarkCount, staticLogoSrc, isPerson = false }: { project: ClientProject; editable: boolean; onSave: (patch: Partial<ClientProject>) => void; href: string; remarkCount: number; staticLogoSrc: string | null; isPerson?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.clientName);
  const [websiteDraft, setWebsiteDraft] = useState(project.websiteUrl || "");
  const [logoBroken, setLogoBroken] = useState(false);

  // A company gets its mark, fetched from its website. An SDR is a person: there is no
  // logo to fetch and no website to fetch one from, so their initials stand in — a
  // building icon over somebody's name reads as a company that failed to load.
  const logoSrc = isPerson ? "" : (project.logoUrl || (project.websiteUrl ? logoFromWebsite(project.websiteUrl) : "") || staticLogoSrc || "");
  const initials = (project.clientName || "")
    .trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "?";

  function open() {
    setNameDraft(project.clientName);
    setWebsiteDraft(project.websiteUrl || "");
    setEditing(true);
  }

  function commit() {
    const name = nameDraft.trim();
    const website = websiteDraft.trim();
    const patch: Partial<ClientProject> = {};
    if (name && name !== project.clientName) patch.clientName = name;
    if (website !== (project.websiteUrl || "")) {
      patch.websiteUrl = website;
      patch.logoUrl = website ? logoFromWebsite(website) : "";
    }
    if (Object.keys(patch).length > 0) onSave(patch);
    setEditing(false);
  }

  return (
    <td className="px-6 py-4 overflow-hidden">
      <div className="flex items-center gap-3 min-w-0">
        {logoSrc && !logoBroken ? (
          <img src={logoSrc} alt={project.clientName} onError={() => setLogoBroken(true)} className="w-8 h-8 rounded-md object-contain bg-white border border-slate-200 shrink-0" />
        ) : isPerson ? (
          <div className="w-8 h-8 rounded-full bg-[#FEF3EE] border border-[#FDDECB] flex items-center justify-center text-[#C94C1E] text-[11px] font-bold shrink-0" title={project.clientName}>
            {initials}
          </div>
        ) : (
          <div className="w-8 h-8 rounded-md bg-[#FEF3EE] border border-[#FDDECB] flex items-center justify-center text-[#C94C1E] shrink-0">
            <Building2 size={16} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 group/name">
            <Link href={href} className="font-medium text-slate-900 hover:text-[#C94C1E] truncate transition-colors">{project.clientName}</Link>
            {editable && (
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); open(); }}
                title="Edit company name + website"
                className="p-1 rounded hover:bg-[#C94C1E]/10 text-slate-400 hover:text-[#C94C1E] transition-colors opacity-0 group-hover/name:opacity-100 shrink-0"
              >
                <Pencil size={11} />
              </button>
            )}
            {remarkCount > 0 && (
              <span className="text-[9px] text-[#C94C1E] bg-[#C94C1E]/10 px-1.5 py-0.5 rounded-full font-semibold shrink-0">{remarkCount} remark{remarkCount > 1 ? "s" : ""}</span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 font-mono">{project.clientId}</p>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40" onClick={() => setEditing(false)}>
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-slate-900 mb-1">Edit company</h3>
            <p className="text-xs text-slate-500 mb-4">Update the name and add a website — we&apos;ll fetch the favicon via <code className="font-mono text-[10px] bg-slate-100 px-1 py-0.5 rounded">google.com/s2/favicons</code> automatically.</p>

            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1.5">Company name</label>
            <input
              type="text"
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEditing(false); }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 mb-4"
            />

            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1.5">Website (used for logo)</label>
            <input
              type="text"
              value={websiteDraft}
              onChange={(e) => setWebsiteDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEditing(false); }}
              placeholder="e.g. pazo.com or https://www.pazo.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 mb-1"
            />
            {websiteDraft.trim() && (
              <div className="flex items-center gap-2 mb-3 mt-2 p-2 bg-slate-50 rounded-md">
                <img src={logoFromWebsite(websiteDraft)} alt="preview" className="w-7 h-7 rounded object-contain bg-white border border-slate-200" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                <div className="text-[10px] text-slate-500 break-all">Logo preview from <span className="font-mono">{extractDomain(websiteDraft)}</span></div>
              </div>
            )}

            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-md">Cancel</button>
              <button type="button" onClick={commit} className="px-3 py-1.5 text-sm font-medium bg-[#C94C1E] hover:bg-[#A93D18] text-white rounded-md">Save</button>
            </div>
          </div>
        </div>
      )}
    </td>
  );
}

function AssignedMembersCell({ members, editable, onSave }: { members: string[]; editable: boolean; onSave: (members: string[]) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(members);
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState<{ id: string; name: string; email: string; role: string }[]>([]);
  const { user } = useAuth();

  function open() {
    setDraft(members);
    setEditing(true);
    setSearch("");
  }
  function commit() {
    onSave(draft);
    setEditing(false);
  }
  function cancel() {
    setEditing(false);
  }

  useEffect(() => {
    if (!editing || !user?.email) return;
    if (user.role !== "admin" && user.role !== "superadmin") return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setUsers(data.users || []);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [editing, user?.email, user?.role]);

  return (
    <td className="px-6 py-4 overflow-hidden">
      {members.length === 0 ? (
        editable ? (
          <button onClick={open} className="text-xs text-slate-400 hover:text-[#C94C1E] inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-slate-300 hover:border-[#C94C1E]">
            <Plus size={11} /> Assign
          </button>
        ) : <span className="text-xs text-slate-400">—</span>
      ) : (
        <div className="flex items-center gap-1.5 flex-wrap">
          {members.slice(0, 3).map((m) => (
            <span key={m} className={`inline-flex items-center px-2 py-0.5 border rounded-md text-[11px] font-semibold ${memberChipColor(m)}`}>{m}</span>
          ))}
          {members.length > 3 && (
            <span className="text-[10px] text-slate-500 font-semibold">+{members.length - 3}</span>
          )}
          {editable && (
            <button onClick={open} className="p-1 rounded text-slate-400 hover:text-[#C94C1E] hover:bg-slate-100" title="Edit assigned members">
              <Pencil size={11} />
            </button>
          )}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40" onClick={cancel}>
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md p-5 max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-slate-900 mb-1">Assign members</h3>
            <p className="text-xs text-slate-500 mb-4">Pick the people who actually handle this client. They&apos;ll see it in their pod dashboard regardless of which pod they belong to.</p>

            {draft.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-3">
                {draft.map((m) => (
                  <span key={m} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#FEF3EE] border border-[#FBBA93] rounded text-[11px] text-[#832F13]">
                    {m}
                    <button onClick={() => setDraft((prev) => prev.filter((x) => x !== m))} className="text-slate-400 hover:text-red-600">×</button>
                  </span>
                ))}
              </div>
            )}

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or email…"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 mb-2"
              autoFocus
            />

            <div className="border border-slate-200 rounded max-h-64 overflow-y-auto">
              {(() => {
                const q = search.trim().toLowerCase();
                const candidates = users
                  .filter((u) => ["pod", "admin", "superadmin"].includes(u.role))
                  .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
                if (candidates.length === 0) {
                  return <div className="px-2 py-3 text-[11px] text-slate-400 text-center">{users.length === 0 ? "Loading users…" : "No matches"}</div>;
                }
                return candidates.map((u) => {
                  const firstName = u.name.split(" ")[0];
                  const isSelected = draft.some((m) => m.toLowerCase() === firstName.toLowerCase() || m.toLowerCase() === u.name.toLowerCase());
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        if (isSelected) {
                          setDraft((prev) => prev.filter((m) => m.toLowerCase() !== firstName.toLowerCase() && m.toLowerCase() !== u.name.toLowerCase()));
                        } else {
                          setDraft((prev) => [...prev, firstName]);
                        }
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors ${isSelected ? "bg-[#FEF3EE]" : ""}`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{u.name}</p>
                        <p className="text-[10px] text-slate-500 truncate font-mono">{u.email}</p>
                      </div>
                      {isSelected ? (
                        <span className="text-[10px] font-semibold text-[#C94C1E] shrink-0">Assigned ✓</span>
                      ) : (
                        <span className="text-[10px] font-semibold text-slate-400 shrink-0">+ Add</span>
                      )}
                    </button>
                  );
                });
              })()}
            </div>

            <div className="flex justify-end gap-2 mt-4">
              <button onClick={cancel} className="px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-md">Cancel</button>
              <button onClick={commit} className="px-3 py-1.5 text-sm font-medium bg-[#C94C1E] hover:bg-[#A93D18] text-white rounded-md">Save ({draft.length})</button>
            </div>
          </div>
        </div>
      )}
    </td>
  );
}

function EditableTargetCell({ value, editable, onSave }: { value: number; editable: boolean; onSave: (v: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  if (!editable || !editing) {
    return (
      <td
        className={`px-3 py-4 text-center tabular-nums font-medium text-slate-900 overflow-hidden truncate ${editable ? "cursor-pointer hover:bg-[#C94C1E]/5 transition-colors" : ""}`}
        onDoubleClick={() => { if (editable) { setDraft(String(value)); setEditing(true); } }}
        title={editable ? "Double-click to edit" : undefined}
      >
        {value}
      </td>
    );
  }

  return (
    <td className="px-2 py-2 overflow-hidden">
      <input
        type="number"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { onSave(Number(draft) || 0); setEditing(false); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { onSave(Number(draft) || 0); setEditing(false); }
          if (e.key === "Escape") setEditing(false);
        }}
        className="w-full px-3 py-2 text-center text-sm font-medium border-2 border-[#C94C1E] rounded-lg bg-white focus:outline-none tabular-nums"
      />
    </td>
  );
}

interface ProjectTableProps {
  selectedMonths: string[];
  selectedYear: number;
}

export default function ProjectTable({ selectedMonths, selectedYear }: ProjectTableProps) {
  const { pods, podMap } = usePods();
  const { projects, addProject, updateProject, details } = useData();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  // An enterprise workspace lists people and their territories, not clients and staff.
  const isEnterprise = user?.accountType === "enterprise";
  const isEntAdmin = isEnterprise && user?.entRole === "ent_admin";
  const { addNotification } = useNotifications();
  const [searchTerm, setSearchTerm] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [projectRemarkCounts, setProjectRemarkCounts] = useState<Record<string, number>>({});
  const archivedCount = useMemo(() => projects.filter((p) => p.archived).length, [projects]);

  function handleArchive(project: ClientProject, archived: boolean) {
    if (archived && !confirm(`Archive "${project.clientName}"? It will move to Archived and be hidden from the active list. You can restore it anytime.`)) return;
    updateProject(project.id, { archived, archivedAt: archived ? new Date().toISOString() : "" });
  }

  const projectStats = useMemo(() => {
    if (selectedMonths.length === 0) return null;
    const stats: Record<string, { completed: number; booked: number }> = {};
    for (const [projectId, list] of Object.entries(details)) {
      const filtered = list.filter((d) => selectedMonths.includes(d.month) && d.year === selectedYear);
      stats[projectId] = {
        completed: filtered.filter((d) => d.meetingStatus === "done").length,
        booked: filtered.filter((d) => d.meetingStatus === "scheduled").length,
      };
    }
    return stats;
  }, [details, selectedMonths, selectedYear]);

  const projectPipelineCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [projectId, list] of Object.entries(details)) {
      const filtered = selectedMonths.length === 0
        ? list
        : list.filter((d) => selectedMonths.includes(d.month) && d.year === selectedYear);
      counts[projectId] = filtered.filter((d) => d.meetingStatus === "pipeline").length;
    }
    return counts;
  }, [details, selectedMonths, selectedYear]);

  // Which clients to show for the selected month(s):
  //  - past months → clients that had Meeting Details activity that month
  //  - current/future month → every currently-active (non-archived) client, since an
  //    active client may not have booked a meeting this month yet.
  const monthScope = useMemo(() => {
    if (selectedMonths.length === 0) return null;
    const hasData = new Set<string>();
    for (const [projectId, list] of Object.entries(details)) {
      if (list.some((d) => selectedMonths.includes(d.month) && d.year === selectedYear)) hasData.add(projectId);
    }
    const now = new Date();
    const curIdx = now.getMonth();
    const curYear = now.getFullYear();
    const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const includesCurrentOrFuture = selectedMonths.some((m) => {
      const mi = MONTHS.indexOf(m);
      return selectedYear > curYear || (selectedYear === curYear && mi >= curIdx);
    });
    return { hasData, includesCurrentOrFuture };
  }, [details, selectedMonths, selectedYear]);

  const projectSignupDoneCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [projectId, list] of Object.entries(details)) {
      const filtered = selectedMonths.length === 0
        ? list
        : list.filter((d) => selectedMonths.includes(d.month) && d.year === selectedYear);
      counts[projectId] = filtered.filter((d) => d.meetingStatus === "signupCompleted").length;
    }
    return counts;
  }, [details, selectedMonths, selectedYear]);

  function getFilteredSignupDone(project: ClientProject): number {
    return projectSignupDoneCounts[project.id] || 0;
  }
  /**
   * What "achieved" means depends on what the client is paying for.
   *
   * For most, a held meeting is the deliverable. For CT C4S and Wise it is a completed
   * signup — the meeting is a step on the way, not the outcome, so counting meetings
   * credited them for work they had not finished and their Achieved column never matched
   * the number either side was actually tracking.
   *
   * Both read the same underlying status; "Signup Done" and "Signup Completed" are two
   * names for it rather than two things.
   */
  function measuresSignups(project: ClientProject): boolean {
    return isClevertapC4sClient(project.clientName, project.id) || isWiseClient(project.clientName);
  }

  function achievedFor(project: ClientProject): { value: number; isSignup: boolean } {
    if (measuresSignups(project)) return { value: getFilteredSignupDone(project), isSignup: true };
    return { value: getFilteredCompleted(project), isSignup: false };
  }

  function getFilteredCompleted(project: ClientProject): number {
    if (!projectStats) return project.meetingCompleted || 0;
    return projectStats[project.id]?.completed || 0;
  }

  function getFilteredBooked(project: ClientProject): number {
    if (!projectStats) return project.meetingBooked || 0;
    return projectStats[project.id]?.booked || 0;
  }

  function getWeeklyTarget(project: ClientProject): number {
    return getWeeklyTargetFromMonthly(project.monthlyTargetInternal);
  }

  function getFilteredPipeline(project: ClientProject): number {
    return projectPipelineCounts[project.id] || 0;
  }

  useEffect(() => {
    let ignore = false;
    (async () => {
      const counts: Record<string, number> = {};
      await Promise.all(projects.map(async (p) => {
        try {
          const res = await fetch(`/api/portal/meetings?projectId=${p.id}`);
          const data = await res.json();
          const remarks = data.remarks || {};
          counts[p.id] = Object.values(remarks).filter((r) => (r as { remark: string }).remark).length;
        } catch {}
      }));
      if (!ignore) setProjectRemarkCounts(counts);
    })();
    return () => { ignore = true; };
  }, [projects]);
  const [newClient, setNewClient] = useState({ clientName: "", monthlyTargetInternal: "" });
  const [newClientMembers, setNewClientMembers] = useState<string[]>([]);
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [memberPickerSearch, setMemberPickerSearch] = useState("");
  const [newSdrTerritory, setNewSdrTerritory] = useState("");
  const [allUsersForForm, setAllUsersForForm] = useState<{ id: string; name: string; email: string; role: string }[]>([]);

  useEffect(() => {
    if (!showAddForm || !isAdmin || !user?.email) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setAllUsersForForm(data.users || []);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [showAddForm, isAdmin, user?.email]);
  const [colWidths, setColWidths] = useState<number[]>(columns.map((c) => c.defaultWidth));
  const dragRef = useRef<{ colIndex: number; startX: number; startWidth: number } | null>(null);

  const onMouseDown = useCallback((colIndex: number, e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = { colIndex, startX: e.clientX, startWidth: colWidths[colIndex] };

    const onMouseMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const diff = ev.clientX - dragRef.current.startX;
      const newWidth = Math.max(80, dragRef.current.startWidth + diff);
      setColWidths((prev) => {
        const next = [...prev];
        next[dragRef.current!.colIndex] = newWidth;
        return next;
      });
    };

    const onMouseUp = () => {
      dragRef.current = null;
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, [colWidths]);

  function handlePodChange(projectId: string, newPodId: string) {
    const proj = projects.find((p) => p.id === projectId);
    const newPod = podMap[newPodId];
    updateProject(projectId, { assignedPod: newPodId });
    if (proj && newPod) {
      const actorName = user?.name || user?.email?.split("@")[0] || "Someone";
      const actorRoleLabel = user?.role === "superadmin" ? "Superadmin" : user?.role === "admin" ? "Admin" : "User";
      addNotification(`${actorName} (${actorRoleLabel}) assigned "${proj.clientName}" to you`, "pod", newPodId);
      addNotification(`${actorName} (${actorRoleLabel}) reassigned "${proj.clientName}" to ${newPod.name}`, "admin");
    }
  }

  const filteredProjects = projects
    .filter((p) => (showArchived ? p.archived : !p.archived))
    // Month scope applies only to the active list — the archive shows every archived project.
    .filter((p) => showArchived || !monthScope || monthScope.hasData.has(p.id) || (monthScope.includesCurrentOrFuture && !p.archived))
    .filter((p) => p.clientName.toLowerCase().includes(searchTerm.toLowerCase()))
    .slice()
    .sort((a, b) => {
      const aNum = Number((a.clientId || "").replace(/[^0-9]/g, ""));
      const bNum = Number((b.clientId || "").replace(/[^0-9]/g, ""));
      if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) return aNum - bNum;
      return (a.clientId || "").localeCompare(b.clientId || "");
    });

  function handleAddClient() {
    if (!newClient.clientName.trim()) return;
    const nextNum = projects.length + 1;

    const inferredPodIds = new Set<string>();
    for (const m of newClientMembers) {
      const lc = m.toLowerCase();
      for (const pod of pods) {
        if (pod.members.some((pm) => pm.toLowerCase() === lc || pm.split(" ")[0].toLowerCase() === lc)) {
          inferredPodIds.add(pod.id);
        }
      }
    }
    const primaryPodId = inferredPodIds.size > 0 ? Array.from(inferredPodIds)[0] : "";

    const monthlyInt = Number(newClient.monthlyTargetInternal) || 0;
    // An SDR row belongs to the company that created it. Without the marker it would be
    // written as one of the agency's own clients and appear on our dashboard — the exact
    // leak the tenancy scoping exists to prevent, introduced from the other end.
    const entCompanyId = isEnterprise ? (user?.companyId || "") : "";
    const project: ClientProject = {
      id: isEnterprise ? `${entCompanyId}__${Date.now().toString(36)}` : `p${Date.now()}`,
      // For an SDR the territory lives where a client's code would — same column, and it
      // is what the Region cell reads and edits.
      clientId: isEnterprise ? newSdrTerritory.trim() : `CLT-${1000 + nextNum}`,
      clientName: newClient.clientName.trim(),
      assignedPod: isEnterprise ? "" : primaryPodId,
      assignedMembers: isEnterprise ? [newClient.clientName.trim()] : newClientMembers,
      ...(isEnterprise ? { companyId: entCompanyId } : {}),
      monthlyTargetExternal: monthlyInt,
      weeklyTargetExternal: getWeeklyTargetFromMonthly(monthlyInt),
      monthlyTargetInternal: monthlyInt,
      targetsAchieved: 0,
      meetingCompleted: 0,
      meetingBooked: 0,
    };
    addProject(project);
    setNewSdrTerritory("");

    const actorName = user?.name || user?.email?.split("@")[0] || "Someone";
    const actorRoleLabel = user?.role === "superadmin" ? "Superadmin" : user?.role === "admin" ? "Admin" : "User";
    const memberLabel = newClientMembers.length > 0 ? newClientMembers.join(", ") : "the team";
    for (const podId of inferredPodIds) {
      addNotification(`${actorName} (${actorRoleLabel}) assigned a new client "${project.clientName}" to you`, "pod", podId);
    }
    addNotification(`${actorName} (${actorRoleLabel}) added "${project.clientName}" — assigned to ${memberLabel}`, "admin");

    setNewClient({ clientName: "", monthlyTargetInternal: "" });
    setNewClientMembers([]);
    setMemberPickerSearch("");
    setMemberPickerOpen(false);
    setShowAddForm(false);
  }

  function exportProjects() {
    const headers = ["Client ID", "Client Name", "Members", "Monthly Target", "Weekly Target", "Achieved", "Completion %", "Pipeline", "Health"];
    const rows = filteredProjects.map((p) => {
      const achieved = achievedFor(p).value;
      const pct = p.monthlyTargetInternal > 0 ? Math.round((achieved / p.monthlyTargetInternal) * 100) : 0;
      const expectedToDate = getExpectedMeetingsToDate(p.monthlyTargetInternal);
      const healthPct = expectedToDate === 0 ? 0 : Math.round((achieved / expectedToDate) * 100);
      const health = healthPct >= 75 ? "On Track" : healthPct >= 50 ? "Needs Attention" : "At Risk";
      const weekly = getWeeklyTargetFromMonthly(p.monthlyTargetInternal);
      const members = (p.assignedMembers || []).join(" · ");
      const pipeline = getFilteredPipeline(p);
      return [p.clientId, p.clientName, members, String(p.monthlyTargetInternal), String(weekly), String(achieved), `${pct}%`, String(pipeline), health];
    });
    const csv = [headers.join(","), ...rows.map((r) => r.map((v) => v.includes(",") ? `"${v}"` : v).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "projects.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">{user?.accountType === "enterprise" ? "Team Projects" : "Client Projects"}</h2>
          <p className="text-xs text-slate-400 mt-0.5">{filteredProjects.length} of {projects.length} projects</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              // The heading right above already says "Team Projects" here; a company using
              // the platform for its own outbound has no clients to search.
              placeholder={isEnterprise ? "Search SDRs..." : "Search clients..."}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-64 pl-9 pr-4 py-2 bg-white border border-slate-200/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E] transition-all shadow-sm"
            />
          </div>
          {/* No "Add SDR" here. People join a company by being invited from the Team tab —
              that is where a role and a region are set and where the invitation is sent.
              Creating a bare project row from the dashboard made a second, thinner way in
              that produced a teammate with no login and no standing. */}
          {!isEnterprise && isAdmin && (
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="flex items-center gap-2 px-4 py-2 bg-[#C94C1E] hover:bg-[#A93D18] text-white rounded-xl text-sm font-medium transition-colors shadow-sm"
            >
              {showAddForm ? <X size={15} /> : <Plus size={15} />}
              {showAddForm ? "Cancel" : "Add Client"}
            </button>
          )}
          {(isAdmin || archivedCount > 0) && (
            <button onClick={() => setShowArchived((v) => !v)} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all shadow-sm border ${showArchived ? "bg-[#C94C1E] text-white border-[#C94C1E]" : "bg-white border-slate-200/80 text-slate-600 hover:bg-slate-50 hover:border-slate-300"}`} title={showArchived ? "Show active clients" : "Show archived clients"}>
              {showArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              {showArchived ? "Active clients" : `Archived${archivedCount > 0 ? ` (${archivedCount})` : ""}`}
            </button>
          )}
          <button onClick={exportProjects} className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200/80 text-slate-600 rounded-xl text-sm font-medium hover:bg-slate-50 hover:border-slate-300 transition-all shadow-sm">
            <Download size={15} />
            Export CSV
          </button>
        </div>
      </div>

      {showAddForm && isAdmin && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-5 space-y-4">
          <p className="text-sm font-semibold text-slate-700">{isEnterprise ? "New SDR" : "New Client"}</p>
          <div className={isEnterprise ? "grid grid-cols-1 md:grid-cols-3 gap-3" : "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3"}>
            <input
              placeholder={isEnterprise ? "SDR Name" : "Client Name"}
              value={newClient.clientName}
              onChange={(e) => setNewClient({ ...newClient, clientName: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
            />
            {isEnterprise ? (
              // A territory, not a roster: an SDR row belongs to one person, so there is
              // nobody to assign to it.
              <input
                placeholder="Territory"
                value={newSdrTerritory}
                onChange={(e) => setNewSdrTerritory(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
              />
            ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMemberPickerOpen((v) => !v)}
                className="w-full text-left px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white hover:border-[#C94C1E] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E] flex items-center justify-between gap-2"
              >
                <span className={newClientMembers.length === 0 ? "text-slate-400" : "text-slate-800"}>
                  {newClientMembers.length === 0 ? "Assign members" : `${newClientMembers.length} member${newClientMembers.length === 1 ? "" : "s"}`}
                </span>
                <span className="text-slate-400 text-xs">▾</span>
              </button>
              {memberPickerOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMemberPickerOpen(false)} />
                  <div className="absolute z-50 mt-1 left-0 right-0 bg-white border border-slate-200 rounded-lg shadow-lg max-h-72 overflow-hidden flex flex-col">
                    {newClientMembers.length > 0 && (
                      <div className="px-2 py-1.5 border-b border-slate-100 flex flex-wrap gap-1">
                        {newClientMembers.map((m) => (
                          <span key={m} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#FEF3EE] border border-[#FBBA93] rounded text-[10px] text-[#832F13]">
                            {m}
                            <button type="button" onClick={() => setNewClientMembers((prev) => prev.filter((x) => x !== m))} className="text-slate-400 hover:text-red-600">×</button>
                          </span>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      autoFocus
                      value={memberPickerSearch}
                      onChange={(e) => setMemberPickerSearch(e.target.value)}
                      placeholder="Search by name or email…"
                      className="px-3 py-2 text-xs border-b border-slate-100 focus:outline-none"
                    />
                    <div className="overflow-y-auto flex-1">
                      {(() => {
                        const q = memberPickerSearch.trim().toLowerCase();
                        const candidates = allUsersForForm
                          .filter((u) => ["pod", "admin", "superadmin"].includes(u.role))
                          .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
                        if (candidates.length === 0) {
                          return <div className="px-2 py-3 text-[11px] text-slate-400 text-center">{allUsersForForm.length === 0 ? "Loading users…" : "No matches"}</div>;
                        }
                        return candidates.map((u) => {
                          const firstName = u.name.split(" ")[0];
                          const isSelected = newClientMembers.some((m) => m.toLowerCase() === firstName.toLowerCase() || m.toLowerCase() === u.name.toLowerCase());
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  setNewClientMembers((prev) => prev.filter((m) => m.toLowerCase() !== firstName.toLowerCase() && m.toLowerCase() !== u.name.toLowerCase()));
                                } else {
                                  setNewClientMembers((prev) => [...prev, firstName]);
                                }
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors ${isSelected ? "bg-[#FEF3EE]" : ""}`}
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 truncate">{u.name}</p>
                                <p className="text-[10px] text-slate-500 truncate font-mono">{u.email}</p>
                              </div>
                              {isSelected ? (
                                <span className="text-[10px] font-semibold text-[#C94C1E] shrink-0">Assigned ✓</span>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-400 shrink-0">+ Add</span>
                              )}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>
                </>
              )}
            </div>
            )}
            <input
              type="number"
              placeholder="Monthly Target"
              value={newClient.monthlyTargetInternal}
              onChange={(e) => setNewClient({ ...newClient, monthlyTargetInternal: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]"
            />
          </div>
          <button onClick={handleAddClient} className="flex items-center gap-1.5 px-4 py-2 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-sm font-medium rounded-lg transition-colors">
            <Check size={14} /> {isEnterprise ? "Add SDR" : "Add Client"}
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="text-sm text-left w-full [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0" style={{ tableLayout: "fixed", minWidth: colWidths.reduce((a, b) => a + b, 0) }}>
              <colgroup>
                {colWidths.map((w, i) => (
                  <col key={i} style={{ width: w }} />
                ))}
              </colgroup>
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200">
                  {columns.map((col, i) => {
                    const label = isEnterprise
                      ? (col.key === "client" ? "SDR Name" : col.key === "members" ? "Assigned Region/Territory" : col.label)
                      : col.label;
                    const short = isEnterprise
                      ? (col.key === "client" ? "SDR" : col.key === "members" ? "Region" : col.short)
                      : col.short;
                    return (
                    <th
                      key={col.key}
                      title={label}
                      className={`relative ${col.align === "center" ? "px-3" : "px-6"} py-4 font-semibold text-slate-600 text-xs uppercase tracking-wider overflow-hidden text-ellipsis whitespace-nowrap ${
                        col.align === "center" ? "text-center" : "text-left"
                      }`}
                    >
                      {colWidths[i] < col.breakpoint ? short : label}
                      <div
                        onMouseDown={(e) => onMouseDown(i, e)}
                        className="absolute right-0 top-2 bottom-2 w-0.75 cursor-col-resize rounded-full bg-slate-200 hover:bg-[#A93D18] active:bg-[#C94C1E] transition-colors"
                      />
                    </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProjects.map((project) => {
                  // Completion and health measure progress toward the SAME monthly target
                  // the Achieved column reports against, so they have to count the same
                  // thing. Reading meetings here while Achieved read signups made a Wise or
                  // CT C4S row disagree with itself.
                  const achievedNow = achievedFor(project).value;
                  const booked = getFilteredBooked(project);
                  const percent = project.monthlyTargetInternal === 0 ? 0 : Math.round((achievedNow / project.monthlyTargetInternal) * 100);
                  const weeklyTarget = getWeeklyTarget(project);
                  const expectedToDate = getExpectedMeetingsToDate(project.monthlyTargetInternal);
                  const healthPct = expectedToDate === 0 ? 0 : Math.round((achievedNow / expectedToDate) * 100);
                  const completionStatus = getHealthStatus(percent);
                  const health = getHealthStatus(healthPct);
                  const hc = healthConfig[health];
                  const StatusIcon = hc.icon;
                  return (
                    <tr
                      key={project.id}
                      className="hover:bg-slate-50/80 transition-colors group"
                    >
                      <EditableNameCell
                        project={project}
                        editable={isAdmin}
                        onSave={(patch) => updateProject(project.id, patch)}
                        href={`/client/${project.id}`}
                        remarkCount={projectRemarkCounts[project.id] || 0}
                        staticLogoSrc={staticLogoForName(project.clientName)}
                        isPerson={isEnterprise}
                      />

                      {isEnterprise ? (
                        // The column is the SDR's territory, so it holds one editable
                        // value rather than a roster of people.
                        <RegionCell
                          value={project.clientId || ""}
                          editable={isEntAdmin}
                          onSave={(region) => updateProject(project.id, { clientId: region })}
                        />
                      ) : (
                        <AssignedMembersCell
                          members={project.assignedMembers || []}
                          editable={isAdmin}
                          onSave={(members) => updateProject(project.id, { assignedMembers: members })}
                        />
                      )}

                      <EditableTargetCell value={project.monthlyTargetInternal} editable={isAdmin} onSave={(v) => updateProject(project.id, { monthlyTargetInternal: v })} />
                      <EditableTargetCell value={weeklyTarget} editable={false} onSave={() => {}} />

                      <td className="px-3 py-4 overflow-hidden">
                        <div className="flex items-center gap-2 min-w-0" title={`${achievedNow} of ${project.monthlyTargetInternal} monthly target (${percent}%)`}>
                          <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ease-out ${
                                completionStatus === "green" ? "bg-emerald-500" : completionStatus === "amber" ? "bg-[#E56B2C]" : "bg-rose-500"
                              }`}
                              style={{ width: `${Math.min(percent, 100)}%` }}
                            />
                          </div>
                          <span className="text-sm font-semibold text-slate-700 shrink-0 tabular-nums">
                            {percent}%
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-4 text-center overflow-hidden">
                        {(() => {
                          const ach = achievedFor(project);
                          return (
                            <>
                              <span className="text-base font-semibold text-slate-900 tabular-nums" title={ach.isSignup ? `${ach.value} signups completed of ${project.monthlyTargetInternal} monthly target` : `${ach.value} meetings held of ${project.monthlyTargetInternal} monthly target`}>
                                {ach.value}/{project.monthlyTargetInternal || "?"}
                              </span>
                              {!ach.isSignup && booked > 0 && (
                                <span className="text-[10px] text-amber-500 font-medium ml-1.5">+{booked}</span>
                              )}
                            </>
                          );
                        })()}
                      </td>

                      <td className="px-3 py-4 text-center overflow-hidden">
                        {(() => {
                          const pipelineCount = getFilteredPipeline(project);
                          return pipelineCount > 0 ? (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold border bg-blue-50 text-blue-700 border-blue-200 tabular-nums"
                              title={`${pipelineCount} pipeline lead${pipelineCount === 1 ? "" : "s"} ${selectedMonths.length === 0 ? "in total" : `in ${selectedMonths.join(", ")} ${selectedYear}`}`}
                            >
                              {pipelineCount}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-300 tabular-nums">0</span>
                          );
                        })()}
                      </td>

                      <td className="px-3 py-4 overflow-hidden">
                        <div className="flex justify-center items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border whitespace-nowrap ${hc.bg} ${hc.text} ${hc.border}`}
                            title={expectedToDate === 0 ? "No monthly target set" : `${achievedNow} of ${expectedToDate} expected by today (${healthPct}%)`}
                          >
                            <StatusIcon size={14} className={`shrink-0 ${hc.iconColor}`} />
                            <span className="truncate">{hc.label} · {achievedNow}/{expectedToDate || "?"} <span className="opacity-60">today</span></span>
                          </span>
                          {isAdmin && (
                            <button
                              onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleArchive(project, !project.archived); }}
                              className="shrink-0 p-1 rounded text-slate-400 hover:text-[#C94C1E] hover:bg-slate-100 opacity-0 group-hover:opacity-100 transition-opacity"
                              title={project.archived ? "Restore client" : "Archive client"}
                            >
                              {project.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredProjects.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-slate-500">
                      No projects found matching &ldquo;{searchTerm}&rdquo;
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
  );
}
