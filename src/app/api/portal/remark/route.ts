import { NextResponse } from "next/server";

export async function POST() {
  // The client portal is read-only — clients can no longer edit meeting remarks.
  return NextResponse.json({ error: "The client portal is read-only." }, { status: 403 });
}
