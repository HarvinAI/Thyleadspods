import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import AccountNews from "@/lib/models/account-news";
import ProjectAccount from "@/lib/models/project-account";
import Project from "@/lib/models/project";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Read-only. Answers two different questions that look identical in the UI:
//   1. is there any stored news at all?
//   2. is it stored but failing to attach because the keys no longer line up?
// The intelligence tab joins AccountNews.domain to the account's domain, so a rename or
// re-import can leave rows that exist but never render.
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const [docs, withItems] = await Promise.all([
    AccountNews.countDocuments({}),
    AccountNews.countDocuments({ "items.0": { $exists: true } }),
  ]);

  const agg = await AccountNews.aggregate([
    { $group: {
      _id: "$projectId",
      docs: { $sum: 1 },
      items: { $sum: { $size: { $ifNull: ["$items", []] } } },
      newest: { $max: "$fetchedAt" },
      oldest: { $min: "$fetchedAt" },
      errors: { $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ["$error", ""] } }, 0] }, 1, 0] } },
    } },
    { $sort: { items: -1 } },
    { $limit: 30 },
  ]).catch(() => [] as Array<Record<string, unknown>>);

  // For the projects that do hold news, check how many of those domains still exist as
  // accounts — a low match rate means the data is there but orphaned.
  const perProject: Array<Record<string, unknown>> = [];
  for (const g of agg as Array<{ _id: string; docs: number; items: number; newest?: Date; oldest?: Date; errors: number }>) {
    const projectId = g._id;
    const newsDomains = await AccountNews.find({ projectId }).select("domain").lean<Array<{ domain?: string }>>();
    const domains = newsDomains.map((d) => (d.domain || "").toLowerCase()).filter(Boolean);
    const matched = domains.length
      ? await ProjectAccount.countDocuments({ projectId, $or: [{ domain: { $in: domains } }, { acctKey: { $in: domains } }] })
      : 0;
    const proj = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>();
    perProject.push({
      projectId,
      clientName: proj?.clientName || "",
      newsDocs: g.docs,
      newsItems: g.items,
      withErrors: g.errors,
      newestFetch: g.newest || null,
      oldestFetch: g.oldest || null,
      domainsStillMatchingAnAccount: matched,
      orphanedDomains: Math.max(0, domains.length - matched),
    });
  }

  return NextResponse.json({
    stored: docs > 0,
    totalNewsDocs: docs,
    docsHoldingItems: withItems,
    emptyDocs: docs - withItems,
    perProject,
    note: docs === 0
      ? "No AccountNews documents exist. Nothing has been stored, or the collection was cleared (see /api/accounts/reset and /api/admin/cleanup-master-and-sheets, both of which delete it)."
      : "News is stored; compare domainsStillMatchingAnAccount against newsDocs to see whether it can attach.",
  });
}
