import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import InboxThread from "@/lib/models/inbox-thread";
import ClientDetail from "@/lib/models/client-detail";
import InboxMessage from "@/lib/models/inbox-message";
import { fetchAllEmailAccounts } from "@/lib/smartlead";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

// Same derivation the sync uses, so a repaired thread matches what a fresh sync
// would have written.
function humanizeLocalPart(email: string): { first: string; last: string } {
  const local = (email || "").split("@")[0] || "";
  const parts = local.split(/[._\-+]+/).filter((p) => p && /[a-zA-Z]/.test(p) && !/^\d+$/.test(p));
  const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "");
  const [f = "", ...r] = parts.map(cap);
  return { first: f, last: r.join(" ") };
}

const norm = (s: string) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();

type ThreadRow = {
  threadKey: string;
  leadEmail?: string;
  leadFirstName?: string;
  leadLastName?: string;
};

type Repair = { threadKey: string; leadEmail: string; from: string; to: string };

// Repairs inbox threads that were labelled with the SENDING MAILBOX's owner instead of
// the lead — e.g. a thread for kushagra.kaushik@sentinelone.com showing "Prachi Dev".
// The name is only replaced when it exactly matches one of our own mailbox from-names
// AND the lead is not on one of our sending domains, so a genuine contact who happens
// to share a name is never touched. Dry run unless `apply: true`.
export async function POST(req: NextRequest) {
  let body: { actor?: string; apply?: boolean };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  const apply = body.apply === true;
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admin or superadmin only" }, { status: 403 });
  }

  await connectDB();

  // The mailbox list is behind a deadline-raced cache and can come back partial (prod
  // returned 14 of ~70), so it is only a hint. The reliable evidence is per-thread: a
  // message we SENT names the mailbox that sent it, and the buggy code copied exactly
  // that mailbox's display name onto the lead.
  const accounts = await fetchAllEmailAccounts({ force: true }).catch(() => []);
  const senderNames = new Set(accounts.map((a) => norm(a.from_name || "")).filter(Boolean));
  const senderDomains = new Set(
    accounts.map((a) => (a.from_email || "").toLowerCase().split("@")[1] || "").filter(Boolean),
  );

  const sentRows = await InboxMessage.find({ type: { $not: /reply/i }, fromEmail: { $nin: ["", null] } })
    .select("threadKey fromEmail").lean<Array<{ threadKey?: string; fromEmail?: string }>>();
  const sentByThread = new Map<string, Set<string>>();
  for (const m of sentRows) {
    if (!m.threadKey || !m.fromEmail) continue;
    const set = sentByThread.get(m.threadKey) || new Set<string>();
    set.add(m.fromEmail.toLowerCase());
    sentByThread.set(m.threadKey, set);
    senderDomains.add(m.fromEmail.toLowerCase().split("@")[1] || "");
  }

  const threads = await InboxThread.find({
    $or: [{ leadFirstName: { $nin: ["", null] } }, { leadLastName: { $nin: ["", null] } }],
  }).select("threadKey leadEmail leadFirstName leadLastName").lean<ThreadRow[]>();

  const repairs: Repair[] = [];
  const unfixable: Array<{ threadKey: string; leadEmail: string; name: string; reason: string }> = [];

  for (const t of threads) {
    const stored = norm(`${t.leadFirstName || ""} ${t.leadLastName || ""}`);
    if (!stored) continue;
    const storedFirst = norm(t.leadFirstName || "");

    // Wrong if the stored name is one of our mailbox display names, OR if its first name
    // is the local part of an address THIS thread was sent from (e.g. "Prachi Dev" on a
    // thread sent from prachi@…). The second test needs no Smartlead data at all.
    const ourSends = sentByThread.get(t.threadKey) || new Set<string>();
    const matchesOwnSender = [...ourSends].some((addr) => {
      const h = humanizeLocalPart(addr);
      return !!h.first && norm(h.first) === storedFirst;
    });
    if (!senderNames.has(stored) && !matchesOwnSender) continue;

    const email = (t.leadEmail || "").toLowerCase();
    const domain = email.split("@")[1] || "";
    // The lead genuinely being one of our own addresses is not a mislabel.
    if (!email || senderDomains.has(domain)) continue;

    const derived = humanizeLocalPart(email);
    const to = `${derived.first} ${derived.last}`.trim();
    if (!derived.first) {
      unfixable.push({ threadKey: t.threadKey, leadEmail: email, name: stored, reason: "address has no usable name" });
      continue;
    }
    // Only overwrite when the address yields a name that actually reads as one. Addresses
    // like fa1@, nakulb4@ or akash21052000singh@ derive to junk — writing that would be
    // worse than the wrong-but-human name already stored, so leave those for a human.
    if (/\d/.test(to)) {
      unfixable.push({ threadKey: t.threadKey, leadEmail: email, name: stored, reason: "address derives to a name containing digits" });
      continue;
    }
    if (derived.first.length < 2 || (derived.last && derived.last.length < 2)) {
      unfixable.push({ threadKey: t.threadKey, leadEmail: email, name: stored, reason: "address derives to initials, not a name" });
      continue;
    }
    if (norm(to) === stored) continue; // already correct
    // If the stored name already contains everything the address yields, it is richer
    // than what we would write — e.g. a real "Sandeep Malu" at sandeep@voltas.com whose
    // first name merely coincides with one of our mailboxes. Keep the fuller name.
    const storedTokens = new Set(stored.split(" ").filter(Boolean));
    const derivedTokens = to.toLowerCase().split(" ").filter(Boolean);
    if (derivedTokens.every((t) => storedTokens.has(t))) {
      unfixable.push({ threadKey: t.threadKey, leadEmail: email, name: stored, reason: "stored name already contains the address-derived name — kept as richer" });
      continue;
    }
    repairs.push({
      threadKey: t.threadKey,
      leadEmail: email,
      from: `${t.leadFirstName || ""} ${t.leadLastName || ""}`.trim(),
      to,
    });
  }

  if (!apply) {
    return NextResponse.json({ dryRun: true, senderNames: senderNames.size, wouldRepair: repairs.length, repairs, unfixable });
  }

  let threadsFixed = 0;
  let pipelineFixed = 0;
  for (const r of repairs) {
    const derived = humanizeLocalPart(r.leadEmail);
    await InboxThread.updateOne(
      { threadKey: r.threadKey },
      { $set: { leadFirstName: derived.first, leadLastName: derived.last } },
    ).catch(() => undefined);
    threadsFixed++;
    // The pipeline row (Meeting Details) was built from the thread, so it carries the
    // same wrong name. Matched on the contact email, which was always correct.
    const res = await ClientDetail.updateMany(
      { contactEmail: r.leadEmail, contactName: r.from },
      { $set: { contactName: r.to } },
    ).catch(() => null);
    pipelineFixed += res?.modifiedCount || 0;
  }

  return NextResponse.json({ dryRun: false, threadsFixed, pipelineFixed, repairs, unfixable });
}
