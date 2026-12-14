import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { actorTabAccess } from "@/lib/admin-tab-access";

export const SUBTRACK_TAB = "subscriptions";

export async function subtrackGuard(actor: unknown): Promise<NextResponse | null> {
  const ok = await actorTabAccess(String(actor || ""), SUBTRACK_TAB).catch(() => false);
  return ok ? null : NextResponse.json({ error: "You don't have access to the Subscription Dashboard." }, { status: 403 });
}

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export function oid(id: string): ObjectId | null {
  try { return new ObjectId(id); } catch { return null; }
}
