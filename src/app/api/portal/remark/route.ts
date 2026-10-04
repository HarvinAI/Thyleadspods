import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json({ error: "The client portal is read-only." }, { status: 403 });
}
