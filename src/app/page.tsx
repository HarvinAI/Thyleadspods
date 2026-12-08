"use client";

import { useState, useMemo, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess, firstAccessibleHref } from "@/lib/admin-tabs";
import { usePods } from "@/lib/thyleads/pod-context";
import { useData } from "@/lib/data-context";
import ProjectTable from "@/components/thyleads/project-table";
import CommandCenter from "@/components/enterprise/command-center/command-center";
import SdrHome from "@/components/enterprise/sdr/home/sdr-home";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import DashboardHeader from "@/components/thyleads/dashboard-header";
import StatCards from "@/components/stat-cards";
import PodDashboard from "@/components/thyleads/pod-dashboard";
import { teamRows, useTeamMembers } from "@/lib/thyleads/team-members";
import SendPortalCredentials from "@/components/thyleads/send-portal-credentials";
import { Eye, Sparkles, Loader2, BarChart3 } from "lucide-react";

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

  const team = useTeamMembers(user?.email);
  const allMembers = useMemo(() => teamRows(team, projects), [team, projects]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    Object.values(details).forEach((list) =>
      list.forEach((d) => years.add(d.year))
    );
    if (years.size === 0) years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a);
  }, [details]);

  const isEnterprise = user?.accountType === "enterprise";
  const isEntSdr = isSdrUser(user);
  const sdrHome = "";
  const isEntHead = isEnterprise && user?.entRole === "ent_admin";

  const dashboardHidden = !!user && !isEnterprise && !hasTabAccess(user.role, user.accessTabs, "dashboard");
  useEffect(() => {
    if (user && dashboardHidden) router.replace(firstAccessibleHref(user.role, user.accessTabs));
  }, [user, dashboardHidden, router]);

  useEffect(() => {
    if (sdrHome) router.replace(`/client/${sdrHome}?tab=meetings`);
  }, [sdrHome, router]);

  useEffect(() => {
    if (DATA_BUILDING_ONLY && (isEntSdr || isEntHead)) router.replace("/data-building");
  }, [isEntSdr, isEntHead, router]);

  if (!user) return null;
  if (dashboardHidden) return null;
  if (DATA_BUILDING_ONLY && (isEntSdr || isEntHead)) return null;
  if (isEntSdr) return <SdrHome />;
  if (isEntHead) return <CommandCenter />;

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
          <button onClick={() => impersonate(null)} className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-[#8B2E3A] transition-colors">
            ← Back to Admin Dashboard
          </button>
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-[#8B2E3A]" />
            <span className="text-xs font-semibold text-[#8B2E3A]">Viewing as Member</span>
            <select
              value={viewAsMember}
              onChange={(e) => impersonate(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-[#8B2E3A]/5 border border-[#8B2E3A]/20 rounded-lg text-[#8B2E3A] focus:outline-none"
            >
              {allMembers.map((m) => (
                <option key={m.email} value={m.first}>{m.first}</option>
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
              {allMembers.map((m) => (
                <button
                  key={m.email}
                  onClick={() => impersonate(m.first)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white border border-slate-200 hover:bg-[#8B2E3A]/10 hover:border-[#8B2E3A]/30 hover:text-[#8B2E3A] text-slate-600 transition-colors group"
                  title={`${m.name} — ${m.projects} active client${m.projects === 1 ? "" : "s"}`}
                >
                  <span>{m.first}</span>
                  <span className="text-[10px] text-slate-400 group-hover:text-[#8B2E3A]/70 tabular-nums">({m.projects})</span>
                </button>
              ))}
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
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-300 rounded-lg transition-colors"
        title="Create a fully-populated Demo Client (Acme Demo) with sample accounts, meetings, campaigns and leads"
      >
        {seeding ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
        {seeding ? "Seeding…" : "Seed Demo Client"}
      </button>
    </div>
  );
}
