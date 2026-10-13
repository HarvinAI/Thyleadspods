import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import AeContact from "@/lib/models/ae-contact";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { loadAeMeetings } from "@/lib/enterprise/ae-meetings";
import { aeKnownContacts, contactKeyOf, matchContact } from "@/lib/enterprise/ae-contacts";

export const dynamic = "force-dynamic";

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

const FREE = /^(gmail|googlemail|yahoo|outlook|hotmail|icloud|proton|protonmail|aol|live|msn|me|zoho|rediffmail)\./;

function domainOfEmail(email: string): string {
  const d = (email.split("@")[1] || "").toLowerCase();
  return d && !FREE.test(d) ? d : "";
}

type Doc = { tags?: string[]; notes?: Array<{ id?: string; by?: string; byName?: string; text?: string; at?: Date }> };

function shapeDoc(d: Doc | null) {
  return {
    tags: d?.tags || [],
    notes: (d?.notes || []).map((n) => ({ id: n.id || "", by: n.by || "", byName: n.byName || "", text: n.text || "", at: n.at ? new Date(n.at).getTime() : 0 }))
      .sort((a, b) => b.at - a.at),
  };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await aeIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const probe = { email: clean(sp.get("email"), 200).toLowerCase(), linkedin: clean(sp.get("linkedin"), 300), name: clean(sp.get("name"), 120), company: clean(sp.get("company"), 160) };
  const meetings = await loadAeMeetings(me);
  const known = await aeKnownContacts(me, meetings);
  const hit = matchContact(known, probe);
  const email = hit?.email || probe.email;
  const domain = hit?.domain || domainOfEmail(email);
  const company = hit?.company || probe.company;
  const related = meetings
    .filter((m) => (email && m.email.toLowerCase() === email) || (domain && m.domain === domain) || (!!company && m.company.toLowerCase() === company.toLowerCase()))
    .sort((a, b) => b.startAt - a.startAt)
    .slice(0, 5)
    .map((m) => ({ key: m.key, title: m.meetingType || m.title, startAt: m.startAt, status: m.status }));
  const key = contactKeyOf({ email, linkedin: hit?.linkedin || probe.linkedin, name: hit?.name || probe.name });
  await connectDB();
  const doc = key ? await AeContact.findOne({ companyId: me.companyId, ownerEmail: me.email, contactKey: key }).lean<Doc | null>() : null;
  return NextResponse.json({
    key,
    known: !!hit,
    contact: {
      name: hit?.name || probe.name, title: hit?.title || "", company, domain, email,
      phone: hit?.phone || "", linkedin: hit?.linkedin || probe.linkedin, industry: hit?.industry || "", location: hit?.location || "",
      opportunityId: hit?.opportunityId || "",
    },
    meetings: related,
    ...shapeDoc(doc),
  });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const key = clean(b.key, 400).toLowerCase();
  if (!key) return NextResponse.json({ error: "Pick a contact first" }, { status: 400 });
  const action = clean(b.action, 20);
  const filter = { companyId: me.companyId, ownerEmail: me.email, contactKey: key };
  await connectDB();
  if (action === "tag-add") {
    const tag = clean(b.tag, 40);
    if (!tag) return NextResponse.json({ error: "Type a tag" }, { status: 400 });
    await AeContact.updateOne(filter, { $addToSet: { tags: tag }, $setOnInsert: { name: clean(b.name, 120) } }, { upsert: true });
  } else if (action === "tag-remove") {
    await AeContact.updateOne(filter, { $pull: { tags: clean(b.tag, 40) } });
  } else if (action === "note") {
    const text = clean(b.text, 2000);
    if (!text) return NextResponse.json({ error: "Write a note first" }, { status: 400 });
    await AeContact.updateOne(filter, {
      $push: { notes: { id: crypto.randomUUID(), by: me.email, byName: me.name, text, at: new Date() } },
      $setOnInsert: { name: clean(b.name, 120) },
    }, { upsert: true });
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  const doc = await AeContact.findOne(filter).lean<Doc | null>();
  return NextResponse.json({ ok: true, ...shapeDoc(doc) });
}
