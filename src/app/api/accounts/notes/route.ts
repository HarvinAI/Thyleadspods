import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountNote from "@/lib/models/account-note";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type NoteDoc = { id: string; body: string; author: string; createdAt?: Date };

function allowed(role: string): boolean {
  return role === "superadmin" || role === "admin" || role === "pod";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!allowed(await actorRole(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const domain = (req.nextUrl.searchParams.get("domain") || "").trim().toLowerCase();
  if (!projectId || !domain) return NextResponse.json({ error: "projectId and domain required" }, { status: 400 });

  await connectDB();
  const notes = await AccountNote.find({ projectId, domain }).sort({ createdAt: -1 }).lean<NoteDoc[]>();
  return NextResponse.json({
    notes: notes.map((n) => ({ id: n.id, body: n.body, author: n.author, createdAt: n.createdAt?.toISOString?.() || null })),
  });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; domain?: string; body?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  if (!allowed(await actorRole(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const projectId = String(body.projectId || "").trim();
  const domain = String(body.domain || "").trim().toLowerCase();
  const text = String(body.body || "").trim();
  if (!projectId || !domain) return NextResponse.json({ error: "projectId and domain required" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "note body required" }, { status: 400 });

  await connectDB();
  const doc = await AccountNote.create({ id: randomUUID(), projectId, domain, body: text, author: actor.toLowerCase() });
  return NextResponse.json({ ok: true, note: { id: doc.id, body: doc.body, author: doc.author, createdAt: doc.createdAt?.toISOString?.() || null } });
}

export async function DELETE(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!allowed(await actorRole(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await connectDB();
  const res = await AccountNote.deleteOne({ id });
  if (res.deletedCount === 0) return NextResponse.json({ error: "note not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
