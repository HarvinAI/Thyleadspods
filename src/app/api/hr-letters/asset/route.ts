import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { HR_ASSETS } from "@/lib/hr-letters/assets";

async function canUseHrLetters(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  let u: { role?: string; accessTabs?: string[]; accountType?: string } | null = null;
  try {
    await connectDB();
    u = await UserModel.findOne({ email: e }).select("role accessTabs accountType")
      .lean<{ role?: string; accessTabs?: string[]; accountType?: string }>();
  } catch {
    return false;
  }
  if (!u || u.accountType === "enterprise") return false;
  if (u.role === "superadmin") return true;
  return Array.isArray(u.accessTabs) && u.accessTabs.includes("hr-letters");
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const name = req.nextUrl.searchParams.get("name") || "";
  if (!(await canUseHrLetters(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const b64 = HR_ASSETS[name];
  if (!b64) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(Buffer.from(b64, "base64")), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" },
  });
}
