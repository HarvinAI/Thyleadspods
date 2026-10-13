import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { generateMeetingId, meetingIdPrefix } from "@/lib/client-data";
import { resolveAccountAndLead } from "@/lib/thyleads/master-registry";

export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type DetailRow = {
  _id: unknown;
  id: string;
  projectId: string;
  meetingId?: string;
  accountId?: string;
  leadId?: string;
  clientName?: string;
  companyName?: string;
  contactEmail?: string;
  contactName?: string;
  pipelineLeadId?: number;
};

export async function POST(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const includeMtg = req.nextUrl.searchParams.get("includeMtg") !== "0";
  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";
  const projectFilter = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const limit = Math.max(1, Math.min(5000, Number(req.nextUrl.searchParams.get("limit") || 1000)));
  const deadlineMs = Math.max(5_000, Math.min(110_000, Number(req.nextUrl.searchParams.get("deadlineMs") || 90_000)));
  const startedAt = Date.now();

  await connectDB();
  const projects = await Project.find({}).select("id clientName").lean<{ id: string; clientName?: string }[]>();
  const clientNameByProject = new Map<string, string>();
  for (const p of projects) clientNameByProject.set(p.id, p.clientName || "");

  const candidateFilter: Record<string, unknown> = {
    $or: [
      { accountId: { $in: [null, ""] } },
      { accountId: { $not: /^ACC-/ } },
      { leadId: { $in: [null, ""] } },
      { leadId: { $not: /^LD-/ } },
      { meetingId: { $in: [null, ""] } },
      ...(includeMtg ? [{ meetingId: /^MTG-/ }] : []),
    ],
  };
  if (projectFilter) candidateFilter.projectId = projectFilter;

  const rows = await ClientDetail
    .find(candidateFilter)
    .select("id projectId meetingId accountId leadId clientName companyName contactEmail contactName pipelineLeadId")
    .limit(limit)
    .lean<DetailRow[]>();
  const usedIdsByProject = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.meetingId) continue;
    const set = usedIdsByProject.get(r.projectId) || new Set<string>();
    set.add(r.meetingId);
    usedIdsByProject.set(r.projectId, set);
  }

  let filled = 0;
  let replaced = 0;
  let accountsFilled = 0;
  let accountsReplaced = 0;
  let leadsFilled = 0;
  let leadsReplaced = 0;
  let resolveFailures = 0;
  const samples: Array<{ projectId: string; clientName: string; oldId: string; newId: string; accountId?: string; leadId?: string; resolveReason?: string }> = [];

  function isGlobalAccountId(v: string): boolean { return /^ACC-[A-Z0-9]{4,}$/.test(v); }
  function isGlobalLeadId(v: string): boolean { return /^LD-[A-Z0-9]{4,}$/.test(v); }

  let timedOut = false;
  let processed = 0;
  for (const r of rows) {
    if (Date.now() - startedAt > deadlineMs) { timedOut = true; break; }
    processed++;
    const clientName = clientNameByProject.get(r.projectId) || r.clientName || "";
    const prefix = meetingIdPrefix(clientName);
    const current = (r.meetingId || "").trim();
    const isEmpty = !current;
    const isOldFormat = current.startsWith("MTG-");
    const alreadyPrefixed = current.startsWith(`${prefix}-`);

    const accountIdCurrent = (r.accountId || "").trim();
    const leadIdCurrent = (r.leadId || "").trim();
    const accountIsGlobal = isGlobalAccountId(accountIdCurrent);
    const leadIsGlobal = isGlobalLeadId(leadIdCurrent);
    const needsMeetingId = !alreadyPrefixed && (isEmpty || (isOldFormat && includeMtg));
    const needsAccount = !accountIsGlobal;
    const needsLead = !leadIsGlobal;
    if (!needsMeetingId && !needsAccount && !needsLead) continue;

    const update: Record<string, string> = {};
    const sample: { projectId: string; clientName: string; oldId: string; newId: string; accountId?: string; leadId?: string; resolveReason?: string } = {
      projectId: r.projectId,
      clientName,
      oldId: current || "<empty>",
      newId: current,
    };

    if (needsMeetingId) {
      let next = generateMeetingId(clientName);
      const used = usedIdsByProject.get(r.projectId) || new Set<string>();
      let attempts = 0;
      while (used.has(next) && attempts < 10) {
        next = generateMeetingId(clientName);
        attempts++;
      }
      used.add(next);
      usedIdsByProject.set(r.projectId, used);
      update.meetingId = next;
      sample.newId = next;
      if (isEmpty) filled++; else replaced++;
    }

    if (needsAccount || needsLead) {
      try {
        const resolved = await resolveAccountAndLead({
          email: r.contactEmail,
          fullName: r.contactName,
          companyName: r.companyName,
        });
        if (needsAccount) {
          if (resolved.accountId) {
            update.accountId = resolved.accountId;
            sample.accountId = update.accountId;
            if (accountIdCurrent) accountsReplaced++;
            else accountsFilled++;
          } else {
            sample.resolveReason = "no-account (free-email or missing domain/company)";
          }
        }
        if (needsLead) {
          if (resolved.leadId) {
            update.leadId = resolved.leadId;
            sample.leadId = update.leadId;
            if (leadIdCurrent) leadsReplaced++;
            else leadsFilled++;
          } else {
            sample.resolveReason = sample.resolveReason || "no-lead (missing email)";
          }
        }
      } catch (e) {
        resolveFailures++;
        sample.resolveReason = e instanceof Error ? e.message.slice(0, 120) : "resolve error";
      }
    }

    if (Object.keys(update).length === 0) {
      if (samples.length < 25 && sample.resolveReason) samples.push(sample);
      continue;
    }
    if (!dryRun) {
      await ClientDetail.updateOne({ _id: r._id }, { $set: update });
    }
    if (samples.length < 25) samples.push(sample);
  }

  const remaining = await ClientDetail.countDocuments(candidateFilter);
  const elapsedMs = Date.now() - startedAt;

  return NextResponse.json({
    ok: true,
    batch: {
      requested: limit,
      scanned: rows.length,
      processed,
      timedOut,
      remaining,
      elapsedMs,
    },
    meetingIds: { filled, replaced },
    accountIds: { filled: accountsFilled, replaced: accountsReplaced },
    leadIds: { filled: leadsFilled, replaced: leadsReplaced },
    resolveFailures,
    dryRun,
    samples,
  });
}

export async function GET(req: NextRequest) {
  return POST(req);
}
