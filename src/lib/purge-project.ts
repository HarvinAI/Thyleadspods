import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import Watchlist from "@/lib/models/watchlist";
import ClientDetail from "@/lib/models/client-detail";
import ClientMetric from "@/lib/models/client-metric";
import AccountsDailySnapshot from "@/lib/models/accounts-daily-snapshot";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountNews from "@/lib/models/account-news";
import AccountNote from "@/lib/models/account-note";
import ProjectDocument from "@/lib/models/project-document";
import Remark from "@/lib/models/remark";
import Template from "@/lib/models/template";
import PortalCredentialSend from "@/lib/models/portal-credential-send";
import IntakeV13 from "@/lib/models/onboarding/intake-v13";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import ScheduledSend from "@/lib/models/scheduled-send";
import PendingCategoryUpdate from "@/lib/models/pending-category-update";

type Model = { deleteMany: (f: Record<string, unknown>) => Promise<{ deletedCount?: number }> };

const PROJECT_SCOPED: Array<[string, Model]> = [
  ["projectAccounts", ProjectAccount as unknown as Model],
  ["accountLeadLinks", AccountLeadLink as unknown as Model],
  ["clientCampaigns", ClientCampaign as unknown as Model],
  ["campaignSnapshots", CampaignSnapshot as unknown as Model],
  ["watchlists", Watchlist as unknown as Model],
  ["clientDetails", ClientDetail as unknown as Model],
  ["clientMetrics", ClientMetric as unknown as Model],
  ["accountsDailySnapshots", AccountsDailySnapshot as unknown as Model],
  ["accountsSheets", AccountsSheet as unknown as Model],
  ["leadsSheets", LeadsSheet as unknown as Model],
  ["accountNews", AccountNews as unknown as Model],
  ["accountNotes", AccountNote as unknown as Model],
  ["projectDocuments", ProjectDocument as unknown as Model],
  ["remarks", Remark as unknown as Model],
  ["templates", Template as unknown as Model],
  ["portalCredentialSends", PortalCredentialSend as unknown as Model],
  ["intakeForms", IntakeV13 as unknown as Model],
];

const CAMPAIGN_SCOPED: Array<[string, Model]> = [
  ["inboxThreads", InboxThread as unknown as Model],
  ["inboxMessages", InboxMessage as unknown as Model],
  ["scheduledSends", ScheduledSend as unknown as Model],
  ["pendingCategoryUpdates", PendingCategoryUpdate as unknown as Model],
];

export type PurgeResult = { ok: boolean; projectId: string; deleted: Record<string, number>; tombstonedEmails: string[] };

export async function purgeProject(projectId: string, actor = ""): Promise<PurgeResult> {
  await connectDB();
  const deleted: Record<string, number> = {};
  const id = (projectId || "").trim();
  if (!id) return { ok: false, projectId: id, deleted, tombstonedEmails: [] };

  const portalUsers = await UserModel.find({ projectId: id, role: "client" }).select("email").lean<{ email?: string }[]>();
  const tombstonedEmails: string[] = [];
  for (const u of portalUsers) {
    const email = (u.email || "").toLowerCase().trim();
    if (!email) continue;
    try {
      await DeletedSeedEmail.updateOne(
        { email },
        { $set: { email, deletedAt: new Date(), deletedBy: (actor || "system:purge-project").toLowerCase() } },
        { upsert: true },
      );
      tombstonedEmails.push(email);
    } catch { /* best-effort */ }
  }

  const campaignDocs = await ClientCampaign.find({ projectId: id }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number }[]>();
  const snapDocs = await CampaignSnapshot.find({ projectId: id }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number }[]>();
  const campaignIds = [...new Set(
    [...campaignDocs, ...snapDocs].map((d) => d.smartleadCampaignId).filter((n): n is number => typeof n === "number" && n > 0),
  )];

  for (const [label, model] of PROJECT_SCOPED) {
    try {
      const r = await model.deleteMany({ projectId: id });
      deleted[label] = r.deletedCount || 0;
    } catch { deleted[label] = -1; }
  }

  if (campaignIds.length > 0) {
    for (const [label, model] of CAMPAIGN_SCOPED) {
      try {
        const r = await model.deleteMany({ campaignId: { $in: campaignIds } });
        deleted[label] = r.deletedCount || 0;
      } catch { deleted[label] = -1; }
    }
  }

  try {
    const r = await UserModel.deleteMany({ projectId: id, role: "client" });
    deleted.clientUsers = r.deletedCount || 0;
  } catch { deleted.clientUsers = -1; }

  try {
    const r = await Project.deleteMany({ id });
    deleted.project = r.deletedCount || 0;
  } catch { deleted.project = -1; }

  return { ok: true, projectId: id, deleted, tombstonedEmails };
}
