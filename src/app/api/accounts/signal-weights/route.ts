import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { DEFAULT_SIGNAL_WEIGHTS, SIGNAL_KEYS, SIGNAL_LABELS, mergeWeights, type SignalWeights } from "@/lib/account-signals";
import { getProjectWeights, setProjectWeights, rescoreProjectSignals, applyAccountScores } from "@/lib/account-signals-store";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const META = SIGNAL_KEYS.map((k) => ({ key: k, label: SIGNAL_LABELS[k], default: DEFAULT_SIGNAL_WEIGHTS[k] }));

export async function GET(req: NextRequest) {
  const role = await actorRole(req.nextUrl.searchParams.get("actor") || "");
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const weights = await getProjectWeights(projectId);
  return NextResponse.json({ weights, defaults: DEFAULT_SIGNAL_WEIGHTS, meta: META });
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const role = await actorRole(String(body.actor || ""));
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const incoming = (body.weights || {}) as Partial<SignalWeights>;
  const weights = mergeWeights(incoming);
  await setProjectWeights(projectId, weights);

  // When the Account Intelligence view sends the exact per-account scores it is
  // showing, persist those verbatim so Data Building + Verified show the same
  // number. Otherwise re-score from already-stored signals.
  const accountScores = Array.isArray(body.accountScores)
    ? (body.accountScores as Array<{ domain?: unknown; score?: unknown }>)
        .map((s) => ({ domain: String(s.domain || "").trim(), score: Number(s.score) || 0 }))
        .filter((s) => s.domain)
    : [];
  if (accountScores.length > 0) {
    const applied = await applyAccountScores(projectId, accountScores);
    return NextResponse.json({ ok: true, weights, rescored: applied, source: "explicit" });
  }
  // Re-score every account from already-stored news — cheap, no external API.
  const { updated, withSignals } = await rescoreProjectSignals(projectId, weights);
  return NextResponse.json({ ok: true, weights, rescored: updated, withSignals });
}
