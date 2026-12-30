"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Loader2, Plug, Trash2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { BASE_PATH } from "@/lib/base-path";

type KeyRow = { id: string; name: string; prefix: string; kind: "key" | "oauth"; createdAt: string; lastUsedAt: string | null };
type Step = "idle" | "name" | "code" | "shown";

const primary = "inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#7A2833] disabled:opacity-60";
const secondary = "inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[13px] font-medium hover:bg-slate-50 disabled:opacity-60";
const input = "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-900 outline-none focus:border-[var(--focus)]";
const when = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Never");

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={label} title={label} onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }); }}
      className="grid place-items-center w-8 h-8 shrink-0 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100">
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

function CodeBlock({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <p className="text-[13px] font-medium text-slate-900 mb-1.5">{title}</p>
      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <pre className="flex-1 min-w-0 overflow-x-auto text-[12px] leading-5 text-slate-800 whitespace-pre">{text}</pre>
        <CopyButton text={text} label={`Copy ${title}`} />
      </div>
    </div>
  );
}

export default function ApiAccess({ actor }: { actor: string }) {
  const [keys, setKeys] = useState<KeyRow[] | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fresh, setFresh] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => { setOrigin(window.location.origin); }, []);
  const url = `${origin}${BASE_PATH}/api/mcp`;

  const load = useCallback(async () => {
    const r = await fetch(`/api/enterprise/api-keys?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as { keys?: KeyRow[]; error?: string };
    if (!r.ok) { setError(j.error || "Couldn't load your keys."); setKeys([]); return; }
    setKeys(j.keys || []);
  }, [actor]);
  useEffect(() => { void load(); }, [load]);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/enterprise/api-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      if (!r.ok) { setError(String(j.error || "Something went wrong. Try again.")); return null; }
      return j;
    } finally { setBusy(false); }
  };

  const askCode = async () => { if (await send({ action: "sendCode" })) setStep("code"); };
  const create = async () => {
    const j = await send({ action: "create", name, code });
    if (!j) return;
    setFresh(String(j.key || "")); setStep("shown"); setCode(""); setName("");
    void load();
  };
  const revoke = async (k: KeyRow) => {
    if (!window.confirm(k.kind === "oauth" ? `Disconnect ${k.name}? It loses access to Harvin at once.` : `Revoke “${k.name}”? Any AI tool using it stops working at once.`)) return;
    if (await send({ action: "revoke", id: k.id })) void load();
  };

  const keyText = fresh || "hvn_your_key";
  return (
    <div className="px-8 pt-6 pb-10 max-w-[1100px] space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">API & MCP</h1>
        <HeadCorner />
      </div>
      <p className="text-[14px] text-slate-600 max-w-[760px]">Connect Harvin to an AI assistant such as Claude, ChatGPT or Cursor. Ask for the leads you want and it goes through the same choices as the website: industry, size, location, job titles and more. It can then save lists, find people, reveal contacts and export them, using your Harvin credits. Anything that spends credits shows the cost first and waits for your OK.</p>

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><Plug size={16} />MCP server address</div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 h-10">
          <code className="flex-1 min-w-0 truncate text-[13px] text-slate-800">{url}</code>
          <CopyButton text={url} label="Copy server address" />
        </div>
        <p className="text-[13px] text-slate-500"><span className="text-slate-700 font-medium">ChatGPT and Claude.ai:</span> add a custom connector, paste this address and sign in with Harvin when asked. No key needed.</p>
        <p className="text-[13px] text-slate-500"><span className="text-slate-700 font-medium">Claude Code, Cursor and other tools:</span> create a key below and send it as the header <code className="text-slate-700">Authorization: Bearer hvn_…</code>.</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><KeyRound size={16} />Your keys and connected apps</div>
          {step === "idle" && <button type="button" className={primary} onClick={() => { setStep("name"); setError(""); setFresh(""); }}>Create key</button>}
        </div>

        {step === "name" && (
          <div className="px-5 py-4 border-b border-slate-100 space-y-3">
            <label className="block text-[13px] font-medium text-slate-900" htmlFor="key-name">Key name</label>
            <input id="key-name" className={cx(input, "max-w-[360px]")} placeholder="e.g. Claude on my laptop" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus />
            <p className="text-[13px] text-slate-500">To keep your credits safe, we email a 6-digit code to {actor} before creating the key.</p>
            <div className="flex gap-2">
              <button type="button" className={primary} disabled={busy || !name.trim()} onClick={askCode}>{busy && <Loader2 size={14} className="animate-spin" />}Email me a code</button>
              <button type="button" className={secondary} onClick={() => setStep("idle")}>Cancel</button>
            </div>
          </div>
        )}

        {step === "code" && (
          <div className="px-5 py-4 border-b border-slate-100 space-y-3">
            <label className="block text-[13px] font-medium text-slate-900" htmlFor="key-code">Code from the email sent to {actor}</label>
            <input id="key-code" className={cx(input, "max-w-[200px] tracking-[0.3em]")} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
            <div className="flex gap-2">
              <button type="button" className={primary} disabled={busy || code.length !== 6} onClick={create}>{busy && <Loader2 size={14} className="animate-spin" />}Create key</button>
              <button type="button" className={secondary} disabled={busy} onClick={askCode}>Send a new code</button>
              <button type="button" className={secondary} onClick={() => setStep("idle")}>Cancel</button>
            </div>
          </div>
        )}

        {step === "shown" && fresh && (
          <div className="px-5 py-4 border-b border-slate-100 space-y-2 bg-[var(--select-soft)]">
            <p className="text-[13px] font-medium text-slate-900">Copy your key now. For your security it won&apos;t be shown again.</p>
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 h-10">
              <code className="flex-1 min-w-0 truncate text-[13px] text-slate-900">{fresh}</code>
              <CopyButton text={fresh} label="Copy API key" />
            </div>
            <button type="button" className={secondary} onClick={() => setStep("idle")}>Done</button>
          </div>
        )}

        {error && <p role="alert" className="px-5 py-3 text-[13px] text-red-700 border-b border-slate-100">{error}</p>}

        {keys === null ? (
          <div className="px-5 py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
        ) : keys.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-slate-500">Nothing connected yet. Connect ChatGPT or Claude.ai with the address above, or create a key.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="px-5 py-2.5 font-medium">Name</th><th className="px-3 py-2.5 font-medium">Access</th>
                <th className="px-3 py-2.5 font-medium">Created</th><th className="px-3 py-2.5 font-medium">Last used</th><th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="border-t border-slate-100">
                  <td className="px-5 py-3 text-slate-900">{k.name}</td>
                  <td className="px-3 py-3">{k.kind === "oauth" ? <span className="text-slate-600">Signed in with Harvin</span> : <code className="text-slate-600">{k.prefix}</code>}</td>
                  <td className="px-3 py-3 text-slate-600">{when(k.createdAt)}</td>
                  <td className="px-3 py-3 text-slate-600">{when(k.lastUsedAt)}</td>
                  <td className="px-5 py-3 text-right">
                    <button type="button" onClick={() => revoke(k)} disabled={busy} className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-red-700"><Trash2 size={14} />{k.kind === "oauth" ? "Disconnect" : "Revoke"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <p className="text-[15px] font-semibold text-slate-900">Set it up</p>
        <CodeBlock title="Claude Code" text={`claude mcp add --transport http harvin ${url} --header "Authorization: Bearer ${keyText}"`} />
        <CodeBlock title="Cursor, Windsurf, Claude Desktop and other MCP clients (JSON config)" text={JSON.stringify({ mcpServers: { harvin: { url, headers: { Authorization: `Bearer ${keyText}` } } } }, null, 2)} />
        <CodeBlock title="Try asking" text={"Find me leads with Harvin. I want fintech companies in India with 50–500 employees and their Heads of Finance. Ask me for anything you need, and show me the cost first."} />
      </section>
    </div>
  );
}
