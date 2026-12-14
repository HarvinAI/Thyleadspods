import { todayIso } from "@/lib/hr-letters/format";

export type DocKind = "offer" | "email" | "promotion" | "revision" | "relieving" | "experience" | "internship";

export const DOC_KINDS: Array<{ key: DocKind; label: string; file: string }> = [
  { key: "offer", label: "Offer letter", file: "Offer Letter" },
  { key: "email", label: "Onboarding email", file: "Onboarding Email" },
  { key: "promotion", label: "Promotion letter", file: "Promotion Letter" },
  { key: "revision", label: "Salary revision", file: "Salary Revision" },
  { key: "relieving", label: "Relieving letter", file: "Relieving Letter" },
  { key: "experience", label: "Experience certificate", file: "Experience Certificate" },
  { key: "internship", label: "Internship certificate", file: "Internship Certificate" },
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

export function splitCtc(annual: number): PayRow[] {
  const basic = Math.round((annual * 0.6) / 12) * 12;
  const hra = Math.round((basic * 0.4) / 12) * 12;
  const pf = Math.round((annual * 0.08) / 12) * 12;
  return [
    { label: "Basic", annual: basic },
    { label: "HRA", annual: hra },
    { label: "Other Fixed Allowance", annual: Math.max(0, annual - basic - hra - pf) },
    { label: "PF (Employer Cont.)", annual: pf },
  ];
}

export const PRONOUNS: Record<Pronoun, { subj: string; obj: string; poss: string }> = {
  she: { subj: "She", obj: "her", poss: "her" },
  he: { subj: "He", obj: "him", poss: "his" },
  they: { subj: "They", obj: "them", poss: "their" },
};
