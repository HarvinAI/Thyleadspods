import crypto from "crypto";
import type { OppStage } from "@/lib/models/opportunity";

export const STAGE_LABEL: Record<OppStage, string> = {
  discovery: "Discovery", qualification: "Qualification", evaluation: "Evaluation", solutioning: "Solutioning",
  proposal: "Proposal", negotiation: "Negotiation", closed_won: "Closed Won", closed_lost: "Closed Lost",
};

export const OPEN_STAGES: OppStage[] = ["discovery", "qualification", "evaluation", "solutioning", "proposal", "negotiation"];

export type OppPerson = { name: string; title: string; email: string; phone: string; linkedin: string; role: string };
export type OppMember = { email: string; name: string; title: string; label: string };
export type OppNote = { id: string; by: string; byName: string; text: string; at: number };
export type OppActivity = { id: string; kind: string; title: string; detail: string; source: string; by: string; byName: string; at: number };
export type OppDealRoom = {
  platform: string; url: string; title: string; shared: string[];
  createdAt: number; createdBy: string; lastSyncedAt: number; activity: OppActivity[];
} | null;

export type OppView = {
  id: string; name: string; company: string; domain: string; projectId: string;
  industry: string; companySize: string; location: string; website: string;
  stage: OppStage; stageLabel: string; amount: number; currency: string; closeDate: string; source: string;
  description: string; painPoints: string[]; contacts: OppPerson[]; team: OppMember[];
  ownerEmail: string; ownerName: string; sdrEmail: string; sdrName: string; sourceMeetingKey: string;
  notes: OppNote[]; activity: OppActivity[]; dealRoom: OppDealRoom;
  closedAt: number; lastActivityAt: number; lastActivityText: string; createdAt: number; updatedAt: number;
};

const ms = (v: unknown) => (v ? new Date(String(v)).getTime() || 0 : 0);

function activityOf(raw: unknown): OppActivity[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>).map((a) => ({
    id: String(a.id || ""), kind: String(a.kind || ""), title: String(a.title || ""), detail: String(a.detail || ""),
    source: String(a.source || "Harvin"), by: String(a.by || ""), byName: String(a.byName || ""), at: ms(a.at),
  }));
}

export function shapeOpp(o: Record<string, unknown>): OppView {
  const stage = String(o.stage || "discovery") as OppStage;
  const room = o.dealRoom as Record<string, unknown> | null | undefined;
  return {
    id: String(o.id), name: String(o.name || ""), company: String(o.company || ""), domain: String(o.domain || ""),
    projectId: String(o.projectId || ""), industry: String(o.industry || ""), companySize: String(o.companySize || ""),
    location: String(o.location || ""), website: String(o.website || ""),
    stage, stageLabel: STAGE_LABEL[stage] || stage, amount: Number(o.amount) || 0, currency: String(o.currency || "INR"),
    closeDate: String(o.closeDate || ""), source: String(o.source || ""),
    description: String(o.description || ""), painPoints: Array.isArray(o.painPoints) ? (o.painPoints as string[]) : [],
    contacts: Array.isArray(o.contacts) ? (o.contacts as OppPerson[]).map((c) => ({ name: c.name || "", title: c.title || "", email: c.email || "", phone: c.phone || "", linkedin: c.linkedin || "", role: c.role || "" })) : [],
    team: Array.isArray(o.team) ? (o.team as OppMember[]).map((t) => ({ email: t.email || "", name: t.name || "", title: t.title || "", label: t.label || "" })) : [],
    ownerEmail: String(o.ownerEmail || ""), ownerName: String(o.ownerName || ""),
    sdrEmail: String(o.sdrEmail || ""), sdrName: String(o.sdrName || ""), sourceMeetingKey: String(o.sourceMeetingKey || ""),
    notes: Array.isArray(o.notes) ? (o.notes as Array<Record<string, unknown>>).map((n) => ({ id: String(n.id || ""), by: String(n.by || ""), byName: String(n.byName || ""), text: String(n.text || ""), at: ms(n.at) })) : [],
    activity: activityOf(o.activity),
    dealRoom: room && room.platform ? {
      platform: String(room.platform || ""), url: String(room.url || ""), title: String(room.title || ""),
      shared: Array.isArray(room.shared) ? (room.shared as string[]) : [],
      createdAt: ms(room.createdAt), createdBy: String(room.createdBy || ""), lastSyncedAt: ms(room.lastSyncedAt),
      activity: activityOf(room.activity),
    } : null,
    closedAt: ms(o.closedAt), lastActivityAt: ms(o.lastActivityAt), lastActivityText: String(o.lastActivityText || ""),
    createdAt: ms(o.createdAt), updatedAt: ms(o.updatedAt),
  };
}

export function newActivity(kind: string, title: string, detail: string, by: { email: string; name: string }, source = "Harvin") {
  return { id: crypto.randomUUID(), kind, title, detail, source, by: by.email, byName: by.name, at: new Date() };
}
