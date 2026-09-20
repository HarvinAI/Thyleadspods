"use client";

import { CalendarDays } from "lucide-react";
import NotificationBell from "@/components/notification-bell";
import MultiMonthSelect from "@/components/multi-month-select";
import { useAuth } from "@/lib/auth-context";

interface DashboardHeaderProps {
  selectedMonths: string[];
  selectedYear: number;
  onFilterChange: (months: string[], year: number) => void;
  availableYears: number[];
}

export default function DashboardHeader({ selectedMonths, selectedYear, onFilterChange, availableYears }: DashboardHeaderProps) {
  const { user } = useAuth();
  // An enterprise workspace is looking at its own people, not at an agency's clients.
  const isEnterprise = user?.accountType === "enterprise";
  const company = user?.company?.name || "";
  const today = new Date();
  const formatted = today.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="px-8 pt-8 pb-2">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-[#C94C1E] tracking-wide uppercase mb-1">
            {isEnterprise ? (company || "Workspace") : "Admin Dashboard"}
          </p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">
            {isEnterprise ? "Command Center" : "Project Overview"}
          </h1>
          <div className="flex items-center gap-2 mt-2 text-slate-500">
            <CalendarDays size={14} />
            <span className="text-sm">{formatted}</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-white border border-slate-200/80 rounded-xl px-3 py-2 shadow-sm">
            <CalendarDays size={16} className="text-[#C94C1E]" />
            <MultiMonthSelect selected={selectedMonths} onChange={(m) => onFilterChange(m, selectedYear)} />
            {selectedMonths.length > 0 && (
              <select
                value={selectedYear}
                onChange={(e) => onFilterChange(selectedMonths, Number(e.target.value))}
                className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            )}
          </div>
          <NotificationBell />
        </div>
      </div>
    </div>
  );
}
