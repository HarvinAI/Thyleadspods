"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Check, Loader2, Plug } from "lucide-react";
import LoginPage from "@/components/login-page";
import { setPendingOAuth } from "@/lib/extension-connect";

const CAN = [
  "See your Harvin account, plan and credit balance",
  "Search companies and preview matches for free",
  "Build lists, pull people and reveal emails or phones",
  "Spend your credits only after you approve the cost in the chat",
];

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center bg-[#F8F8F7] px-6"><div className="w-full max-w-[400px]">{children}</div></div>;
}

function ErrorCard({ message }: { message: string }) {
  return (
    <Shell>
      <div className="text-center">
        <span className="w-12 h-12 rounded-2xl grid place-items-center mx-auto border bg-amber-50 border-amber-200 text-amber-600"><AlertTriangle size={22} /></span>
        <p className="text-[16px] font-semibold text-slate-900 mt-4">Couldn&apos;t connect</p>
        <p className="text-[13px] text-slate-500 mt-1.5 leading-relaxed">{message}</p>
      </div>
    </Shell>
  );
}

function Connect() {
  const params = useSearchParams();
  const id = params.get("req") || "";
  const error = params.get("error") || "";
  const [info, setInfo] = useState<{ client: string; returnsTo: string } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [stage, setStage] = useState<"consent" | "login">("consent");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || error) return;
    void fetch(`/api/oauth/request?id=${encodeURIComponent(id)}`, { cache: "no-store" }).then(async (r) => {
      const j = (await r.json().catch(() => ({}))) as { client?: string; returnsTo?: string; error?: string };
      if (r.ok && j.client) setInfo({ client: j.client, returnsTo: j.returnsTo || "" });
      else setLoadError(j.error || "This connection request expired. Start again from your AI assistant.");
    });
  }, [id, error]);

  if (error) return <ErrorCard message={error} />;
  if (!id) return <ErrorCard message="Open this from your AI assistant: add Harvin as a connector and it brings you here to sign in." />;
  if (loadError) return <ErrorCard message={loadError} />;
  if (!info) return <Shell><div className="grid place-items-center text-slate-400"><Loader2 size={20} className="animate-spin" /></div></Shell>;

  if (stage === "login") {
    return (
      <div className="fixed inset-0 z-50">
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 rounded-full border border-[#8B2E3A]/25 bg-white/95 px-4 py-2 text-[12.5px] font-medium text-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <Plug size={14} className="text-[#8B2E3A]" />
          Sign in to connect {info.client} to Harvin
        </div>
        <LoginPage />
      </div>
    );
  }

  const cancel = async () => {
    setBusy(true);
    const r = await fetch("/api/oauth/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    const j = (await r.json().catch(() => ({}))) as { redirect?: string };
    if (j.redirect) location.replace(j.redirect); else setBusy(false);
  };

  return (
    <Shell>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="w-11 h-11 rounded-xl grid place-items-center bg-[#8B2E3A]/10 text-[#8B2E3A]"><Plug size={20} /></span>
        <h1 className="mt-4 text-[18px] font-semibold text-slate-900">Connect {info.client} to Harvin</h1>
        <p className="mt-1 text-[13px] text-slate-500">{info.client} is asking to use your Harvin account. It will be able to:</p>
        <ul className="mt-4 space-y-2.5">
          {CAN.map((c) => <li key={c} className="flex gap-2.5 text-[13.5px] text-slate-700"><Check size={16} className="shrink-0 mt-0.5 text-emerald-600" />{c}</li>)}
        </ul>
        <p className="mt-4 text-[12.5px] text-slate-500">You&apos;ll go back to {info.returnsTo} after signing in. You can disconnect any time under Admin settings → API &amp; MCP.</p>
        <div className="mt-5 flex gap-2">
          <button type="button" disabled={busy} onClick={() => { setPendingOAuth(id); setStage("login"); }} className="flex-1 inline-flex items-center justify-center h-10 rounded-lg bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#7A2833] disabled:opacity-60">Continue</button>
          <button type="button" disabled={busy} onClick={cancel} className="inline-flex items-center justify-center h-10 px-4 rounded-lg border border-slate-200 bg-white text-slate-700 text-[14px] font-medium hover:bg-slate-50 disabled:opacity-60">Cancel</button>
        </div>
      </div>
    </Shell>
  );
}

export default function OAuthConnectPage() {
  return <Suspense fallback={null}><Connect /></Suspense>;
}
