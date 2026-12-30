import type { EnterpriseActor } from "@/lib/enterprise/enterprise";
import { walletOf } from "@/lib/enterprise/reveal";
import type { Called } from "@/lib/mcp/call";

export type Ctx = { me: EnterpriseActor; origin: string; site: string };
export type Out = { content: Array<{ type: "text"; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };
export type Row = Record<string, unknown>;

export const reply = (data: Row, summary?: string): Out => ({
  content: [{ type: "text", text: summary ? `${summary}\n\n${JSON.stringify(data, null, 2)}` : JSON.stringify(data, null, 2) }],
  structuredContent: data,
});
export const fail = (message: string): Out => ({ content: [{ type: "text", text: message }], isError: true });
export const failed = (r: Called, fallback: string): Out => fail(String(r.data.error || r.data.message || fallback));

export const str = (v: unknown) => String(v ?? "").trim();
export const cell = (f: unknown) => str((f as { value?: unknown } | undefined)?.value);
export const rowsOf = (v: unknown) => (Array.isArray(v) ? v : []) as Row[];
export const recOf = (v: unknown) => (v && typeof v === "object" ? v : {}) as Row;
export const fmt = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
export const companiesText = (n: number) => plural(n, "company", "companies");

export async function balanceOf(ctx: Ctx) {
  const w = await walletOf(ctx.me.companyId, ctx.me.email);
  return { balance: Math.floor(w.balance), freeReveals: w.freeReveals || 0 };
}

export async function needsConfirm(ctx: Ctx, credits: number, what: string, extra: Row = {}): Promise<Out> {
  const { balance, freeReveals } = await balanceOf(ctx);
  const cost = Math.round(credits * 1000) / 1000;
  return reply(
    { confirmation_required: true, estimated_credits: cost, balance, enough_credits: balance >= cost, free_reveals_left: freeReveals, ...extra },
    `${what} Estimated cost: up to ${cost.toLocaleString("en-US", { maximumFractionDigits: 3 })} credit${cost === 1 ? "" : "s"} (balance ${fmt(balance)}). Nothing has started yet. Show this to the user, and only if they agree, call this tool again with the same arguments and confirm: true.`,
  );
}
