import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import UserModel from "@/lib/models/user";
import { isUntrackedSender } from "@/lib/inbox-untracked";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Fill in who else is on each existing thread.
 *
 * The sync only ever recorded the senders of replies, so a thread knew the colleague who
 * answered but not the person we had originally written to — we mailed chandu.potti@,
 * ckp@ replied, and chandu.potti@ was nowhere in the portal while the sending platform
 * still showed both.
 *
 * New replies pick everyone up from now on. This is for the threads that already exist,
 * and it needs nothing from the sending platform: every address is already sitting in the
 * messages we stored against each thread.
 */

/** Our own mailboxes — whoever a thread was sent FROM is us, not a participant. */
function ourMailboxes(rows: Array<{ fromEmail?: string; type?: string }>): Set<string> {
  const out = new Set<string>();
  for (const m of rows) {
    if ((m.type || "").toUpperCase() === "REPLY") continue;
    const e = (m.fromEmail || "").toLowerCase().trim();
    if (e) out.add(e);
  }
  return out;
}

function addressesIn(raw: string): string[] {
  // A To/Cc header can carry several, comma or semicolon separated.
  return String(raw || "")
    .split(/[,;]/)
    .map((p) => (p.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [""])[0].toLowerCase())
    .filter(Boolean);
}

export async function POST(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  await connectDB();
  const me = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string } | null>();
  if (!["superadmin", "admin"].includes(me?.role || "")) {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }

  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") || 500), 5000);
  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";

  const threads = await InboxThread.find({ replyCount: { $gt: 0 } })
    .sort({ lastReplyAt: -1 })
    .limit(limit)
    .select("threadKey leadEmail replyParticipants")
    .lean<Array<{ threadKey: string; leadEmail?: string; replyParticipants?: string }>>();

  let updated = 0;
  let unchanged = 0;
  const examples: Array<{ threadKey: string; before: string; after: string }> = [];

  for (const t of threads) {
    const msgs = await InboxMessage.find({ threadKey: t.threadKey })
      .select("fromEmail toEmail type cc")
      .lean<Array<{ fromEmail?: string; toEmail?: string; type?: string; cc?: string }>>()
      .catch(() => []);
    if (msgs.length === 0) { unchanged += 1; continue; }

    const ours = ourMailboxes(msgs);
    const found = new Set<string>();
    for (const m of msgs) {
      for (const a of [...addressesIn(m.fromEmail || ""), ...addressesIn(m.toEmail || ""), ...addressesIn(m.cc || "")]) {
        // Same rule as the sync: a system address here would move the thread into
        // Untracked, because that is the field the Inbox matches on.
        if (!ours.has(a) && !isUntrackedSender(a)) found.add(a);
      }
    }
    if (found.size === 0) { unchanged += 1; continue; }

    // Keep whatever names the sync already worked out; only add missing addresses.
    const existing = String(t.replyParticipants || "").split(/\s+/).filter(Boolean);
    const have = new Set(existing.filter((v) => v.includes("@")).map((v) => v.toLowerCase()));
    const missing = [...found].filter((e) => !have.has(e));
    if (missing.length === 0) { unchanged += 1; continue; }

    const next = [...existing, ...missing].join(" ");
    if (examples.length < 8) examples.push({ threadKey: t.threadKey, before: t.replyParticipants || "", after: next });
    if (!dryRun) await InboxThread.updateOne({ threadKey: t.threadKey }, { $set: { replyParticipants: next } });
    updated += 1;
  }

  return NextResponse.json({ ok: true, dryRun, scanned: threads.length, updated, unchanged, examples });
}
