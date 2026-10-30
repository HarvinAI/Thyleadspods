import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { enterpriseActor, type EnterpriseActor } from "@/lib/enterprise/enterprise";

export function mailboxFilterFor(actor: EnterpriseActor): Record<string, unknown> | null {
  if (actor.entRole === "ent_admin") return { companyId: actor.companyId };
  if (actor.entRole === "sdr") return { companyId: actor.companyId, ownerEmail: (actor.impersonating ? actor.viewedEmail || "" : actor.email).toLowerCase() };
  return null;
}

export type MailboxRow = {
  id: string;
  fromEmail: string;
  fromName: string;
  ownerEmail: string;
  verified: boolean;
  isPrimary: boolean;
  createdAt: string | null;
  connected: boolean;
  platformAccountId: number | null;
  platformError: string;
};

export async function listMailboxes(actorEmail: string): Promise<{ actor: EnterpriseActor | null; rows: MailboxRow[] }> {
  const actor = await enterpriseActor(actorEmail);
  if (!actor) return { actor: null, rows: [] };
  const filter = mailboxFilterFor(actor);
  if (!filter) return { actor, rows: [] };

  await connectDB();
  const docs = await EnterpriseMailbox.find(filter).sort({ isPrimary: -1, createdAt: 1 }).lean<Array<{
    _id: { toString(): string }; fromEmail?: string; fromName?: string; ownerEmail?: string;
    verifiedAt?: Date | null; isPrimary?: boolean; createdAt?: Date;
    platformAccountId?: number | null; platformError?: string;
  }>>();

  return {
    actor,
    rows: docs.map((d) => ({
      id: String(d._id),
      fromEmail: d.fromEmail || "",
      fromName: d.fromName || "",
      ownerEmail: d.ownerEmail || "",
      verified: !!d.verifiedAt,
      isPrimary: !!d.isPrimary,
      createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
      connected: !!d.platformAccountId,
      platformAccountId: d.platformAccountId ?? null,
      platformError: d.platformError || "",
    })),
  };
}

export async function ensurePrimaryMailbox(actor: EnterpriseActor): Promise<void> {
  if (actor.entRole !== "sdr" && actor.entRole !== "ent_admin") return;
  if (actor.impersonating) return;
  await connectDB();
  const email = actor.email.toLowerCase();
  await EnterpriseMailbox.updateOne(
    { companyId: actor.companyId, fromEmail: email },
    {
      $setOnInsert: {
        companyId: actor.companyId,
        ownerEmail: email,
        fromEmail: email,
        fromName: actor.name || "",
        verifiedAt: new Date(),
        isPrimary: true,
        addedBy: email,
      },
    },
    { upsert: true },
  ).catch(() => undefined);
}
