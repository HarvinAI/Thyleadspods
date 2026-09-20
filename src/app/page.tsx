"use client";

import { useState, useMemo, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess, firstAccessibleHref } from "@/lib/admin-tabs";
import { usePods } from "@/lib/pod-context";
import { useData } from "@/lib/data-context";
import ProjectTable from "@/components/project-table";
import CommandCenter from "@/components/command-center/command-center";
import DashboardHeader from "@/components/dashboard-header";
import StatCards from "@/components/stat-cards";
import PodDashboard from "@/components/pod-dashboard";
import SendPortalCredentials from "@/components/send-portal-credentials";
import { Eye, Sparkles, Loader2, BarChart3 } from "lucide-react";
import { sdrWorkspaceId } from "@/lib/sdr-workspace";

export default function Dashboard() {
  const { user } = useAuth();
  const { pods } = usePods();
  const { details, projects, refresh } = useData();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryAs = searchParams.get("as") || "";
  const viewAsMember = queryAs || null;
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() => [new Date().toLocaleString("en-US", { month: "long" })]);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());

  const allMembers = useMemo(() => {
    const m = new Map<string, { firstName: string; podName: string }>();
    for (const pod of pods) {
      for (const member of pod.members) {
        const key = member.split(" ")[0];
        if (!m.has(key.toLowerCase())) m.set(key.toLowerCase(), { firstName: key, podName: pod.name });
      }
    }
    for (const p of projects) {
      for (const member of p.assignedMembers || []) {
        const key = member.split(" ")[0];
        if (!m.has(key.toLowerCase())) m.set(key.toLowerCase(), { firstName: key, podName: "" });
      }
    }
    return Array.from(m.values()).sort((a, b) => a.firstName.localeCompare(b.firstName));
  }, [pods, projects]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    Object.values(details).forEach((list) =>
      list.forEach((d) => years.add(d.year))
    );
    if (years.size === 0) years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  }, [details]);

  // Enterprise users see their own team, not the agency's client roster. The table and
  // every downstream screen are the same ones the agency uses — an SDR is simply a
  // project whose "client" is a person.
  const isEnterprise = user?.accountType === "enterprise";
  // An SDR does not have a dashboard separate from their book — the book IS the dashboard.
  // Their home is the meeting table in their own workspace, and the sidebar's sections hang
  // off the same project, so landing anywhere else is a detour through a screen that only
  // ever showed them one row: themselves.
  const isEntSdr = isEnterprise && user?.entRole === "sdr";
  const sdrHome = isEntSdr ? sdrWorkspaceId(projects, user) : "";
  // The head of sales runs the team, so their home is the Command Center — the read on
  // the whole floor — rather than the roster table every other role starts from.
  const isEntHead = isEnterprise && user?.entRole === "ent_admin";

  const dashboardHidden = !!user && !isEnterprise && !hasTabAccess(user.role, user.accessTabs, "dashboard");
  useEffect(() => {
    if (user && dashboardHidden) router.replace(firstAccessibleHref(user.role, user.accessTabs));
  }, [user, dashboardHidden, router]);

  // Waiting for the project list to arrive before redirecting: sending them to /client/
  // with an empty id lands on a page that cannot exist.
  useEffect(() => {
    if (sdrHome) router.replace(`/client/${sdrHome}?tab=meetings`);
  }, [sdrHome, router]);

  if (!user) return null;
  if (dashboardHidden) return null;
  if (isEntSdr) return null;
  if (isEntHead) return <CommandCenter />;

  // Every member (pod role) gets the member dashboard — only their assigned
  // projects, with an empty state if none — never the admin Project Overview.
  // Members without a pod assignment still land here (not the admin view).
  // Enterprise members carry role "pod" so that signing up never implies an agency
  // grant — but their dashboard is the full project view, scoped to their own company,
  // not the agency's member workspace.
  if (user.role === "pod" && !isEnterprise) {
    return <PodDashboard podId={user.podId || ""} userName={user.name} />;
  }

  function impersonate(firstName: string | null) {
    if (firstName) {
      router.replace(`/?as=${encodeURIComponent(firstName)}`);
    } else {
      router.replace(`/`);
    }
  }

  if (viewAsMember) {
    const memberPod = pods.find((p) => p.members.some((m) => m.toLowerCase() === viewAsMember.toLowerCase() || m.split(" ")[0].toLowerCase() === viewAsMember.toLowerCase()));
    return (
      <div className="min-h-full">
        <div className="px-8 pt-6 flex items-center justify-between gap-4 flex-wrap">
          <button onClick={() => impersonate(null)} className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-[#C94C1E] transition-colors">
            ← Back to Admin Dashboard
          </button>
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-[#C94C1E]" />
            <span className="text-xs font-semibold text-[#C94C1E]">Viewing as Member</span>
            <select
              value={viewAsMember}
              onChange={(e) => impersonate(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-[#C94C1E]/5 border border-[#C94C1E]/20 rounded-lg text-[#C94C1E] focus:outline-none"
            >
              {allMembers.map((m) => (
                <option key={m.firstName} value={m.firstName}>{m.firstName}{m.podName ? ` · ${m.podName}` : ""}</option>
              ))}
            </select>
          </div>
        </div>
        <PodDashboard podId={memberPod?.id || ""} userName={viewAsMember} impersonateMember={viewAsMember} />
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <DashboardHeader
        selectedMonths={selectedMonths}
        selectedYear={selectedYear}
        onFilterChange={(months, year) => { setSelectedMonths(months); setSelectedYear(year); }}
        availableYears={availableYears}
      />
      <div className="px-8 pb-8 space-y-6">
        {(user.role === "superadmin" || user.role === "admin") && (
          <div className="flex justify-end items-center gap-2">
            <button
              type="button"
              onClick={() => router.push("/reports")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
              title="View aggregate performance across every client"
            >
              <BarChart3 size={12} /> Master Report
            </button>
            {!isEnterprise && <SeedDemoClientButton actorEmail={user.email} refresh={refresh} />}
            {!isEnterprise && (user.role === "superadmin" || user.role === "admin") && <SendPortalCredentials />}
          </div>
        )}
        {!isEnterprise && (user.role === "superadmin" || user.role === "admin") && allMembers.length > 0 && (
          <div className="flex items-start gap-2 flex-wrap">
            <span className="text-xs text-slate-400 mt-1.5">View as:</span>
            <div className="flex flex-wrap gap-1.5">
              {allMembers.map((m) => {
                const projectsForMember = projects.filter((p) => (p.assignedMembers || []).some((mm) => mm.toLowerCase() === m.firstName.toLowerCase()));
                const pod = pods.find((pp) => pp.name === m.podName);
                return (
                  <button
                    key={m.firstName}
                    onClick={() => impersonate(m.firstName)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white border border-slate-200 hover:bg-[#C94C1E]/10 hover:border-[#C94C1E]/30 hover:text-[#C94C1E] text-slate-600 transition-colors group"
                    title={`${m.firstName} — ${projectsForMember.length} project${projectsForMember.length === 1 ? "" : "s"}${m.podName ? ` · ${m.podName}` : ""}`}
                  >
                    {pod && <span className={`w-1.5 h-1.5 rounded-full ${pod.color}`} />}
                    <span>{m.firstName}</span>
                    <span className="text-[10px] text-slate-400 group-hover:text-[#C94C1E]/70 tabular-nums">({projectsForMember.length})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <StatCards selectedMonths={selectedMonths} selectedYear={selectedYear} />
        <ProjectTable selectedMonths={selectedMonths} selectedYear={selectedYear} />
      </div>
    </div>
  );
}

function SeedDemoClientButton({ actorEmail, refresh }: { actorEmail: string; refresh: () => Promise<void> }) {
  const router = useRouter();
  const [seeding, setSeeding] = useState(false);
  const [flash, setFlash] = useState("");

  async function seed() {
    if (seeding) return;
    if (!confirm("Create or refresh the 'Acme Demo' client with sample accounts, meetings, campaigns and leads? Existing demo data will be replaced.")) return;
    setSeeding(true);
    setFlash("");
    try {
      const res = await fetch("/api/admin/seed-demo-client", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Seed failed");
      setFlash(`✓ Seeded ${data.accounts} accounts, ${data.meetings} meetings, ${data.campaigns} campaigns, ${data.leads} leads`);
      await refresh();
      setTimeout(() => router.push(`${data.url}?tab=accounts`), 800);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to seed");
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {flash && <span className="text-[11.5px] font-semibold text-emerald-700">{flash}</span>}
      <button
        type="button"
        onClick={seed}
        disabled={seeding}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 rounded-lg transition-colors"
        title="Create a fully-populated Demo Client (Acme Demo) with sample accounts, meetings, campaigns and leads"
      >
        {seeding ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
        {seeding ? "Seeding…" : "Seed Demo Client"}
      </button>
    </div>
  );
}
