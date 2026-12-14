import { NextRequest, NextResponse } from "next/server";
import { clientsCol, type ClientDoc } from "@/lib/subtrack/db";
import { clientJSON } from "@/lib/subtrack/serialize";
import { bad, subtrackGuard } from "@/lib/subtrack/access";
import { clientFields } from "@/lib/subtrack/client-fields";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = await subtrackGuard(req.nextUrl.searchParams.get("actor"));
  if (denied) return denied;
  const docs = await (await clientsCol()).find().sort({ name: 1 }).toArray();
  return NextResponse.json({ clients: docs.map(clientJSON), now: new Date().toISOString() });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const denied = await subtrackGuard(body.actor);
  if (denied) return denied;
  const f = clientFields(body, true);
  if (!f.name) return bad("A client name is required.");
  const now = new Date();
  const doc = { ...f, createdAt: now, updatedAt: now } as ClientDoc;
  const res = await (await clientsCol()).insertOne(doc);
  return NextResponse.json(clientJSON({ ...doc, _id: res.insertedId }), { status: 201 });
}
