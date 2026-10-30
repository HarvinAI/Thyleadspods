import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { connectUrl } from "@/lib/enterprise/ae-calendar";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { actor?: string };
  const actor = String(body.actor || "").trim().toLowerCase();
  if (!actor || !actor.includes("@")) {
    return NextResponse.json({ error: "actor required" }, { status: 400 });
  }
  await connectDB();
  const exists = await UserModel.exists({ email: actor });
  if (!exists) return NextResponse.json({ error: "Unknown user" }, { status: 404 });
  return NextResponse.json({ url: connectUrl(actor, "/attendance") });
}
