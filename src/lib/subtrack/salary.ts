import { computeNewRegimeTax, STANDARD_DEDUCTION, PF_WAGE_CAP, type TaxResult } from "@/lib/subtrack/tax";

export const PF_STATUTORY_CAP = 15000;

export const PROF_TAX_MONTHLY = 200;
export const PROF_TAX_MIN_MONTHLY = 25000;
export const ESI_CTC_THRESHOLD = 21000;
export const CAT_A_THRESHOLD = 35000;

export type SalaryCategory = "A" | "B" | "C";

export const CATEGORY_RULES: Record<SalaryCategory, { basicPct: number; hraPct: number; label: string }> = {
  A: { basicPct: 60, hraPct: 40, label: "Salary > ₹35,000/mo · no ESI" },
  B: { basicPct: 75, hraPct: 20, label: "Salary ₹21,001–35,000/mo · no ESI" },
  C: { basicPct: 75, hraPct: 17.511, label: "Salary ≤ ₹21,000/mo · ESI applies" },
};

export function salaryCategory(monthlyCTC: number): SalaryCategory {
  if (monthlyCTC > CAT_A_THRESHOLD) return "A";
  if (monthlyCTC > ESI_CTC_THRESHOLD) return "B";
  return "C";
}

function pfContribution(category: SalaryCategory, basicM: number): number {
  if (category === "A") return 0.12 * PF_WAGE_CAP;
  return 0.12 * Math.min(basicM, PF_STATUTORY_CAP);
}

export type SalaryBreakdown = {
  monthlyCTC: number;
  annualCTC: number;
  category: SalaryCategory;
  basicPct: number;
  hraPct: number;
  basicM: number;
  hraM: number;
  pfM: number;
  esiM: number;
  otherM: number;
  annualGross: number;
  taxable: number;
  tax: TaxResult;
  employeePfAnnual: number;
  employeeEsiAnnual: number;
  profTax: number;
  netAnnual: number;
  netMonthly: number;
};

export function computeSalary(monthlyCTC: number): SalaryBreakdown {
  const annualCTC = monthlyCTC * 12;
  const category = salaryCategory(monthlyCTC);
  const { basicPct, hraPct } = CATEGORY_RULES[category];

  const basicM = monthlyCTC * (basicPct / 100);
  const hraM = basicM * (hraPct / 100);
  const pfM = pfContribution(category, basicM);
  const esiM = category === "C" ? (basicM + hraM) * 0.0325 : 0;
  const otherM = monthlyCTC - basicM - hraM - pfM - esiM;

  const annualGross = (basicM + hraM + otherM) * 12;
  const taxable = Math.max(0, annualGross - STANDARD_DEDUCTION);
  const tax = computeNewRegimeTax(taxable);
  const employeePfAnnual = pfM * 12;
  const employeeEsiAnnual = category === "C" ? annualGross * 0.0075 : 0;
  const profTax = annualGross / 12 >= PROF_TAX_MIN_MONTHLY ? PROF_TAX_MONTHLY * 12 : 0;
  const netAnnual = Math.max(0, annualGross - employeePfAnnual - employeeEsiAnnual - tax.total - profTax);
  const netMonthly = netAnnual / 12;

  return {
    monthlyCTC, annualCTC, category, basicPct, hraPct,
    basicM, hraM, pfM, esiM, otherM,
    annualGross, taxable, tax,
    employeePfAnnual, employeeEsiAnnual, profTax,
    netAnnual, netMonthly,
  };
}
