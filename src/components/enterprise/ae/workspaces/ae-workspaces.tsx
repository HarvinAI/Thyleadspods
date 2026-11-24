"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Megaphone, Search, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { enterSdrView } from "@/lib/enterprise/sdr-view";
import { Avatar } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useAeData } from "../ae-ui";

type Workspace = { email: string; name: string; title: string; clients: string[]; mine: boolean };

export default function AeWorkspaces() {
  const { user } = useAuth();
  const router = useRouter();
  const { data, error, loading } = useAeData<{ workspaces: Workspace[] }>("/api/ae/workspaces");
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const all = data?.workspaces || [];
    const t = q.trim().toLowerCase();
    if (!t) return all;
    return all.filter((w) => w.name.toLowerCase().includes(t) || w.email.includes(t) || w.clients.some((c) => c.toLowerCase().includes(t)));
  }, [data, q]);

  const open = (w: Workspace, href: string) => {
    if (!user?.email) return;
    enterSdrView({ email: w.email, name: w.name, owner: user.email, from: "/ae/workspaces" });
    router.push(href);
  };

  return (
    <div className="px-8 pb-10 pt-2 max-w-[1240px]">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#E6DBCB]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8A7E70]">Team</p>
          <h1 className="text-[26px] font-semibold text-[#1A1714] tracking-tight mt-1">SDR workspaces</h1>
          <p className="text-[13.5px] text-[#4A433C] mt-1">Open a rep&apos;s workspace to work their accounts, leads and inbox, or run campaigns on their behalf.</p>
        </div>
        <label className="flex items-center gap-2 h-10 w-full sm:w-72 px-3 rounded-lg border border-[#E6DBCB] bg-white">
          <Search size={15} className="text-[#8A7E70]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SDRs or clients"
            className="flex-1 min-w-0 bg-transparent text-[13.5px] text-[#1A1714] placeholder:text-[#8A7E70] focus:outline-none" />
        </label>
      </div>

      {loading ? <PageLoader className="py-16" />
        : error ? <p className="mt-6 text-[13.5px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-4 py-3">{error}</p>
        : list.length === 0 ? (
          <div className="mt-10 text-center py-16 border border-dashed border-[#E6DBCB] rounded-xl">
            <Users size={22} className="mx-auto text-[#8A7E70]" />
            <p className="mt-3 text-[14px] font-semibold text-[#1A1714]">{q ? "No SDRs match your search" : "No SDRs in your company yet"}</p>
            <p className="text-[13px] text-[#8A7E70] mt-1">{q ? "Try a different name or client." : "Workspaces appear here once your sales head adds SDRs."}</p>
          </div>
        ) : (
          <div className="mt-6 bg-white border border-[#E6DBCB] rounded-xl overflow-hidden">
            <div className="hidden md:grid grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_auto] gap-6 px-5 py-2.5 bg-[#FBF8F3] border-b border-[#E6DBCB] text-[11px] font-semibold uppercase tracking-wider text-[#8A7E70]">
              <span>SDR</span><span>Clients</span><span className="text-right pr-1">Actions</span>
            </div>
            {list.map((w) => (
              <div key={w.email} className="grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_auto] gap-x-6 gap-y-3 items-center px-5 py-4 border-b last:border-b-0 border-[#EFE6D8] hover:bg-[#FBF8F3] transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={w.name} size={38} />
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#1A1714] truncate">
                      {w.name}
                      {w.mine && <span className="ml-2 align-middle px-1.5 py-0.5 rounded bg-[#F6E3D7] text-[10.5px] font-semibold uppercase tracking-wide text-[#C94C1E]">Reports to you</span>}
                    </p>
                    <p className="text-[12px] text-[#8A7E70] truncate">{w.title} · {w.email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 min-w-0">
                  {w.clients.length === 0
                    ? <span className="text-[12.5px] text-[#8A7E70]">No clients assigned</span>
                    : w.clients.slice(0, 4).map((c) => (
                      <span key={c} className="px-2 py-0.5 rounded-md bg-[#F6F1E8] border border-[#EFE6D8] text-[12px] text-[#4A433C]">{c}</span>
                    ))}
                  {w.clients.length > 4 && <span className="px-2 py-0.5 text-[12px] text-[#8A7E70]">+{w.clients.length - 4} more</span>}
                </div>
                <div className="flex items-center gap-2 md:justify-end">
                  <button type="button" onClick={() => open(w, "/campaigns")}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6DBCB] bg-white text-[13px] font-medium text-[#1A1714] hover:border-[#C94C1E] hover:text-[#C94C1E] transition-colors">
                    <Megaphone size={14} /> Run campaign
                  </button>
                  <button type="button" onClick={() => open(w, "/")}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#1A1714] text-white text-[13px] font-medium hover:bg-[#C94C1E] transition-colors">
                    Open workspace <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  );
}
