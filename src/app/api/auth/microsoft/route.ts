import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { getSeedUser, reconcileRoleFromSeed } from "@/lib/seed-users";
import { expectedStatusForEmail, notifySuperadminOfPendingUser } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

interface MsProfile { id: string; email: string; name: string; }

// Verify the Microsoft token by using it against Microsoft Graph — if Graph
// returns the profile, the access token is valid and issued for this user.
async function fetchMsProfile(accessToken: string): Promise<MsProfile> {
  const res = await fetch("https://graph.microsoft.com/v1.0/me", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!res.ok) throw new Error("Invalid Microsoft token");
  const d = (await res.json()) as { id?: string; mail?: string; userPrincipalName?: string; displayName?: string };
  const email = String(d.mail || d.userPrincipalName || "").toLowerCase().trim();
  return { id: String(d.id || ""), email, name: String(d.displayName || email.split("@")[0] || "") };
}

export async function POST(req: NextRequest) {
  await connectDB();
  const { accessToken } = await req.json();
  if (!accessToken) return NextResponse.json({ error: "Missing token" }, { status: 400 });

  let profile: MsProfile;
  try { profile = await fetchMsProfile(accessToken); }
  catch { return NextResponse.json({ error: "Invalid Microsoft token" }, { status: 401 }); }
  if (!profile.email) return NextResponse.json({ error: "Could not read your Microsoft email" }, { status: 401 });

  const email = profile.email;
  let user = await UserModel.findOne({ email });

  if (!user && (await DeletedSeedEmail.exists({ email }))) {
    return NextResponse.json({ error: "This account has been removed. Contact an administrator to be re-invited." }, { status: 403 });
  }

  // Existing accounts (including invited external users) can sign in with Microsoft
  // regardless of domain. Brand-new self-signup stays restricted to @thyleads.com.
  if (!user) {
    const allowed = email.endsWith("@thyleads.com") || email === "akash21052000singh@gmail.com";
    if (!allowed) {
      return NextResponse.json({ error: "No account found for this email. Ask an administrator to invite you." }, { status: 403 });
    }
  }

  if (user) {
    if (!user.microsoftId) user.microsoftId = profile.id;
    if (profile.name && user.orgRole === "member") user.name = profile.name;
    user.verified = true;
    await user.save();
    await reconcileRoleFromSeed(user);
  } else {
    const seed = getSeedUser(email);
    const status = expectedStatusForEmail(email);
    user = await UserModel.create({
      name: profile.name,
      email,
      microsoftId: profile.id,
      avatarUrl: "",
      role: seed?.role ?? "pod",
      podId: seed?.podId ?? "",
      projectId: seed?.projectId ?? "",
      approverId: seed?.approverId ?? "bharath",
      verified: true,
      status,
    });
    if (status === "pending") {
      await notifySuperadminOfPendingUser(profile.name, email);
    }
  }

  if (user.status === "pending") {
    return NextResponse.json({ error: "Your account is awaiting approval from the superadmin." }, { status: 403 });
  }
  if (user.status === "rejected") {
    return NextResponse.json({ error: "Your account has been rejected." }, { status: 403 });
  }

  UserModel.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }).catch(() => {});

  return NextResponse.json({
    user: {
      name: user.name,
      email: user.email,
      role: user.role,
      podId: user.podId || undefined,
      projectId: user.projectId || undefined,
      approverId: user.approverId || "",
      avatarUrl: user.avatarUrl || undefined,
      orgId: user.orgId || undefined,
      orgRole: user.orgRole || undefined,
      clientAccess: user.clientAccess && typeof user.clientAccess === "object" ? user.clientAccess : {},
    },
  });
}
