import { todayIso } from "@/lib/hr-letters/format";

export type DocKind = "offer" | "email" | "promotion" | "revision" | "relieving" | "experience" | "internship" | "contract";

export const DOC_KINDS: Array<{ key: DocKind; label: string; file: string }> = [
  { key: "offer", label: "Offer letter", file: "Offer Letter" },
  { key: "email", label: "Onboarding email", file: "Onboarding Email" },
  { key: "promotion", label: "Promotion letter", file: "Promotion Letter" },
  { key: "revision", label: "Salary revision", file: "Salary Revision" },
  { key: "relieving", label: "Relieving letter", file: "Relieving Letter" },
  { key: "experience", label: "Experience certificate", file: "Experience Certificate" },
  { key: "internship", label: "Internship certificate", file: "Internship Certificate" },
  { key: "contract", label: "Client contract", file: "Service Agreement" },
];

export type PayRow = { label: string; annual: number };
export type Pronoun = "she" | "he" | "they";

export type Fields = {
  date: string;
  name: string;
  salutation: string;
  empId: string;
  designation: string;
  newDesignation: string;
  address: string;
  workLocation: string;
  joinBy: string;
  effectiveDate: string;
  confirm: boolean;
  revisionTerms: string;
  incentiveNote: string;
  joinedOn: string;
  lastDay: string;
  remark: string;
  expRemark: string;
  duties: string;
  honorific: string;
  pronoun: Pronoun;
  program: string;
  fromDate: string;
  toDate: string;
  qualities: string;
  certNo: string;
  workMode: string;
  joiningDate: string;
  signBy: string;
  sender: string;
  signer: string;
  signerTitle: string;
  pay: PayRow[];
  variableAnnual: number;
};

export const DEFAULT_PAY: PayRow[] = [
  { label: "Basic", annual: 0 },
  { label: "HRA", annual: 0 },
  { label: "Other Fixed Allowance", annual: 0 },
  { label: "PF (Employer Cont.)", annual: 0 },
];

export function blankFields(): Fields {
  return {
    date: todayIso(),
    name: "",
    salutation: "",
    empId: "",
    designation: "",
    newDesignation: "",
    address: "Bengaluru, KA, IN",
    workLocation: "Bangalore, India",
    joinBy: "",
    effectiveDate: "",
    confirm: true,
    revisionTerms: "",
    incentiveNote: "",
    joinedOn: "",
    lastDay: "",
    remark: "sincere and hardworking",
    expRemark: "sincere, hardworking and dependable",
    duties: "",
    honorific: "Ms.",
    pronoun: "she",
    program: "",
    fromDate: "",
    toDate: "",
    qualities: "punctual, hardworking and inquisitive",
    certNo: "",
    workMode: "Remote",
    joiningDate: "",
    signBy: "",
    sender: "Kunal Singh",
    signer: "Rahul Dev",
    signerTitle: "Co-Founder",
    pay: DEFAULT_PAY.map((r) => ({ ...r })),
    variableAnnual: 0,
  };
}

export type SalaryCategory = "A" | "B" | "C";

export function salaryCategory(monthlyCtc: number): SalaryCategory {
  if (monthlyCtc > 35000) return "A";
  if (monthlyCtc > 21000) return "B";
  return "C";
}

export const CATEGORY_NOTE: Record<SalaryCategory, string> = {
  A: "Category A (over ₹35,000/mo): Basic 60% of CTC, HRA 40% of Basic, PF ₹3,000/mo, rest Fixed Allowance",
  B: "Category B (₹21,001–35,000/mo): Basic 75% of CTC, HRA 20% of Basic, PF ₹1,800/mo, rest Fixed Allowance",
  C: "Category C (₹21,000/mo or less): Basic 75% of CTC, HRA 17.511% of Basic, PF 12% of Basic up to ₹15,000, ESI 3.25% of Basic + HRA",
};

export function splitCtc(annual: number): PayRow[] {
  const ctcM = Math.round(annual / 12);
  const cat = salaryCategory(ctcM);
  const basicPct = cat === "A" ? 0.6 : 0.75;
  const hraPct = cat === "A" ? 0.4 : cat === "B" ? 0.2 : 0.17511;
  const basic = Math.round(ctcM * basicPct);
  let hra = Math.round(basic * hraPct);
  const pf = cat === "A" ? 3000 : Math.round(0.12 * Math.min(basic, 15000));
  const esi = cat === "C" ? Math.round((basic + hra) * 0.0325) : 0;
  let other = ctcM - basic - hra - pf - esi;
  if (cat === "C" && Math.abs(other) <= 5) {
    hra += other;
    other = 0;
  }
  const rows: PayRow[] = [
    { label: "Basic", annual: basic * 12 },
    { label: "HRA", annual: hra * 12 },
  ];
  if (other !== 0) rows.push({ label: "Other Fixed Allowance", annual: other * 12 });
  rows.push({ label: "PF (Employer Cont.)", annual: pf * 12 });
  if (esi) rows.push({ label: "ESI (Employer Cont.)", annual: esi * 12 });
  const drift = Math.round(annual) - rows.reduce((t, r) => t + r.annual, 0);
  if (drift) {
    const fix = rows.find((r) => r.label === "Other Fixed Allowance") || rows[1];
    fix.annual += drift;
  }
  return rows;
}

export const PRONOUNS: Record<Pronoun, { subj: string; obj: string; poss: string }> = {
  she: { subj: "She", obj: "her", poss: "her" },
  he: { subj: "He", obj: "him", poss: "his" },
  they: { subj: "They", obj: "them", poss: "their" },
};
