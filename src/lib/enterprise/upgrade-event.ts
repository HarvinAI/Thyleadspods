export const UPGRADE_EVENT = "harvin:upgrade";
export const UPGRADE_CODE = "upgrade_required";

export function requestUpgrade(message?: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: message || "" }));
}

export async function upgradeIfLocked(r: Response): Promise<boolean> {
  if (r.status !== 402) return false;
  const j = (await r.clone().json().catch(() => ({}))) as { code?: string; error?: string };
  if (j.code !== UPGRADE_CODE) return false;
  requestUpgrade(j.error);
  return true;
}
