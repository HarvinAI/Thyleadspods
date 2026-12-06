"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, AlertTriangle, Puzzle } from "lucide-react";
import LoginPage from "@/components/login-page";
import { setPendingExtension } from "@/lib/extension-connect";

function Card({ ok, title, body }: { ok: boolean; title: string; body: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8F8F7] px-6">
      <div className="w-full max-w-sm text-center">
        <span className={`w-12 h-12 rounded-2xl grid place-items-center mx-auto border ${ok ? "bg-emerald-50 border-emerald-200 text-emerald-600" : "bg-amber-50 border-amber-200 text-amber-600"}`}>
          {ok ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
        </span>
        <p className="text-[16px] font-semibold text-slate-900 mt-4">{title}</p>
        <p className="text-[13px] text-slate-500 mt-1.5 leading-relaxed">{body}</p>
      </div>
    </div>
  );
}

function Connect() {
  const params = useSearchParams();
  const ext = params.get("ext") || "";
  useEffect(() => {
    if (ext) setPendingExtension(ext);
  }, [ext]);

  if (params.get("done")) return <Card ok title="Harvin extension connected" body="You're signed in. Go back to LinkedIn and open the Harvin panel to find emails and phone numbers. You can close this tab." />;
  if (params.get("failed")) return <Card ok={false} title="Couldn't reach the extension" body="You're signed in to Harvin, but the extension didn't answer. Make sure it's installed and turned on, then click Sign in in the Harvin panel again." />;
  if (!ext) return <Card ok={false} title="Open this from the extension" body="Click the Harvin icon in Chrome's toolbar and press Sign in. It brings you back here to connect." />;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 rounded-full border border-[#C94C1E]/25 bg-white/95 px-4 py-2 text-[12.5px] font-medium text-slate-700 shadow-[0_8px_24px_rgba(15,23,42,0.12)] backdrop-blur">
        <Puzzle size={14} className="text-[#C94C1E]" />
        Sign in to connect the Harvin Chrome extension
      </div>
      <LoginPage />
    </div>
  );
}

export default function ExtensionConnectPage() {
  return (
    <Suspense fallback={null}>
      <Connect />
    </Suspense>
  );
}
