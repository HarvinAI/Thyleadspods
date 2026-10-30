import { NextResponse } from "next/server";
import { spendUpTo, walletOf } from "@/lib/enterprise/reveal";

export const EXPORT_ACCOUNT_CREDIT = 1;

export async function chargeAccountExport(companyId: string, accounts: number): Promise<NextResponse | null> {
  const need = Math.max(0, accounts) * EXPORT_ACCOUNT_CREDIT;
  if (need <= 0) return null;
  const { balance } = await walletOf(companyId);
  if (balance < need) {
    return NextResponse.json({ error: `Exporting ${accounts.toLocaleString()} account${accounts === 1 ? "" : "s"} needs ${need.toLocaleString()} credits. You have ${Math.floor(balance).toLocaleString()}.` }, { status: 402 });
  }
  const paid = await spendUpTo(companyId, need);
  if (paid < need) return NextResponse.json({ error: "Not enough credits to export these accounts." }, { status: 402 });
  return null;
}

export function leadExportable(l: { input?: Record<string, unknown>; enriched?: Record<string, unknown> }): boolean {
  const v = (k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
  return !!(v("email") || v("phone") || v("mobile_phone") || v("direct_phone"));
}
