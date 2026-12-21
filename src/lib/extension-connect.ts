import { BASE_PATH } from "@/lib/base-path";

const KEY = "harvin_ext_connect";
const OAUTH_KEY = "harvin_oauth_connect";

export function setPendingOAuth(id: string) {
  if (!/^oar_[A-Za-z0-9_-]{10,40}$/.test(id)) return;
  try { localStorage.setItem(OAUTH_KEY, JSON.stringify({ id, at: Date.now() })); } catch {}
}

function pendingOAuth(): string {
  try {
    const v = JSON.parse(localStorage.getItem(OAUTH_KEY) || "null") as { id?: string; at?: number } | null;
    if (v?.id && Date.now() - (v.at || 0) < TTL) return v.id;
  } catch {}
  return "";
}
const TTL = 30 * 60_000;

export function setPendingExtension(ext: string) {
  if (!/^[a-p]{32}$/.test(ext)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ext, at: Date.now() })); } catch {}
}

export function pendingExtension(): string {
  const oauth = pendingOAuth();
  if (oauth) return `oauth:${oauth}`;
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

export async function finishExtensionConnect(data: { extensionToken?: string; oauthRedirect?: string; oauthError?: string; user?: { email?: string; name?: string } }): Promise<boolean> {
  if (pendingOAuth() && (data.oauthRedirect || data.oauthError)) {
    try { localStorage.removeItem(OAUTH_KEY); } catch {}
    if (data.oauthRedirect) { location.replace(data.oauthRedirect); return true; }
    if (location.pathname.includes("/oauth/connect")) { location.replace(`${BASE_PATH}/oauth/connect?error=${encodeURIComponent(data.oauthError || "")}`); return true; }
    return false;
  }
  const ext = pendingExtension();
  if (!ext || !data.extensionToken) return false;
  const ok = await deliverToExtension(ext, data.extensionToken, data.user || {});
  clearPendingExtension();
  location.replace(`${BASE_PATH}/extension/connect?${ok ? "done=1" : "failed=1"}`);
  return true;
}
