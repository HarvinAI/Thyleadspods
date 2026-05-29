export function isMeaningfulValue(s: string | undefined): boolean {
  const t = (s || "").trim().toLowerCase();
  return !!t && t !== "unknown" && t !== "general" && t !== "n/a" && t !== "-";
}

export function accountDemoScore(args: {
  mau: string | number | undefined;
  category: string | undefined;
  subCategory: string | undefined;
  leadCount: number;
}): number {
  const mau = Number(String(args.mau ?? "").replace(/[^0-9.]/g, ""));
  let mauScore = 0;
  if (Number.isFinite(mau) && mau > 0) mauScore = Math.max(0, Math.min(40, ((Math.log10(mau) - 2) / 6) * 40));
  const leadScore = Math.min(30, Math.max(0, args.leadCount) * 3);
  const catScore = isMeaningfulValue(args.category) ? 15 : 0;
  const subScore = isMeaningfulValue(args.subCategory) ? 15 : 0;
  return Math.round(Math.max(0, Math.min(100, mauScore + leadScore + catScore + subScore)));
}
