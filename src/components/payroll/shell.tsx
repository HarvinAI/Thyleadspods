"use client";

import { createContext, useContext } from "react";
import { Lock } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Loading, Page } from "@/components/subtrack/ui";
import { usePayrollApi, usePayrollSession } from "@/components/payroll/api";
import Unlock from "@/components/payroll/unlock";

type Api = ReturnType<typeof usePayrollApi>;
const Ctx = createContext<Api | null>(null);
export const usePayroll = () => useContext(Ctx) as Api;

export function PayrollHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8B2E3A]">Payroll</p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export default function PayrollShell({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { state, refresh, lock, markLocked } = usePayrollSession();
  const api = usePayrollApi(markLocked);
  if (!state) return <Page><Loading /></Page>;
  if (!state.unlocked) return <Page><Unlock email={user?.email || ""} ready={state.ready} onUnlocked={refresh} /></Page>;
  return (
    <Ctx.Provider value={api}>
      <Page>
        <div className="mb-2 flex justify-end">
          <button type="button" onClick={lock} className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-700"><Lock size={11} /> Lock payroll</button>
        </div>
        {children}
      </Page>
    </Ctx.Provider>
  );
}
