export type ProfileData = {
  email: string; name: string; avatarUrl: string; phone: string; phoneCountry: string; timezone: string; jobTitle: string;
  location: string; about: string; language: string; dateFormat: string; region: string; team: string;
  createdAt: string | null; lastLoginAt: string | null; hasPassword: boolean; google: boolean; microsoft: boolean;
};

export type CompanyData = {
  name: string; plan: string; seats: number; seatsUsed: number; aes: number; since: string | null;
  admin: { name: string; email: string } | null;
};

export type ProfileResponse = {
  profile: ProfileData;
  company: CompanyData;
  projects: Array<{ id: string; clientName: string }>;
  viaImpersonation: boolean;
};

export function niceDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }): string {
  const d = iso ? new Date(iso) : null;
  return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", opts) : "";
}

export async function squareDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.85);
}
