import { computeSalary } from "@/lib/subtrack/salary";

export const PF_WAGE_LIMIT = 25000;
export const PT_MONTHLY = 200;
export const PT_FROM_GROSS = 25000;
export const ESI_GROSS_LIMIT = 21000;

export type Components = { basic: number; da: number; hra: number; conveyance: number; special: number };
export const COMPONENT_KEYS: Array<keyof Components> = ["basic", "da", "hra", "conveyance", "special"];
export const COMPONENT_LABELS: Record<keyof Components, string> = { basic: "Basic", da: "DA", hra: "HRA", conveyance: "Conveyance", special: "Special allowance" };

export type Structure = {
  components: Components;
  gross: number;
  pfWage: number;
  employerPf: number;
  employeePf: number;
  employerEsi: number;
  employeeEsi: number;
  professionalTax: number;
  monthlyCTC: number;
  variableMonthly: number;
  netBeforeTds: number;
};

const r = (n: number | undefined) => Math.round(Number(n) || 0);

export function cleanComponents(c: Partial<Components> | null | undefined): Components {
  return { basic: r(c?.basic), da: r(c?.da), hra: r(c?.hra), conveyance: r(c?.conveyance), special: r(c?.special) };
}

export function structureOf(c: Partial<Components>, variableMonthly = 0): Structure {
  const components = cleanComponents(c);
  const gross = COMPONENT_KEYS.reduce((a, k) => a + components[k], 0);
  const pfWage = Math.min(components.basic + components.da, PF_WAGE_LIMIT);
  const employerPf = Math.round(pfWage * 0.12);
  const employeePf = employerPf;
  const esi = gross > 0 && gross <= ESI_GROSS_LIMIT;
  const employerEsi = esi ? Math.ceil(gross * 0.0325) : 0;
  const employeeEsi = esi ? Math.ceil(gross * 0.0075) : 0;
  const professionalTax = gross >= PT_FROM_GROSS ? PT_MONTHLY : 0;
  return {
    components, gross, pfWage, employerPf, employeePf, employerEsi, employeeEsi, professionalTax,
    monthlyCTC: gross + employerPf + employerEsi,
    variableMonthly: r(variableMonthly),
    netBeforeTds: gross - employeePf - employeeEsi - professionalTax,
  };
}

export function suggestSplit(monthlyCTC: number): Components {
  const b = computeSalary(monthlyCTC);
  const basic = Math.round(b.basicM);
  const hra = Math.round(b.hraM);
  const employerPf = Math.round(Math.min(basic, PF_WAGE_LIMIT) * 0.12);
  return { basic, da: 0, hra, conveyance: 0, special: Math.max(0, Math.round(monthlyCTC - basic - hra - employerPf)) };
}
