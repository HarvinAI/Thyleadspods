import { NextRequest } from "next/server";

type Handler = (req: NextRequest) => Promise<Response>;
export type Called = { ok: boolean; status: number; data: Record<string, unknown> };

async function read(res: Response): Promise<Called> {
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : { text: (await res.text().catch(() => "")).slice(0, 2000) };
  return { ok: res.ok, status: res.status, data };
}

export async function callGet(handler: Handler, origin: string, path: string, actor: string, params: Record<string, string | number | undefined> = {}): Promise<Called> {
  const url = new URL(`/dashboard${path}`, origin);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  url.searchParams.set("actor", actor);
  return read(await handler(new NextRequest(url, { headers: { "x-harvin-origin": "mcp" } })));
}

export async function callPost(handler: Handler, origin: string, path: string, actor: string, body: Record<string, unknown>): Promise<Called> {
  const url = new URL(`/dashboard${path}`, origin);
  return read(await handler(new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", "x-harvin-origin": "mcp" }, body: JSON.stringify({ ...body, actor }) })));
}

export async function callPatch(handler: (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => Promise<Response>, origin: string, path: string, id: string, actor: string, body: Record<string, unknown>): Promise<Called> {
  const url = new URL(`/dashboard${path}/${encodeURIComponent(id)}`, origin);
  return read(await handler(new NextRequest(url, { method: "PATCH", headers: { "content-type": "application/json", "x-harvin-origin": "mcp" }, body: JSON.stringify({ ...body, actor }) }), { params: Promise.resolve({ id }) }));
}
