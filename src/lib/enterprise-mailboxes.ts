import { connectDB } from "@/lib/mongodb";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import { enterpriseActor, type EnterpriseActor } from "@/lib/enterprise";

/**
 * Who can see which sending addresses inside a company.
 *
 * One rule, in one place, because three surfaces ask it — the mailbox list, the campaign
 * wizard's sender picker, and the delete endpoint — and a per-surface answer is how one of
 * them ends up showing an SDR a colleague's senders.
 *
 *   head of sales : every address in the company
 *   SDR           : the addresses they attached, and no one else's
 *   account exec  : none, because an AE does not send
 */
export function mailboxFilterFor(actor: EnterpriseActor): Record<string, unknown> | null {
  if (actor.entRole === "ent_admin") return { companyId: actor.companyId };
  if (actor.entRole === "sdr") return { companyId: actor.companyId, ownerEmail: actor.email.toLowerCase() };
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
  /** Registered with the sending platform, so a campaign can actually send from it. */
  connected: boolean;
  /**
   * The platform's own id for this address.
   *
   * This is what a campaign is assigned, not our record's id — the assignment endpoint
   * speaks the platform's numbering, and handing it a Mongo id produces NaN and a refusal
   * that reads as "email_account_ids required".
   */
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

/**
 * Make sure an SDR's own login address is present as a sender.
 *
 * They already proved they control it by signing in with it, so it starts verified — and
 * it is marked primary so the list can say plainly that it is their own address rather
 * than something extra they attached.
 */
export async function ensurePrimaryMailbox(actor: EnterpriseActor): Promise<void> {
  if (actor.entRole !== "sdr" && actor.entRole !== "ent_admin") return;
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
