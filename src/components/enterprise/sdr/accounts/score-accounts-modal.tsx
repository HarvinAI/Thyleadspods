"use client";

import { useState, useEffect } from "react";
import { Loader2, Download, Check, AlertCircle, ArrowLeft, Building2, ExternalLink, Lightbulb, Zap } from "lucide-react";
import { Modal, GhostBtn, PrimaryBtn, Field, inputCls } from "@/components/enterprise/sdr/accounts/ui";

export type CompanyInput = {
  company_name: string;
  domain: string;
  projectId?: string;
};

export type ScoredCompany = {
  company_name: string;
  domain: string;
  score: number | null;
  confidence?: string;
  passed_threshold?: boolean;
  reason?: string;
  projectId?: string;
};

interface ScoreAccountsModalProps {
  actor: string;
  companies: CompanyInput[];
  defaultCompanyName?: string;
  onClose: () => void;
  onComplete: (updatedCount: number) => void;
  onError: (msg: string) => void;
}

export default function ScoreAccountsModal({
  actor,
  companies,
  defaultCompanyName = "Harvin",
  onClose,
  onComplete,
  onError,
}: ScoreAccountsModalProps) {
  const [step, setStep] = useState<"form" | "scoring" | "preview" | "saving">("form");

  const [companyName, setCompanyName] = useState(defaultCompanyName);
  const [customerProfile, setCustomerProfile] = useState("");
  const [targetIndustry, setTargetIndustry] = useState("");
  const [minScore, setMinScore] = useState(60);
  const [enrich, setEnrich] = useState(false);

  const [jobId, setJobId] = useState("");
  const [progressMsg, setProgressMsg] = useState("Starting scoring…");
  const [results, setResults] = useState<ScoredCompany[]>([]);
  const [errorMsg, setErrorMsg] = useState("");

  async function handleStartScoring() {
    if (!customerProfile.trim()) {
      setErrorMsg("Describe your Target Profile to continue.");
      return;
    }
    if (companies.length === 0) {
      setErrorMsg("There are no accounts to score.");
      return;
    }

    setErrorMsg("");
    setStep("scoring");
    setProgressMsg("Sending accounts for scoring…");

    try {
      const res = await fetch("/api/sdr/accounts/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          actor,
          company_name: companyName.trim() || defaultCompanyName,
          customer_profile: customerProfile.trim(),
          target_industry: targetIndustry.trim() || undefined,
          min_score: Number(minScore) || 60,
          enrich,
          companies: companies.map((c) => ({
            company_name: c.company_name || c.domain,
            domain: c.domain,
            projectId: c.projectId,
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Couldn't start scoring. Try again.");
      }

      if (data.results && Array.isArray(data.results)) {
        setResults(data.results);
        setStep("preview");
        return;
      }

      if (data.job_id) {
        setJobId(data.job_id);
        setProgressMsg(data.progress_message || "Scoring in progress…");
      } else {
        throw new Error("Scoring returned an unexpected response. Try again.");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Couldn't start scoring. Try again.";
      setErrorMsg(msg);
      setStep("form");
      onError(msg);
    }
  }

  useEffect(() => {
    if (!jobId || step !== "scoring") return;

    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/sdr/accounts/score?jobId=${encodeURIComponent(jobId)}&actor=${encodeURIComponent(actor)}`);
        if (cancelled) return;
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          clearInterval(interval);
          throw new Error(data.error || "Couldn't check scoring progress.");
        }

        if (data.status === "processing") {
          if (data.progress_message) setProgressMsg(data.progress_message);
        } else if (data.status === "success" || data.status === "completed") {
          clearInterval(interval);
          const scoredList: ScoredCompany[] = (data.results || []).map((r: any) => ({
            company_name: r.company_name || "",
            domain: r.domain || "",
            score: typeof r.score === "number" ? r.score : null,
            confidence: r.confidence || "",
            passed_threshold: !!r.passed_threshold,
            reason: r.reason || "",
            projectId: companies.find((c) => c.domain.toLowerCase() === (r.domain || "").toLowerCase())?.projectId,
          }));
          setResults(scoredList);
          setStep("preview");
        } else if (data.status === "failed") {
          clearInterval(interval);
          throw new Error(data.error?.message || data.error || "Scoring failed. Try again.");
        }
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : "Scoring failed. Try again.";
          setErrorMsg(msg);
          setStep("form");
          onError(msg);
        }
      }
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [jobId, step, actor, companies, onError]);

  function handleDownloadCsv() {
    if (results.length === 0) return;
    const headers = ["Company Name", "Domain", "Score", "Confidence", "Passed Threshold", "Reason"];
    const escape = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = results.map((r) => [
      escape(r.company_name),
      escape(r.domain),
      escape(r.score ?? ""),
      escape(r.confidence ?? ""),
      escape(r.passed_threshold ? "yes" : "no"),
      escape(r.reason ?? ""),
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `scored_accounts_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleConfirmSubmit() {
    setStep("saving");
    setErrorMsg("");
    try {
      const res = await fetch("/api/sdr/accounts/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm",
          actor,
          results,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Couldn't save the scores. Try again.");
      }

      onComplete(data.updatedCount || results.length);
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Couldn't save the scores. Try again.";
      setErrorMsg(msg);
      setStep("preview");
      onError(msg);
    }
  }

  return (
    <Modal
      title={step === "preview" ? "Review scores" : "Score accounts with AI"}
      subtitle={
        step === "form"
          ? `Evaluating ${companies.length} account${companies.length === 1 ? "" : "s"} against your Ideal Customer Profile.`
          : step === "scoring"
          ? "Scoring your accounts…"
          : `Review the scores before you apply them to your accounts.`
      }
      onClose={onClose}
      width={step === "preview" ? 780 : 560}
      footer={
        step === "form" ? (
          <>
            <GhostBtn onClick={onClose}>Cancel</GhostBtn>
            <PrimaryBtn onClick={handleStartScoring} busy={false}>
              <Zap size={16} /> Start scoring
            </PrimaryBtn>
          </>
        ) : step === "preview" ? (
          <>
            <GhostBtn onClick={handleDownloadCsv}>
              <Download size={15} /> Download CSV
            </GhostBtn>
            <PrimaryBtn onClick={handleConfirmSubmit} busy={false}>
              <Check size={16} /> Apply scores
            </PrimaryBtn>
          </>
        ) : null
      }
    >
      {step === "form" && (
        <div className="space-y-4">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-[13px] text-slate-700">
            <span className="font-medium flex items-center gap-2">
              <Building2 size={16} className="text-[#8B2E3A]" /> Accounts to score
            </span>
            <span className="font-semibold text-slate-900 bg-white px-2.5 py-0.5 rounded-md border border-slate-200">
              {companies.length} account{companies.length === 1 ? "" : "s"} selected
            </span>
          </div>

          <Field
            label="Target Profile description *"
            hint="Describe who you sell to, the problems you solve, the company sizes you target and what a high-intent buyer looks like."
          >
            <textarea
              className="w-full h-24 px-3 py-2 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10 resize-none"
              placeholder="e.g. D2C and omnichannel skincare and cosmetics brands with strong online presence looking to improve conversion and skin diagnostic experiences."
              value={customerProfile}
              onChange={(e) => setCustomerProfile(e.target.value)}
            />
          </Field>

          <div className="grid grid-cols-1 @min-[400px]:grid-cols-2 gap-3.5">
            <Field label="Your company name" hint="Used to represent your brand">
              <input
                className={inputCls}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Harvin"
              />
            </Field>

            <Field label="Target industries" hint="Separate with commas">
              <input
                className={inputCls}
                value={targetIndustry}
                onChange={(e) => setTargetIndustry(e.target.value)}
                placeholder="e.g. Beauty, Personal Care, Retail"
              />
            </Field>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2.5 cursor-pointer text-[13px] text-slate-700">
              <input
                type="checkbox"
                checked={enrich}
                onChange={(e) => setEnrich(e.target.checked)}
                className="w-4 h-4 rounded text-[#8B2E3A] focus:ring-[#8B2E3A]"
              />
              <span>Enrich from each company website before scoring</span>
            </label>

            <div className="flex items-center gap-2 text-[13px] text-slate-600">
              <span>Fit threshold</span>
              <span className="font-semibold text-slate-900">{minScore}/100</span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[12.5px] text-rose-700 flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}

      {step === "scoring" && (
        <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
          <div className="relative">
            <div className="w-16 h-16 rounded-full border-4 border-[#8B2E3A]/20 border-t-[#8B2E3A] animate-spin" />
            <Lightbulb size={20} className="absolute inset-0 m-auto text-[#8B2E3A]" />
          </div>
          <div className="space-y-1">
            <h4 className="text-[16px] font-bold text-slate-900">Scoring in progress</h4>
            <p className="text-[13.5px] text-slate-500 max-w-sm">{progressMsg}</p>
          </div>
          <span className="text-[11.5px] text-slate-400">Matching each account against live company signals…</span>
        </div>
      )}

      {(step === "preview" || step === "saving") && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 text-[12.5px]">
            <span className="px-3 py-1 bg-slate-100 text-slate-700 rounded-lg font-medium">
              Scored: <b>{results.length}</b>
            </span>
            <span className="px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg font-medium">
              Above threshold: <b>{results.filter((r) => r.passed_threshold || (r.score && r.score >= minScore)).length}</b>
            </span>
            <span className="px-3 py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg font-medium">
              Average score:{" "}
              <b>
                {Math.round(
                  results.reduce((acc, curr) => acc + (curr.score || 0), 0) / (results.length || 1)
                )}
                /100
              </b>
            </span>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[360px] overflow-y-auto">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-3">Company</th>
                  <th className="py-2.5 px-3">Domain</th>
                  <th className="py-2.5 px-3">Fit score</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((r, idx) => {
                  const score = r.score ?? 0;
                  const scorePillTone =
                    score >= 70
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : score >= 40
                      ? "bg-amber-50 text-amber-700 border-amber-200"
                      : "bg-rose-50 text-rose-700 border-rose-200";

                  return (
                    <tr key={`${r.domain}-${idx}`} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 truncate max-w-[140px]">
                        {r.company_name || r.domain}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 font-mono text-[12px]">
                        {r.domain}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md font-bold text-[12px] border ${scorePillTone}`}>
                          {r.score !== null ? `${r.score}%` : "—"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {r.passed_threshold ? (
                          <span className="text-emerald-600 font-semibold text-[11.5px] inline-flex items-center gap-1">
                            <Check size={13} /> Fit
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11.5px]">Low fit</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 text-[12px] max-w-[220px]">
                        <span className="line-clamp-2" title={r.reason}>
                          {r.reason || "—"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {step === "saving" && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-[13px] text-blue-700 flex items-center gap-2">
              <Loader2 size={16} className="animate-spin text-blue-600" />
              <span>Saving account scores…</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[12.5px] text-rose-700 flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
