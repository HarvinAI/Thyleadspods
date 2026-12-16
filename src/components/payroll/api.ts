"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export class LockedError extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/payroll${path}`, { cache: "no-store", credentials: "same-origin", ...init });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.locked) throw new LockedError(j.error || "Payroll is locked.");
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j as T;
}

export function usePayrollApi(onLocked: () => void) {
  const wrap = useCallback(async <T,>(p: Promise<T>): Promise<T> => {
    try { return await p; } catch (e) { if (e instanceof LockedError) onLocked(); throw e; }
  }, [onLocked]);
  const get = useCallback(<T,>(path: string) => wrap(call<T>(path)), [wrap]);
  const send = useCallback(<T,>(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) =>
    wrap(call<T>(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })), [wrap]);
  return useMemo(() => ({ get, send }), [get, send]);
}

export type SessionState = { ready: boolean; unlocked: boolean; email: string; expires: number };

export function usePayrollSession() {
  const [state, setState] = useState<SessionState | null>(null);
  const refresh = useCallback(async () => {
    const s = await call<SessionState>("/session").catch(() => ({ ready: true, unlocked: false, email: "", expires: 0 }));
    setState(s);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const lock = useCallback(async () => {
    await call("/session", { method: "DELETE" }).catch(() => {});
    setState((s) => (s ? { ...s, unlocked: false } : s));
  }, []);
  const markLocked = useCallback(() => setState((s) => (s ? { ...s, unlocked: false } : s)), []);
  return { state, refresh, lock, markLocked };
}

export type Components = { basic: number; da: number; hra: number; conveyance: number; special: number };
export type Structure = { components: Components; gross: number; pfWage: number; employerPf: number; employeePf: number; employerEsi: number; employeeEsi: number; professionalTax: number; monthlyCTC: number; variableMonthly: number; netBeforeTds: number };
export type SalaryVersion = { id: string; effectiveFrom: string; monthlyCTC: number; variableMonthly: number; components: Components | null; note: string; createdBy: string; createdAt: string };
export type Employee = {
  id: string; code: string; name: string; fatherName: string; email: string; phone: string; designation: string; department: string; gender: string;
  dateOfJoining: string; dateOfBirth: string; workState: string; status: "active" | "exited"; exitDate: string;
  bankHolder: string; bankName: string; ifsc: string; notes: string;
  pan: string; aadhaar: string; uan: string; esiNumber: string; bankAccount: string;
  pfNumber: string; pfAccount: string; zohoCode: string; pfJoinDate: string; epsMember: string; esiJoinDate: string;
  monthlyCTC: number; salaryFrom: string; structure: Structure | null; componentsEstimated: boolean; missing: string[]; salaryVersions: SalaryVersion[];
};
export type HistoryItem = { at: string; actor: string; action: string; entity: string; changes: Array<{ field: string; from: string; to: string }> };

export async function startUnlock(email: string) {
  return call<{ ok: true }>("/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send", email }) });
}
export async function finishUnlock(email: string, code: string) {
  return call<{ ok: true }>("/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "verify", email, code }) });
}

export type RegisterColumn = { key: string; label: string; meaning: string; group: string };
export type RegisterRow = { month: string; source: string; values: Record<string, string> };
export type PayslipLine = { label: string; amount: number | null; ytd: number | null };
export type Payslip = { month: string; source: string; file: string; payDate: string; paidDays: number | null; lopDays: number | null; earnings: PayslipLine[]; deductions: PayslipLine[]; gross: number | null; totalDeductions: number | null; net: number | null; hasPdf: boolean };
