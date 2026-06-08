import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { sendHtmlEmail } from "@/lib/mailer";
import { sanitizeEmailHtml } from "@/lib/sanitize-email-html";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function isEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const to = String(body.to || "").trim();
  if (!isEmail(to)) return NextResponse.json({ error: "A valid recipient email is required" }, { status: 400 });
  const subject = String(body.subject || "(no subject)").slice(0, 250);
  const html = sanitizeEmailHtml(String(body.body || "")) || "<p>(empty email)</p>";
  const wrapped = `<div style="font-family: -apple-system, system-ui, sans-serif; font-size: 14px; line-height: 1.6; color: #1e293b;">${html}<hr style="margin-top:24px;border:none;border-top:1px solid #e2e8f0"/><p style="font-size:11px;color:#94a3b8">This is a test send from your campaign builder. Merge tags are filled with sample values.</p></div>`;
  try {
    const result = await sendHtmlEmail({ to, subject: `[TEST] ${subject}`, html: wrapped });
    if (!result.ok) return NextResponse.json({ error: result.error || "Send failed" }, { status: 502 });
    return NextResponse.json({ ok: true, providerId: result.providerId });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Send failed" }, { status: 502 });
  }
}
