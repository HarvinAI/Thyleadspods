"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import ReportsOverview from "@/components/reports/reports-overview";

export default function MasterReportsPage() {
  const router = useRouter();
  return (
    <div className="min-h-full">
      <div className="px-8 pt-5 pb-2">
        <button onClick={() => router.push("/")} className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-500 hover:text-[#6800FF] transition-colors">
          <ArrowLeft size={12} /> Back to dashboard
        </button>
      </div>
      <div className="px-8 pb-8">
        <ReportsOverview title="Master Report" subtitle="All clients · combined performance and insights" />
      </div>
    </div>
  );
}
