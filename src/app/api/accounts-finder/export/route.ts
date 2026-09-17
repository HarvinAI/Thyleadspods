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
  if (rows.length > 5000) return NextResponse.json({ error: "Send this in batches of 5000 or fewer" }, { status: 413 });

  await connectDB();
  const project = await Project.findOne({ id: projectId })
    .select("id clientName")
    .lean<{ id: string; clientName?: string } | null>();
  if (!project) return NextResponse.json({ error: "Unknown client" }, { status: 404 });

  const dir = path.join(process.cwd(), "exports", "accounts-finder");

  /**
   * A large run arrives in batches, and they must land in one file.
   *
   * Twenty thousand rows is about ten megabytes of JSON — one request a server is entitled
   * to refuse, and one failure that would lose the whole run. So the first batch creates
   * the file with its header and every later batch appends to it, addressed by the path
   * the first one returned.
   *
   * That path is checked rather than trusted: it is the one value here a caller supplies
   * that names a file, so it has to resolve inside the exports directory and nowhere else.
   */
  const append = String(body.append || "").trim();
  let file: string;
  let writeHeader = true;
  if (append) {
    const resolved = path.resolve(process.cwd(), append);
    if (!resolved.startsWith(dir + path.sep)) {
      return NextResponse.json({ error: "That is not an export file" }, { status: 400 });
    }
    file = resolved;
    writeHeader = false;
  } else {
    const slug = (project.clientName || projectId).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || projectId;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    file = path.join(dir, `${slug}-${stamp}.csv`);
  }

  const body_ = rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(",")).join("\n");
  const csv = writeHeader ? `${COLUMNS.join(",")}\n${body_}` : body_;

  /**
   * Writing a file here is a convenience, never the delivery mechanism.
   *
   * Production runs two instances behind a load balancer, so a run's second batch lands on
   * the other machine from its first and appends to a file that is not there — and the
   * container filesystem may be read-only anyway. The extension therefore builds and saves
   * the CSV itself, and this endpoint is what makes the file appear in the working tree
   * when somebody is running the portal locally, which is genuinely useful and must never
   * be the reason a finished run reports failure.
   */
  try {
    await fs.mkdir(dir, { recursive: true });
    if (writeHeader) await fs.writeFile(file, `${csv}\n`, "utf8");
    else await fs.appendFile(file, `${csv}\n`, "utf8");
  } catch (e) {
    return NextResponse.json({
      ok: true,
      written: false,
      rows: rows.length,
      reason: e instanceof Error ? e.message : "could not write here",
    });
  }

  return NextResponse.json({
    ok: true,
    written: true,
    rows: rows.length,
    path: file,
    relativePath: path.relative(process.cwd(), file),
  });
}
