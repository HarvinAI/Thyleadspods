import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { actorIsStaff } from "@/lib/accounts-finder-actor";

export const dynamic = "force-dynamic";

const COLUMNS = [
  "company", "domain", "website", "standing", "recommend", "fit_score", "fit_matched",
  "engagement", "commerce", "analytics", "d2c_score", "d2c_band", "relevance_score", "relevance_band",
  "relevance_signals", "industry", "sub_category", "category_source", "business_model",
  "app_presence", "offline_stores", "monthly_visits", "tech_count", "tech_stack",
  "country", "found_via", "found_on", "checked_at",
] as const;

/** Quote everything: company names carry commas, and a stray quote must not shift a column. */
function csvCell(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

type Row = Record<string, unknown>;

/**
 * Write a finished run to a CSV in the repo.
 *
 * The extension cannot write to the working tree — a browser download lands in Downloads
 * under whatever name Chrome picks. The portal is already running from the codebase, so
 * it writes the file where the researcher actually wants it and reports the path back.
 *
 * The name is built here and never taken from the request: the only thing standing between
 * an export endpoint and an arbitrary file write is who gets to choose the path.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const projectId = String(body.projectId || "").trim();
  const rows = Array.isArray(body.rows) ? (body.rows as Row[]) : [];

  if (!(await actorIsStaff(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!projectId) return NextResponse.json({ error: "Pick a client first" }, { status: 400 });
  if (rows.length === 0) return NextResponse.json({ error: "Nothing to export" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId })
    .select("id clientName")
    .lean<{ id: string; clientName?: string } | null>();
  if (!project) return NextResponse.json({ error: "Unknown client" }, { status: 404 });

  const slug = (project.clientName || projectId).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || projectId;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const dir = path.join(process.cwd(), "exports", "accounts-finder");
  const file = path.join(dir, `${slug}-${stamp}.csv`);

  const csv = [
    COLUMNS.join(","),
    ...rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(",")),
  ].join("\n");

  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, `${csv}\n`, "utf8");

  return NextResponse.json({
    ok: true,
    rows: rows.length,
    path: file,
    relativePath: path.relative(process.cwd(), file),
  });
}
