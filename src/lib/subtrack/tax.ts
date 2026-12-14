
export const STANDARD_DEDUCTION = 75000;
export const REBATE_LIMIT = 1200000;
export const PF_WAGE_CAP = 25000;

const SLABS: [number, number][] = [
  [400000, 0],
  [800000, 0.05],
  [1200000, 0.1],
  [1600000, 0.15],
  [2000000, 0.2],
  [2400000, 0.25],
  [Infinity, 0.3],
];

export type SlabPart = { from: number; to: number; rate: number; tax: number };

export function slabBreakdown(taxable: number): SlabPart[] {
  const parts: SlabPart[] = [];
  let prev = 0;
  for (const [upper, rate] of SLABS) {
    if (taxable <= prev) break;
    const to = Math.min(taxable, upper);
    parts.push({ from: prev, to, rate, tax: (to - prev) * rate });
    prev = upper;
  }
  return parts;
}

export type TaxResult = {
  taxable: number;
  parts: SlabPart[];
  baseTax: number;
  rebate: number;
  marginalRelief: number;
  surcharge: number;
  cess: number;
  total: number;
};

export function computeNewRegimeTax(taxable: number): TaxResult {
  const parts = slabBreakdown(taxable);
  const baseTax = parts.reduce((a, p) => a + p.tax, 0);

  let rebate = 0;
  let marginalRelief = 0;
  if (taxable <= REBATE_LIMIT) {
    rebate = baseTax;
  } else {
    const excess = taxable - REBATE_LIMIT;
    if (baseTax > excess) marginalRelief = baseTax - excess;
  }

  const afterRelief = Math.max(0, baseTax - rebate - marginalRelief);

  let surcharge = 0;
  if (taxable > 20000000) surcharge = afterRelief * 0.25;
  else if (taxable > 10000000) surcharge = afterRelief * 0.15;
  else if (taxable > 5000000) surcharge = afterRelief * 0.1;

  const cess = (afterRelief + surcharge) * 0.04;
  const total = afterRelief + surcharge + cess;

  return { taxable, parts, baseTax, rebate, marginalRelief, surcharge, cess, total };
}
