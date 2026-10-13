"use client";

import type { ReactNode } from "react";
import { BarChart3, CalendarDays, CircleDashed, ClipboardList, Database, FileText, Mail, Phone, RefreshCw, Search, Send } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export type TaskType = "email" | "call" | "linkedin" | "meeting" | "research" | "campaign" | "note" | "analysis" | "crm_update" | "preparation" | "follow_up" | "other";
export type TaskPriority = "high" | "medium" | "low";
export type TaskStatus = "pending" | "in_progress" | "not_started" | "done";
export type TaskScope = "mine" | "account" | "campaign";

export type Task = {
  id: string; title: string; description: string; type: TaskType; priority: TaskPriority; status: TaskStatus;
  dueAt: string | null; relatedDomain: string; relatedCompany: string; relatedContact: string; projectId: string;
  scope: TaskScope; campaignName: string; completedAt: string | null; createdBy: string; createdAt: string | null;
};

export function LinkedInGlyph({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="1.5" y="1.5" width="21" height="21" rx="4" fill="currentColor" />
      <path fill="#fff" d="M6.4 9.6h2.5v8H6.4zM7.65 5.6a1.45 1.45 0 1 1 0 2.9 1.45 1.45 0 0 1 0-2.9zM10.8 9.6h2.4v1.1h.04c.33-.63 1.15-1.3 2.37-1.3 2.53 0 3 1.67 3 3.84v4.36h-2.5v-3.86c0-.92-.02-2.1-1.28-2.1-1.28 0-1.48 1-1.48 2.04v3.92h-2.5z" />
    </svg>
  );
}

type TypeMeta = { label: string; icon?: LucideIcon; glyph?: (p: { size?: number; className?: string }) => ReactNode; color: string; bg: string };

export const TYPE_META: Record<TaskType, TypeMeta> = {
  email: { label: "Email", icon: Mail, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  call: { label: "Call", icon: Phone, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  linkedin: { label: "LinkedIn", glyph: LinkedInGlyph, color: "text-[#0A66C2]", bg: "bg-blue-50 border-blue-100" },
  meeting: { label: "Meeting", icon: CalendarDays, color: "text-indigo-600", bg: "bg-indigo-50 border-indigo-100" },
  research: { label: "Research", icon: Search, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  campaign: { label: "Campaign", icon: Send, color: "text-indigo-600", bg: "bg-indigo-50 border-indigo-100" },
  note: { label: "Note", icon: FileText, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  analysis: { label: "Analysis", icon: BarChart3, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  crm_update: { label: "CRM Update", icon: Database, color: "text-indigo-600", bg: "bg-indigo-50 border-indigo-100" },
  preparation: { label: "Preparation", icon: ClipboardList, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  follow_up: { label: "Follow-up", icon: RefreshCw, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
  other: { label: "Other", icon: CircleDashed, color: "text-slate-500", bg: "bg-slate-50 border-slate-200" },
};

export const TYPE_ORDER: TaskType[] = ["email", "linkedin", "call", "meeting", "research", "campaign", "note", "analysis", "other"];

export const AE_TYPE_ORDER: TaskType[] = ["email", "call", "meeting", "crm_update", "research", "preparation", "follow_up", "other"];

export function TypeIcon({ type, size = 15 }: { type: TaskType; size?: number }) {
  const m = TYPE_META[type] || TYPE_META.other;
  if (m.glyph) return <>{m.glyph({ size, className: m.color })}</>;
  const Icon = m.icon!;
  return <Icon size={size} className={m.color} />;
}

export function TypeChip({ type }: { type: TaskType }) {
  const m = TYPE_META[type] || TYPE_META.other;
  return (
    <span className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[12.5px] font-medium whitespace-nowrap", m.bg, m.color)}>
      <TypeIcon type={type} size={14} />{m.label}
    </span>
  );
}

export const PRIORITY_META: Record<TaskPriority, { label: string; cls: string; dot: string }> = {
  high: { label: "High", cls: "bg-rose-50 text-rose-600 border-rose-100", dot: "#EF4444" },
  medium: { label: "Medium", cls: "bg-amber-50 text-amber-600 border-amber-100", dot: "#F59E0B" },
  low: { label: "Low", cls: "bg-emerald-50 text-emerald-600 border-emerald-100", dot: "#22C55E" },
};

export function PriorityPill({ priority }: { priority: TaskPriority }) {
  const m = PRIORITY_META[priority] || PRIORITY_META.medium;
  return <span className={cx("inline-flex items-center justify-center min-w-[72px] h-7 px-2.5 rounded-lg border text-[12.5px] font-semibold", m.cls)}>{m.label}</span>;
}

export const STATUS_META: Record<TaskStatus, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "bg-orange-50 text-orange-600 border-orange-100" },
  in_progress: { label: "In Progress", cls: "bg-blue-50 text-blue-600 border-blue-100" },
  not_started: { label: "Not Started", cls: "bg-slate-100 text-slate-500 border-slate-200" },
  done: { label: "Done", cls: "bg-emerald-50 text-emerald-600 border-emerald-100" },
};

export const STATUS_ORDER: TaskStatus[] = ["not_started", "pending", "in_progress", "done"];

export function dueLabel(iso: string | null, done: boolean): { text: string; urgent: boolean } {
  if (!iso) return { text: "No due date", urgent: false };
  const d = new Date(iso);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTomorrow = startToday + 86_400_000;
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const t = d.getTime();
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (t >= startToday && t < startTomorrow) return { text: `Today, ${time}`, urgent: !done };
  if (t >= startTomorrow && t < startTomorrow + 86_400_000) return { text: `Tomorrow, ${time}`, urgent: false };
  if (t < startToday) return { text: date, urgent: !done };
  return { text: date, urgent: false };
}
