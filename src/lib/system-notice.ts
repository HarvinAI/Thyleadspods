export const NOTICE_REASONS = {
  update: { label: "Product update", text: "We're updating Harvin with new improvements, so pages may load slowly for a while." },
  maintenance: { label: "Server maintenance", text: "We're doing maintenance on our servers, so pages may load slowly for a while." },
  fix: { label: "Fixing a problem", text: "We're fixing a problem on our side, so pages may load slowly for a while." },
} as const;

export type NoticeReason = keyof typeof NOTICE_REASONS;
export type SystemNotice = { id: string; reason: NoticeReason; until: string };

export const NOTICE_MINUTES = [10, 20, 30, 60, 120];
export const DEFAULT_NOTICE_MINUTES = 30;
export const isNoticeReason = (v: unknown): v is NoticeReason => typeof v === "string" && Object.hasOwn(NOTICE_REASONS, v);

const IST_OFFSET = 330;
const NIGHT_OFF = 23 * 60;
const NIGHT_ON = 6 * 60 + 30;
const NIGHT_WARNING = 15;

export function nightShutdown(now: Date): { off: Date; on: Date } | null {
  const minute = Math.floor(now.getTime() / 60_000);
  const ist = (minute + IST_OFFSET) % 1440;
  if (ist < NIGHT_OFF - NIGHT_WARNING || ist >= NIGHT_OFF) return null;
  const off = minute + NIGHT_OFF - ist;
  return { off: new Date(off * 60_000), on: new Date((off + 1440 - NIGHT_OFF + NIGHT_ON) * 60_000) };
}
