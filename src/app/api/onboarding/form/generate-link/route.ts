import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json({ error: "This onboarding flow has been retired. Invite the client with Portal Access instead." }, { status: 410 });
}
