import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { actorIsStaff } from "@/lib/accounts-finder-actor";
import { evaluatePage, type PageEvidence } from "@/lib/accounts-finder";
import { scanSingleUrl, lookupKnownBrand, normalizeScanDomain } from "@/lib/techscan";
import { resolveCategory } from "@/lib/accounts-finder-categories";
import { clientIcpCategories, qualify } from "@/lib/accounts-finder-qualify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Everything one page read can answer, in one request.
 *
 * Three questions used to need three tools: should this client talk to this company, what
 * is it built with, and what does it sell. They all read the same rendered page, so making
 * them three round trips meant opening the page three times and getting three chances to
 * disagree about what was on it.
 *
 * The parts stay independent. A tech scan that fails does not cost you the verdict, and a
 * verdict that says "already an account" does not stop you seeing the stack — a researcher
 * looking at an existing account usually wants exactly that.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const projectId = String(body.projectId || "").trim();
  const evidence = body.evidence as (PageEvidence & { cookies?: string }) | undefined;

  if (!(await actorIsStaff(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!evidence?.url) return NextResponse.json({ error: "No page to look at" }, { status: 400 });

  await connectDB();
  const project = projectId
    ? await Project.findOne({ id: projectId }).select("id clientName").lean<{ id: string; clientName?: string } | null>()
    : null;
  if (projectId && !project) return NextResponse.json({ error: "Unknown client" }, { status: 404 });

  const domain = normalizeScanDomain(evidence.url);

  const [verdict, scan] = await Promise.all([
    projectId
      ? evaluatePage(projectId, evidence, project?.clientName).catch((e) => ({ error: e instanceof Error ? e.message : "Could not judge this page" }))
      : Promise.resolve(null),
    // The same engine the Tech Scanner tab runs, handed the DOM the extension already has
    // rather than being asked to fetch the page again.
    scanSingleUrl(evidence.url, {
      pageData: {
        html: evidence.html,
        scriptSrcs: evidence.scriptSrcs,
        networkUrls: evidence.networkUrls,
        jsGlobals: evidence.jsGlobals,
        cookies: evidence.cookies,
      },
    }).catch((e) => ({ error: e instanceof Error ? e.message : "Could not read the stack" })),
  ]);

  /**
   * What this company sells.
   *
   * Two sources that answer differently and are both worth having: the scanner's own
   * company record, which knows real brands by name, and the consumer taxonomy, which can
   * place a company it has never heard of from the words on its page.
   */
  const scanned = "error" in (scan as object) ? null : (scan as Awaited<ReturnType<typeof scanSingleUrl>>);
  const known = lookupKnownBrand(domain);
  const meta = scanned?.companyMeta || {};
  const fromPage = resolveCategory(
    [evidence.title || "", evidence.meta?.description || "", evidence.meta?.keywords || ""].join(" "),
  );

  /**
   * Whether this is in the client's market, decided here rather than left to a person.
   *
   * The verdict says a company is commercially interesting; this says whether it is
   * interesting to THIS client. Of 152 companies one run produced, 78 were in the client's
   * category — and separating those by hand afterwards was the job this is meant to remove.
   */
  const v = (verdict || {}) as Record<string, unknown>;
  const icp = projectId ? await clientIcpCategories(projectId) : [];
  const qualification = projectId && verdict && !("error" in v)
    ? qualify(
        {
          category: (meta.category || known?.category || fromPage?.label || "") as string,
          subCategory: (meta.subCategory || known?.subCategory || "") as string,
          d2cScore: Number((v.d2c as { score?: number } | undefined)?.score || 0),
          relevanceScore: Number((v.relevance as { score?: number } | undefined)?.score || 0),
          competitors: ((v.engagement as Array<{ label: string }> | undefined) || []).map((e) => e.label),
          commerce: ((v.commerce as Array<{ label: string }> | undefined) || []).map((c) => c.label),
          appPresence: (meta.appPresence || "") as string,
          standing: String(v.standing || ""),
        },
        icp,
        project?.clientName || "",
      )
    : null;

  return NextResponse.json({
    ok: true,
    domain,
    clientName: project?.clientName || "",
    icp,
    qualification,
    verdict,
    tech: scanned
      ? { technologies: scanned.technologies || [], count: scanned.count || 0, blocked: !!scanned.blocked, message: scanned.message || "" }
      : { technologies: [], count: 0, error: (scan as { error?: string }).error || "" },
    category: {
      // The scanner's record first: it is a fact about a named company, where the taxonomy
      // is an inference from wording.
      category: meta.category || known?.category || fromPage?.label || "",
      subCategory: meta.subCategory || known?.subCategory || "",
      source: meta.category ? "scanner" : known?.category ? "brand record" : fromPage ? "page wording" : "",
      taxonomyCategory: fromPage?.label || "",
      region: meta.region || known?.region || "",
      businessModel: meta.businessModel || "",
      appPresence: meta.appPresence || "",
      offlineStores: meta.offlineStores || known?.stores || "",
      monthlyVisits: meta.monthlyVisitsFormatted || "",
    },
  });
}
