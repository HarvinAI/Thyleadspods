import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook } from "@/lib/enterprise/sdr-book";
import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const LEADGEN_BASE_URL = process.env.LEADGEN_API_URL || "https://data-mining-production-1374.up.railway.app/api/v1";
const LEADGEN_API_KEY = process.env.LEADGEN_API_KEY || "my-secret-api-123";

function leadgenHeaders() {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (LEADGEN_API_KEY) {
    headers["X-API-Key"] = LEADGEN_API_KEY;
  }
  return headers;
}

// 1. GET: Poll job status and fetch results when completed
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const jobId = (sp.get("jobId") || "").trim();
    const actor = (sp.get("actor") || "").trim();

    if (!jobId) {
      return NextResponse.json({ error: "jobId is required" }, { status: 400 });
    }

    const me = await sdrIdentity(actor, { allowHead: true, allowAe: true });
    if (!me) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const statusRes = await fetch(`${LEADGEN_BASE_URL}/jobs/${encodeURIComponent(jobId)}`, {
      headers: leadgenHeaders(),
      cache: "no-store",
    });

    if (!statusRes.ok) {
      const err = await statusRes.text();
      return NextResponse.json({ error: `Job status query failed: ${err}` }, { status: statusRes.status });
    }

    const job = await statusRes.json();

    if (job.status === "processing") {
      return NextResponse.json({
        status: "processing",
        progress_message: job.progress_message || "Scoring accounts in progress...",
        summary: job.summary,
      });
    }

    if (job.status === "success" || job.status === "completed") {
      const resultsRes = await fetch(`${LEADGEN_BASE_URL}/jobs/${encodeURIComponent(jobId)}/results`, {
        headers: leadgenHeaders(),
        cache: "no-store",
      });

      if (!resultsRes.ok) {
        return NextResponse.json({ error: "Failed to fetch completed job results." }, { status: resultsRes.status });
      }

      const resultsJson = await resultsRes.json();
      return NextResponse.json({
        status: "success",
        results: resultsJson.results || [],
        summary: resultsJson.summary || job.summary,
      });
    }

    // Failed status
    return NextResponse.json({
      status: "failed",
      error: job.error || "Job failed during processing.",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error checking score job";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// 2. POST: Start score job OR Confirm & persist scores
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const actor = String(body.actor || "").trim();
    const me = await sdrIdentity(actor, { allowHead: true, allowAe: true });
    if (!me) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const action = String(body.action || "start");

    // Action A: Confirm and save scores to MongoDB
    if (action === "confirm") {
      const results = Array.isArray(body.results) ? body.results : [];
      if (results.length === 0) {
        return NextResponse.json({ error: "No results to confirm." }, { status: 400 });
      }

      await connectDB();
      let updatedCount = 0;
      const touchedProjects = new Set<string>();

      for (const item of results) {
        const domain = String(item.domain || "").toLowerCase().trim();
        const score = typeof item.score === "number" ? Math.round(item.score) : null;
        if (!domain || score === null) continue;

        const filter: Record<string, unknown> = {
          domain: domain,
        };
        if (item.projectId) {
          filter.projectId = item.projectId;
          touchedProjects.add(item.projectId);
        } else if (me.projectIds.length > 0) {
          filter.projectId = { $in: me.projectIds };
        }

        const updateRes = await ProjectAccount.updateMany(filter, {
          $set: {
            score: score,
            "extras.scoreReason": item.reason || "",
            "extras.scoreConfidence": item.confidence || "",
            "extras.scoredAt": new Date().toISOString(),
          },
        });

        updatedCount += updateRes.modifiedCount || 0;
      }

      for (const pid of touchedProjects) {
        await rebuildProjectAccounts(pid).catch(() => 0);
      }
      invalidateSdrBook(me);

      return NextResponse.json({
        ok: true,
        message: `Successfully updated scores for ${updatedCount} account(s).`,
        updatedCount,
      });
    }

    // Action B: Score Companies via External API (/layers/score)
    const companies = Array.isArray(body.companies) ? body.companies : [];
    if (companies.length === 0) {
      return NextResponse.json({ error: "No companies provided to score." }, { status: 400 });
    }

    // Map domain -> projectId so we can retain project associations
    const projectByDomain = new Map<string, string>();
    for (const c of companies) {
      if (c.domain && c.projectId) {
        projectByDomain.set(String(c.domain).toLowerCase().trim(), c.projectId);
      }
    }

    // Parse target_industry: support string array or comma-separated list
    let targetIndustry: string[] | undefined = undefined;
    if (Array.isArray(body.target_industry)) {
      targetIndustry = body.target_industry.map(String).map((s: string) => s.trim()).filter(Boolean);
    } else if (typeof body.target_industry === "string" && body.target_industry.trim()) {
      targetIndustry = body.target_industry.split(",").map((s: string) => s.trim()).filter(Boolean);
    }

    const scorePayload = {
      company_name: String(body.company_name || "Harvin").trim(),
      customer_profile: String(body.customer_profile || "").trim(),
      target_industry: targetIndustry && targetIndustry.length > 0 ? targetIndustry : undefined,
      min_score: Number(body.min_score) || 60,
      enrich: Boolean(body.enrich),
      companies: companies.slice(0, 50).map((c: any) => ({
        company_name: c.company_name || c.domain,
        domain: c.domain,
        content_preview: c.content_preview || undefined,
      })),
    };

    const externalRes = await fetch(`${LEADGEN_BASE_URL}/layers/score`, {
      method: "POST",
      headers: leadgenHeaders(),
      body: JSON.stringify(scorePayload),
    });

    const externalJson = await externalRes.json().catch(() => ({}));

    if (!externalRes.ok) {
      const errMsg = externalJson.error?.message || externalJson.error || externalJson.message || "External scoring API failed.";
      return NextResponse.json({ error: errMsg }, { status: externalRes.status || 502 });
    }

    const rawResults = Array.isArray(externalJson.results) ? externalJson.results : [];
    const mappedResults = rawResults.map((r: any) => ({
      company_name: r.company_name || "",
      domain: r.domain || "",
      score: typeof r.score === "number" ? r.score : null,
      confidence: r.confidence || "",
      passed_threshold: !!r.passed_threshold,
      reason: r.reason || "",
      industry_fit: r.industry_fit,
      decision_maker_fit: r.decision_maker_fit,
      size_fit: r.size_fit,
      projectId: projectByDomain.get(String(r.domain || "").toLowerCase().trim()) || "",
    }));

    return NextResponse.json({
      ok: true,
      results: mappedResults,
      summary: externalJson.summary || {
        companies: mappedResults.length,
        scored: mappedResults.length,
        passed: mappedResults.filter((m: any) => m.passed_threshold).length,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal Server Error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
