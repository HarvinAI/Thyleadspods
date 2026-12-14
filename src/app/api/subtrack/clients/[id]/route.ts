import { NextRequest, NextResponse } from "next/server";
import { clientsCol } from "@/lib/subtrack/db";
import { clientJSON } from "@/lib/subtrack/serialize";
import { bad, oid, subtrackGuard } from "@/lib/subtrack/access";
import { clientFields } from "@/lib/subtrack/client-fields";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await req.json().catch(() => ({}));
  const denied = await subtrackGuard(body.actor);
  if (denied) return denied;
  const _id = oid((await params).id);
  if (!_id) return bad("Invalid id");
  const set = { ...clientFields(body, false), updatedAt: new Date() };
  if ("name" in set && !set.name) return bad("A client name is required.");
  const doc = await (await clientsCol()).findOneAndUpdate({ _id }, { $set: set }, { returnDocument: "after" });
  if (!doc) return bad("Not found", 404);
  return NextResponse.json(clientJSON(doc));
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const _id = oid((await params).id);
  if (!_id) return bad("Invalid id");
  const res = await (await clientsCol()).deleteOne({ _id });
  if (!res.deletedCount) return bad("Not found", 404);
  return NextResponse.json({ ok: true });
}
