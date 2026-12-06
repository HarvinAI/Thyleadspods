import { BASE_PATH } from "@/lib/base-path";

const KEY = "harvin_ext_connect";
const TTL = 30 * 60_000;

export function setPendingExtension(ext: string) {
  if (!/^[a-p]{32}$/.test(ext)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ext, at: Date.now() })); } catch {}
}

export function pendingExtension(): string {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as { ext?: string; at?: number } | null;
    if (v?.ext && /^[a-p]{32}$/.test(v.ext) && Date.now() - (v.at || 0) < TTL) return v.ext;
  } catch {}
  return "";
}

export function clearPendingExtension() {
  try { localStorage.removeItem(KEY); } catch {}
}

type Runtime = { sendMessage: (id: string, msg: unknown, cb: (res: unknown) => void) => void; lastError?: unknown };

export function deliverToExtension(ext: string, token: string, user: { email?: string; name?: string }): Promise<boolean> {
  const runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 4000);
    try {
      runtime.sendMessage(ext, { type: "harvin-connect", token, email: user.email || "", name: user.name || "", api: `${location.origin}${BASE_PATH}` }, (res) => {
        clearTimeout(timer);
        resolve(!runtime.lastError && !!(res as { ok?: boolean } | undefined)?.ok);
      });
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

export async function finishExtensionConnect(data: { extensionToken?: string; user?: { email?: string; name?: string } }): Promise<boolean> {
  const ext = pendingExtension();
  if (!ext || !data.extensionToken) return false;
  const ok = await deliverToExtension(ext, data.extensionToken, data.user || {});
  clearPendingExtension();
  location.replace(`${BASE_PATH}/extension/connect?${ok ? "done=1" : "failed=1"}`);
  return true;
}
