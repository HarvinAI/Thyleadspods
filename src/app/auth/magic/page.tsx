"use client";

import { finishExtensionConnect, pendingExtension } from "@/lib/extension-connect";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { Loader2, AlertTriangle } from "lucide-react";

function MagicLanding() {
  const params = useSearchParams();
  const router = useRouter();
  const { setUser } = useAuth();
  const [failure, setError] = useState("");
  const missing = !params.get("token");
  const error = missing ? "This link is missing its sign-in code." : failure;
  const startedRef = useRef(false);

  useEffect(() => {
    const token = params.get("token") || "";
    if (!token || startedRef.current) return;
    startedRef.current = true;

    (async () => {
      try {
        const res = await fetch("/api/auth/magic", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, extension: pendingExtension() || undefined }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.user) {
          setError(data.error || "That sign-in link is not valid.");
          return;
        }
        setUser(data.user);
        if (await finishExtensionConnect(data)) return;
        router.replace("/");
      } catch {
        setError("Could not reach the server. Check your connection and try the link again.");
      }
    })();
  }, [params, router, setUser]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8F8F7] px-6">
      <div className="w-full max-w-sm text-center">
        {!error ? (
          <>
            <Loader2 size={26} className="animate-spin text-[var(--primary)] mx-auto" />
            <p className="text-[14px] font-semibold text-slate-800 mt-4">Signing you in…</p>
            <p className="text-[12.5px] text-slate-500 mt-1">One moment.</p>
          </>
        ) : (
          <>
            <span className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 grid place-items-center mx-auto">
              <AlertTriangle size={20} />
            </span>
            <p className="text-[14px] font-semibold text-slate-800 mt-4">Couldn&apos;t sign you in</p>
            <p className="text-[12.5px] text-slate-500 mt-1">{error}</p>
            <button
              onClick={() => router.replace("/")}
              className="mt-5 inline-flex items-center px-4 py-2 text-[13px] font-semibold text-white bg-[var(--primary)] hover:opacity-90 rounded-lg transition-opacity"
            >
              Back to sign in
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function MagicLinkPage() {
  return (
    <Suspense fallback={null}>
      <MagicLanding />
    </Suspense>
  );
}
