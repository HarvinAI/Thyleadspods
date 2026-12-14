"use client";

import { useEffect, useState } from "react";
import { STANDARD_DEDUCTION } from "@/lib/subtrack/tax";
import { computeSalary, CATEGORY_RULES } from "@/lib/subtrack/salary";
import { Card, CardHeader, Page, PageHeader, Segmented, cx, inr } from "@/components/subtrack/ui";

const STORE_KEY = "subtrack-salary-v3";

export default function Salary() {
  const [amount, setAmount] = useState("");
  const [period, setPeriod] = useState<"annual" | "monthly">("annual");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      if (s.amount !== undefined) setAmount(String(s.amount));
      if (s.period === "annual" || s.period === "monthly") setPeriod(s.period);
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(STORE_KEY, JSON.stringify({ amount, period })); }, [amount, period, loaded]);

  const total = Number(amount) || 0;
  const monthlyCTC = period === "annual" ? total / 12 : total;
  const annualCTC = period === "annual" ? total : total * 12;
  const r = computeSalary(monthlyCTC);
  const pfNote = r.category === "A" ? "12% of ₹25,000" : r.category === "B" ? "12% of ₹15,000" : "12% of Basic, up to ₹15,000";
  const comps = [
    { key: "basic", label: "Basic", m: r.basicM, color: "#8B2E3A", note: `${r.basicPct}% of CTC` },
    { key: "hra", label: "HRA", m: r.hraM, color: "#C9828C", note: `${r.hraPct}% of Basic` },
    ...(Math.abs(r.otherM) >= 1 ? [{ key: "other", label: "Fixed allowance", m: r.otherM, color: "#94A3B8", note: "Balance of CTC" }] : []),
    { key: "pf", label: "PF (employer)", m: r.pfM, color: "#2F7D6B", note: pfNote },
    ...(r.esiM > 0 ? [{ key: "esi", label: "ESI (employer)", m: r.esiM, color: "#2B7BB9", note: "3.25% of Basic + HRA" }] : []),
  ];
  const pctOf = (m: number) => (monthlyCTC ? Math.round((m / monthlyCTC) * 100) : 0);

  return (
    <Page>
      <PageHeader title="Salary breakdown" subtitle="Enter a CTC to see the salary structure, income tax and take-home pay." />

      <Card className="p-5 mb-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block flex-1 min-w-[240px]">
            <span className="block text-[12px] font-medium text-slate-600 mb-1.5">Total CTC</span>
            <div className="flex items-center rounded-lg border border-slate-200 focus-within:border-[#8B2E3A] focus-within:ring-2 focus-within:ring-[#8B2E3A]/20">
              <span className="pl-3 text-lg font-semibold text-slate-400">₹</span>
              <input type="number" inputMode="numeric" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus placeholder="0" className="h-11 w-full bg-transparent px-2 text-lg font-semibold text-slate-900 focus:outline-none" />
            </div>
          </label>
          <Segmented value={period} onChange={setPeriod} options={[{ value: "annual", label: "Per year" }, { value: "monthly", label: "Per month" }]} />
        </div>
        {total > 0 && <p className="mt-2 text-sm text-slate-500">{inr(monthlyCTC)} per month · {inr(annualCTC)} per year</p>}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-3">
          <div className="rounded-lg bg-slate-50 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500">Salary category</div>
            <div className="mt-1 text-lg font-bold text-slate-900">Category {r.category}</div>
            <div className="text-xs text-slate-500">{CATEGORY_RULES[r.category].label}</div>
          </div>
          <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600 space-y-1">
            <div className="text-[11px] font-medium text-slate-500">Structure</div>
            <p>Basic is <b className="text-slate-900">{r.basicPct}%</b> of CTC and HRA is <b className="text-slate-900">{r.hraPct}%</b> of Basic.</p>
            {r.category === "A" && <p>Employer PF is <b className="text-slate-900">₹3,000 a month</b> (12% of ₹25,000).</p>}
            {r.category === "B" && <p>Employer PF is <b className="text-slate-900">₹1,800 a month</b> (12% of ₹15,000).</p>}
            {r.category === "C" ? <p>Employer PF is <b className="text-slate-900">12%</b> of Basic up to ₹15,000, and employer ESI is <b className="text-slate-900">3.25%</b> of Basic + HRA. The parts add up to the CTC with no fixed allowance.</p>
              : <p>The fixed allowance is whatever is left of the CTC after Basic, HRA and PF.</p>}
          </div>
        </div>
      </Card>

      <div className={cx("grid grid-cols-2 gap-3 mb-4", comps.length >= 5 ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
        {comps.map((c) => (
          <div key={c.key} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500"><span className="h-2 w-2 rounded-full" style={{ background: c.color }} />{c.label}</div>
            <div className={cx("mt-2 text-xl font-bold tabular-nums", c.m < 0 ? "text-red-600" : "text-slate-900")}>{inr(c.m)}<span className="text-xs font-normal text-slate-400">/mo</span></div>
            <div className="text-xs text-slate-500">{inr(c.m * 12)}/yr · {pctOf(c.m)}% of CTC</div>
          </div>
        ))}
      </div>
      {r.otherM < -1 && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">At this CTC the components add up to more than the CTC. Check the amount.</div>}

      <Card className="mb-4">
        <CardHeader title="Component split" subtitle={`Category ${r.category} · ${period === "annual" ? "annual" : "monthly"} CTC ${inr(total)}`} />
        <div className="px-5 pt-4"><div className="flex h-3 overflow-hidden rounded-full bg-slate-100">{monthlyCTC > 0 && comps.filter((c) => c.m > 0).map((c) => <div key={c.key} style={{ flexGrow: c.m, background: c.color }} title={`${c.label}: ${inr(c.m)}/mo`} />)}</div></div>
        <table className="w-full text-sm mt-2">
          <thead><tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100"><th className="px-5 py-2.5">Component</th><th className="px-3 py-2.5 text-right">Monthly</th><th className="px-3 py-2.5 text-right">Annual</th><th className="px-5 py-2.5 text-right">Share of CTC</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {comps.map((c) => (
              <tr key={c.key}><td className="px-5 py-2.5"><div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: c.color }} /><span className="font-medium text-slate-900">{c.label}</span><span className="text-xs text-slate-400">{c.note}</span></div></td>
                <td className={cx("px-3 py-2.5 text-right tabular-nums", c.m < 0 ? "text-red-600" : "text-slate-900")}>{inr(c.m)}</td><td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{inr(c.m * 12)}</td><td className="px-5 py-2.5 text-right tabular-nums text-slate-500">{pctOf(c.m)}%</td></tr>
            ))}
            <tr className="bg-slate-50 font-semibold"><td className="px-5 py-2.5 text-slate-900">Total CTC</td><td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{inr(monthlyCTC)}</td><td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{inr(annualCTC)}</td><td className="px-5 py-2.5 text-right text-slate-500">100%</td></tr>
          </tbody>
        </table>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Card>
          <CardHeader title="Income tax · new regime" subtitle="FY 2025-26 slabs" />
          <dl className="px-5 py-3 text-sm">
            <Row k="Gross salary (Basic + HRA + fixed)" v={inr(r.annualGross)} />
            <Row k="Standard deduction" v={`−${inr(STANDARD_DEDUCTION)}`} />
            <Row k="Taxable income" v={inr(r.taxable)} strong />
            {r.tax.parts.filter((p) => p.rate > 0).map((p, i) => <Row key={i} sub k={`${inr(p.from)} – ${p.to === Infinity ? "above" : inr(p.to)} at ${Math.round(p.rate * 100)}%`} v={inr(p.tax)} />)}
            <Row k="Tax on slabs" v={inr(r.tax.baseTax)} />
            {r.tax.rebate > 0 && <Row k="87A rebate (income up to ₹12 lakh)" v={`−${inr(r.tax.rebate)}`} />}
            {r.tax.marginalRelief > 0 && <Row k="Marginal relief" v={`−${inr(r.tax.marginalRelief)}`} />}
            {r.tax.surcharge > 0 && <Row k="Surcharge" v={inr(r.tax.surcharge)} />}
            {r.tax.total > 0 && <Row k="Health and education cess (4%)" v={inr(r.tax.cess)} />}
            <Row k="Income tax per year" v={inr(r.tax.total)} strong />
            <Row k="About per month (TDS)" v={inr(r.tax.total / 12)} sub />
          </dl>
        </Card>
        <Card>
          <div className="px-5 pt-5">
            <div className="text-[12px] font-medium text-slate-500">Take-home pay</div>
            <div className="mt-1 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">{inr(r.netMonthly)}<span className="text-base font-normal text-slate-400"> /month</span></div>
            <div className="text-sm text-slate-500">{inr(r.netAnnual)} per year</div>
          </div>
          <dl className="px-5 py-3 text-sm">
            <Row k="Gross salary" v={inr(r.annualGross)} />
            <Row k={`Employee PF (${inr(r.employeePfAnnual / 12)}/mo)`} v={`−${inr(r.employeePfAnnual)}`} />
            {r.employeeEsiAnnual > 0 && <Row k="Employee ESI (0.75%)" v={`−${inr(r.employeeEsiAnnual)}`} />}
            <Row k="Income tax" v={`−${inr(r.tax.total)}`} />
            <Row k="Professional tax" v={`−${inr(r.profTax)}`} />
            <Row k="Take-home per year" v={inr(r.netAnnual)} strong />
            <Row k={`Employer PF (${pfNote}), part of CTC`} v={inr(r.pfM * 12)} sub />
          </dl>
          <p className="px-5 pb-5 text-xs text-slate-500">Employer PF ({inr(r.pfM)}/mo) is part of the CTC and goes into the employee&apos;s EPF; it is not deducted from take-home. The new regime has no HRA or 80C exemptions and a ₹75,000 standard deduction.</p>
        </Card>
      </div>
    </Page>
  );
}

function Row({ k, v, strong, sub }: { k: string; v: string; strong?: boolean; sub?: boolean }) {
  return (
    <div className={cx("flex items-center justify-between gap-3 py-1.5", strong && "border-t border-slate-100 mt-1 pt-2.5 font-semibold text-slate-900", sub && "pl-3 text-xs text-slate-500")}>
      <dt className={cx(!strong && !sub && "text-slate-600")}>{k}</dt><dd className="tabular-nums">{v}</dd>
    </div>
  );
}
