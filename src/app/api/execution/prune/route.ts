import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ExecutionJob from "@/lib/models/execution-job";
import ExecutionBinding from "@/lib/models/execution-binding";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";

// Clears resolved noise from the control centre: dead jobs an operator has acted on, and
// bindings that never resolved to a provider campaign. Scoped by explicit harvinIds, or
// `deadJobsOnly` to sweep failures without touching any binding — never a blunt wipe.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const harvinIds: string[] = Array.isArray(body.harvinIds) ? body.harvinIds.map(String).filter(Boolean) : [];
  const deadJobsOnly = body.deadJobsOnly === true;
  if (harvinIds.length === 0 && !deadJobsOnly) {
    return NextResponse.json({ error: "pass harvinIds[] or deadJobsOnly:true" }, { status: 400 });
  }

  await connectDB();
  let jobs = 0, bindings = 0;

  if (deadJobsOnly) {
    const r = await ExecutionJob.deleteMany({ status: "dead" });
    jobs += r.deletedCount || 0;
  }
  if (harvinIds.length > 0) {
    const j = await ExecutionJob.deleteMany({ harvinId: { $in: harvinIds } });
    jobs += j.deletedCount || 0;
    // Only ever removes bindings that never bound to anything; a live binding is history
    // we keep, not noise.
    const b = await ExecutionBinding.deleteMany({ harvinId: { $in: harvinIds }, externalId: "" });
    bindings += b.deletedCount || 0;
  }
  return NextResponse.json({ ok: true, jobsRemoved: jobs, bindingsRemoved: bindings });
}
