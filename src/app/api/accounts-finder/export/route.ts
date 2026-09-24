import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { actorIsStaff } from "@/lib/accounts-finder-actor";

export const dynamic = "force-dynamic";

const COLUMNS = [
  "Company", "Domain", "Website", "ICP status", "Priority", "Recommendation", "Fit rationale",
  "Industry", "Sub-category", "Country", "Headquarters", "Total funding", "Revenue",
  "Business model", "App presence", "Store signal",
  "D2C score", "Relevance score", "Digital signals", "Engagement tools", "Commerce signals",
  "Source list", "Source label", "Captured",
] as const;

function csvCell(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

type Row = Record<string, unknown>;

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

  const EOL = "\r\n";
  const body_ = rows.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(",")).join(EOL);
  const csv = writeHeader ? `${COLUMNS.join(",")}${EOL}${body_}` : body_;

  try {
    await fs.mkdir(dir, { recursive: true });
    if (writeHeader) await fs.writeFile(file, `${csv}${EOL}`, "utf8");
    else await fs.appendFile(file, `${csv}${EOL}`, "utf8");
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
