import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

/**
 * Every onboarding form, answers included, as one JSON file.
 *
 * The list endpoint deliberately withholds `answers` — it feeds a table and the answers
 * would be megabytes nobody asked for. But the answers are the whole point of the form
 * once it is submitted: they are what the ingestion engine, a spreadsheet, or another
 * system needs, and until now the only way out was one form at a time through the
 * screen. This is that data, whole, and it downloads as a file rather than rendering in
 * a tab, because a browser asked to display eight megabytes of JSON simply hangs.
 *
 * Admin-only: an intake carries a client's commercial detail — ICP, competitors, pricing
 * and the people to contact.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type IntakeDoc = {
  id: string;
  clientName?: string;
  projectId?: string;
  status?: string;
  createdBy?: string;
  submittedBy?: string;
  submittedAt?: Date | null;
  formSentAt?: Date | null;
  formSentBy?: string;
  notificationEmailsAtSend?: string[];
  clientLastViewedAt?: Date | null;
  clientLastEditedAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  answers?: Record<string, unknown>;
};

async function isAdmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return ["superadmin", "admin"].includes(u?.role || "");
}

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await isAdmin(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const status = (req.nextUrl.searchParams.get("status") || "").trim();
  // Default off: a file you open in an editor should not be one line half a megabyte wide.
  const minified = req.nextUrl.searchParams.get("pretty") === "0";

  await connectDB();
  const filter: Record<string, unknown> = {};
  if (id) filter.id = id;
  if (projectId) filter.projectId = projectId;
  if (status) filter.status = status;

  const rows = await IntakeV13.find(filter).sort({ updatedAt: -1 }).lean<IntakeDoc[]>();

  const payload = {
    exportedAt: new Date().toISOString(),
    exportedBy: actor.toLowerCase(),
    count: rows.length,
    filter: { id: id || null, projectId: projectId || null, status: status || null },
    forms: rows.map((r) => ({
      id: r.id,
      clientName: r.clientName || "",
      projectId: r.projectId || "",
      status: r.status || "draft",
      createdBy: r.createdBy || "",
      submittedBy: r.submittedBy || "",
      submittedAt: iso(r.submittedAt),
      formSentAt: iso(r.formSentAt),
      formSentBy: r.formSentBy || "",
      notificationEmailsAtSend: r.notificationEmailsAtSend || [],
      clientLastViewedAt: iso(r.clientLastViewedAt),
      clientLastEditedAt: iso(r.clientLastEditedAt),
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
      answers: r.answers || {},
    })),
  };

  const body = JSON.stringify(payload, null, minified ? 0 : 2);
  const stamp = new Date().toISOString().slice(0, 10);
  const name = id
    ? `onboarding-form-${(rows[0]?.clientName || id).replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${stamp}.json`
    : `onboarding-forms-${rows.length}-${stamp}.json`;

  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
