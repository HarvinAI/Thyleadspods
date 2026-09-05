"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { Loader2, AlertTriangle } from "lucide-react";

/**
 * Where a sign-in link lands.
 *
 * The page spends the token rather than the email's URL doing it directly: scanners and
 * mail previews fetch links ahead of the person, and a link that signs you in on GET would
 * already be used up by the time they clicked it. Arriving here means a real browser is
 * present, and only then is the token exchanged.
 */
function MagicLanding() {
  const params = useSearchParams();
  const router = useRouter();
  const { setUser } = useAuth();
  const [error, setError] = useState("");
  // Effects run twice in development, and this one spends a single-use token — without
  // this the second pass would consume its own success and report a dead link.
  const startedRef = useRef(false);

  useEffect(() => {
    const token = params.get("token") || "";
    if (!token) { setError("This link is missing its sign-in code."); return; }
    if (startedRef.current) return;
    startedRef.current = true;

    (async () => {
      try {
        const res = await fetch("/api/auth/magic", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.user) {
          setError(data.error || "That sign-in link is not valid.");
          return;
        }
        setUser(data.user);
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
  // useSearchParams needs a boundary, or the whole route opts out of static rendering.
  return (
    <Suspense fallback={null}>
      <MagicLanding />
    </Suspense>
  );
}
