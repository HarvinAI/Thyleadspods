"use client";

import { useState, useRef, useEffect } from "react";
import { AlertCircle, Eye, EyeOff, ArrowLeft, Loader2, CheckCircle2, Mail } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { GoogleLogin } from "@react-oauth/google";

type View = "login" | "register" | "forgot" | "otp" | "reset" | "success";

function MicrosoftButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  if (!process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID) return null;
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="mt-3 w-full flex items-center justify-center gap-2.5 py-3 bg-white border border-slate-300 rounded-full text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors">
      <svg width="18" height="18" viewBox="0 0 23 23" aria-hidden="true"><path fill="#f25022" d="M1 1h10v10H1z" /><path fill="#7fba00" d="M12 1h10v10H12z" /><path fill="#00a4ef" d="M1 12h10v10H1z" /><path fill="#ffb900" d="M12 12h10v10H12z" /></svg>
      {label}
    </button>
  );
}


/** Square, logo-only provider button — paired with Google's icon variant. */
function MicrosoftIconButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  if (!process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title="Continue with Microsoft"
      aria-label="Continue with Microsoft"
      className="w-[52px] h-[40px] flex items-center justify-center bg-white border border-slate-300 rounded-full hover:bg-slate-50 hover:border-slate-400 disabled:opacity-60 transition-colors"
    >
      <svg width="18" height="18" viewBox="0 0 23 23" aria-hidden="true"><path fill="#f25022" d="M1 1h10v10H1z" /><path fill="#7fba00" d="M12 1h10v10H12z" /><path fill="#00a4ef" d="M1 12h10v10H1z" /><path fill="#ffb900" d="M12 12h10v10H12z" /></svg>
    </button>
  );
}

/**
 * How much work a password actually costs to guess, scored on the things that move
 * that number: length first, then how many character classes are in play. Deliberately
 * not a percentage — three named tiers is what someone can act on while typing.
 */
function scorePassword(pw: string, minLen: number): { level: 0 | 1 | 2; label: string; hint: string } {
  const long = pw.length >= Math.max(12, minLen + 4);
  const classes =
    (/[a-z]/.test(pw) ? 1 : 0) + (/[A-Z]/.test(pw) ? 1 : 0) +
    (/[0-9]/.test(pw) ? 1 : 0) + (/[^A-Za-z0-9]/.test(pw) ? 1 : 0);

  // Too short to be anything else, no matter how varied the characters are.
  if (pw.length < minLen) return { level: 0, label: "Weak", hint: `Min ${minLen} characters` };
  if (long && classes >= 3) return { level: 2, label: "Strong", hint: "Good to go" };
  if (pw.length >= minLen + 2 && classes >= 2) return { level: 1, label: "Medium", hint: "Add length" };
  return { level: 0, label: "Weak", hint: "Add variety" };
}

function StrengthMeter({ password, minLen }: { password: string; minLen: number }) {
  const { level, label, hint } = scorePassword(password, minLen);
  const tone = ["text-red-600", "text-amber-600", "text-emerald-600"][level];
  const fill = ["bg-red-500", "bg-amber-500", "bg-emerald-500"][level];
  return (
    <div className="pt-1.5 space-y-1 min-h-[30px]">
      <div className="flex items-center gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-1 flex-1 rounded-full transition-colors ${password && i <= level ? fill : "bg-slate-200"}`} />
        ))}
      </div>
      {!!password && (
        <p className={`text-[11px] font-medium truncate ${tone}`} aria-live="polite">
          {label}<span className="text-slate-400 font-normal"> · {hint}</span>
        </p>
      )}
    </div>
  );
}

export default function LoginPage() {
  const { login, loginWithGoogle, loginWithMicrosoft, setUser } = useAuth();
  const [view, setView] = useState<View>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [otpType, setOtpType] = useState<"verify" | "reset" | "login">("verify");
  // Which product someone is signing up for. An agency runs outreach on behalf of its
  // clients; an enterprise runs its own, so it registers a company rather than joining one.
  const [signupKind, setSignupKind] = useState<"agency" | "enterprise">("agency");
  const [companyName, setCompanyName] = useState("");
  const [countdown, setCountdown] = useState(0);
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  function resetForm() {
    setEmail(""); setPassword(""); setConfirmPassword(""); setName("");
    setError(""); setSuccess(""); setOtp(["", "", "", "", "", ""]);
  }

  function goTo(v: View) { resetForm(); setView(v); }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    const err = await login(email, password);
    setLoading(false);
    if (err === "NEEDS_VERIFICATION") {
      setOtpType("verify");
      setView("otp");
      setCountdown(0);
      return;
    }
    if (err === "NEEDS_LOGIN_OTP") {
      setOtpType("login");
      setView("otp");
      setCountdown(60);
      return;
    }
    if (err) setError(err);
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const isEnterprise = signupKind === "enterprise";
    if (isEnterprise && !companyName.trim()) { setError("Please enter your company name"); return; }
    if (password !== confirmPassword) { setError("Passwords do not match"); return; }
    if (password.length < minPasswordLen) { setError(`Password must be at least ${minPasswordLen} characters`); return; }
    setLoading(true);
    try {
      const res = await fetch(isEnterprise ? "/api/auth/enterprise/register" : "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isEnterprise ? { name, email, password, companyName } : { name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); setLoading(false); return; }
      setOtpType("verify");
      setView("otp");
      setCountdown(60);
    } catch { setError("Network error"); }
    setLoading(false);
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); setLoading(false); return; }
      setOtpType("reset");
      setView("otp");
      setCountdown(60);
    } catch { setError("Network error"); }
    setLoading(false);
  }

  function handleOtpChange(index: number, value: string) {
    if (value.length > 1) value = value.slice(-1);
    if (value && !/^\d$/.test(value)) return;
    const newOtp = [...otp];
    newOtp[index] = value;
    setOtp(newOtp);
    if (value && index < 5) otpRefs.current[index + 1]?.focus();
  }

  function handleOtpKeyDown(index: number, e: React.KeyboardEvent) {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  }

  function handleOtpPaste(e: React.ClipboardEvent) {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasted.length === 6) {
      setOtp(pasted.split(""));
      otpRefs.current[5]?.focus();
    }
  }

  async function handleVerifyOtp() {
    const code = otp.join("");
    if (code.length !== 6) { setError("Enter the full 6-digit code"); return; }
    setError(""); setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp: code, type: otpType }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); setLoading(false); return; }

      if ((otpType === "verify" || otpType === "login") && data.user) {
        setUser(data.user);
        setView("success");
        setSuccess(otpType === "login" ? "Login successful! Redirecting..." : "Account verified! Redirecting...");
        setTimeout(() => window.location.href = "/", 1500);
      } else if (otpType === "reset") {
        setView("reset");
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) { setError("Passwords do not match"); return; }
    if (password.length < 6) { setError("Password must be at least 6 characters"); return; }
    setError(""); setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); setLoading(false); return; }
      setView("success");
      setSuccess("Password reset! You can now sign in.");
    } catch { setError("Network error"); }
    setLoading(false);
  }

  async function resendOtp() {
    if (countdown > 0) return;
    setLoading(true);
    try {
      await fetch("/api/auth/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, type: otpType }),
      });
      setCountdown(60);
      setSuccess("OTP resent!");
      setTimeout(() => setSuccess(""), 3000);
    } catch {}
    setLoading(false);
  }

  async function handleGoogleSuccess(credentialResponse: { credential?: string }) {
    if (!credentialResponse.credential) return;
    setError(""); setLoading(true);
    const err = await loginWithGoogle(credentialResponse.credential);
    setLoading(false);
    if (err) setError(err);
  }

  async function handleMicrosoft() {
    setError(""); setLoading(true);
    const err = await loginWithMicrosoft();
    setLoading(false);
    if (err) setError(err);
  }

  // Enterprise accounts hold a whole company's pipeline, so they carry the longer minimum.
  const minPasswordLen = signupKind === "enterprise" ? 8 : 6;
  const passwordsMatch = !!confirmPassword && password === confirmPassword;

  const inputClass = "w-full px-4 py-3 bg-[#F7F7F9] border border-transparent rounded-xl text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#C94C1E]/40 focus:ring-4 focus:ring-[#C94C1E]/10 transition-all";
  const labelClass = "block text-[13px] font-medium text-slate-700";

  return (
    <div className="min-h-screen w-full bg-[#0D0D0C] p-4 sm:p-6 lg:p-8 flex items-center justify-center font-sans">
      <div className="w-full max-w-[1400px] h-[90vh] min-h-[700px] bg-white rounded-[2.5rem] flex overflow-hidden shadow-2xl relative">

        <div className="hidden lg:flex lg:w-[48%] relative m-3 rounded-[2rem] overflow-hidden flex-col justify-between p-12 bg-[#0a0014]">
          <div
            className="absolute inset-0"
            style={{
              background: "radial-gradient(120% 80% at 20% 10%, #C94C1E 0%, #3D0080 35%, #1A0040 65%, #0a0014 100%)",
            }}
          />
          <div
            className="absolute inset-0 opacity-60 mix-blend-screen"
            style={{
              background: "radial-gradient(60% 60% at 80% 100%, #E56B2C 0%, transparent 70%)",
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />

          <div className="relative z-10 flex items-center gap-4">
            <span className="text-white/90 text-xs font-semibold tracking-[0.2em] uppercase">
              Harvin
            </span>
            <div className="h-[1px] w-12 bg-white/40" />
          </div>

          <div className="relative z-10 mb-8">
            <h1 className="text-5xl xl:text-6xl text-white font-serif tracking-tight leading-[1.1] mb-6">
              Outreach.<br />
              Pipeline.<br />
              Growth.
            </h1>
            <p className="text-white/80 text-sm max-w-[320px] leading-relaxed font-light">
              The operations cockpit for B2B outbound campaigns, qualified meetings, and revenue-ready pipeline for every client we run.
            </p>
          </div>
        </div>

        {/* One column for the whole panel, so the mark, the contextual link and every
            field share the same left and right edge. The logo used to be centred on the
            panel while the form sat in a narrower column, which left it hanging off-axis;
            the mb-auto/my-auto pair then added dead height that forced a scrollbar. */}
        <div className="flex-1 flex flex-col overflow-y-auto">
          <div className="w-full max-w-[400px] mx-auto px-6 sm:px-8 py-7 lg:py-9 flex-1 flex flex-col">

            <header className="flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2.5">
                <img src="/harvin-logo.png" alt="Harvin" width={30} height={30} className="rounded-lg" />
                <span className="text-lg font-medium tracking-tight text-slate-900">Harvin</span>
              </div>
              {/* The way back to the other flow belongs beside the mark, on the line
                  people scan first — not floating above the heading. */}
              {(view === "login" || view === "register") && (
                <span className="text-[13px] text-slate-500 whitespace-nowrap">
                  {view === "register" ? "Already have an account? " : "New here? "}
                  <button
                    onClick={() => goTo(view === "register" ? "login" : "register")}
                    className="text-[#C94C1E] hover:text-[#A93D18] font-semibold transition-colors"
                  >
                    {view === "register" ? "Login" : "Sign up"}
                  </button>
                </span>
              )}
            </header>

            <div className="w-full flex-1 flex flex-col justify-center py-7">

            {view === "login" && (
              <>
                <div className="mb-7">
                  <h2 className="text-[2rem] font-serif text-slate-900 tracking-tight mb-1.5">Welcome back</h2>
                  <p className="text-slate-500 text-[13.5px] font-light">Sign in to your Harvin workspace.</p>
                </div>

                <form onSubmit={handleLogin} className="space-y-5">
                  {error && (
                    <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm">
                      <AlertCircle size={16} className="shrink-0" /> {error}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className={labelClass}>Email</label>
                    <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} className={inputClass} placeholder="Enter your email" required />
                  </div>

                  <div className="space-y-1.5">
                    <label className={labelClass}>Password</label>
                    <div className="relative">
                      <input type={showPassword ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} className={`${inputClass} pr-12`} placeholder="Enter your password" required />
                      <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors">
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-sm pt-1">
                    <label className="flex items-center gap-2.5 cursor-pointer group">
                      <div className="relative flex items-center justify-center">
                        <input type="checkbox" className="peer appearance-none w-4 h-4 border border-slate-300 rounded focus:ring-2 focus:ring-[#C94C1E]/25 checked:bg-[#C94C1E] checked:border-[#C94C1E] transition-colors cursor-pointer" />
                        <svg className="absolute w-2.5 h-2.5 text-white pointer-events-none opacity-0 peer-checked:opacity-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <span className="text-slate-600 group-hover:text-slate-900 transition-colors">Remember me</span>
                    </label>
                    <button type="button" onClick={() => goTo("forgot")} className="text-[#C94C1E] hover:text-[#A93D18] font-medium transition-colors">
                      Forgot password?
                    </button>
                  </div>

                  <div className="pt-4 space-y-3">
                    <button type="submit" disabled={loading} className="w-full py-3 bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 disabled:shadow-none text-white text-sm font-semibold rounded-xl transition-colors shadow-[0_4px_14px_0_rgba(201,76,30,0.25)] flex items-center justify-center gap-2">
                      {loading ? <><Loader2 size={16} className="animate-spin" /> Signing in...</> : "Sign In"}
                    </button>
                  </div>
                </form>

                <div className="relative my-6">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200" /></div>
                  <div className="relative flex justify-center"><span className="px-4 bg-white text-xs text-slate-400 uppercase tracking-wider">or continue with</span></div>
                </div>

                {!!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && (
                  <div className="flex justify-center">
                    <GoogleLogin
                      onSuccess={handleGoogleSuccess}
                      onError={() => setError("Google sign-in failed")}
                      theme="outline"
                      size="large"
                      width="336"
                      text="signin_with"
                      shape="pill"
                    />
                  </div>
                )}

                <MicrosoftButton label="Sign in with Microsoft" onClick={handleMicrosoft} disabled={loading} />

              </>
            )}

            {view === "register" && (
              <>
                <div className="mb-5">
                  <h2 className="text-[2rem] font-serif text-slate-900 tracking-tight mb-1.5">Create account</h2>
                  <p className="text-slate-500 text-[13.5px] font-light">
                    {signupKind === "enterprise" ? "Set up your company workspace." : "Run outbound for your clients from one cockpit."}
                  </p>
                </div>

                {/* A segmented control rather than two outlined buttons: this is one
                    choice with two settings, and the pill reads that way at a glance
                    instead of looking like two separate calls to action. */}
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F4F4F6] rounded-xl mb-5">
                  {([
                    { key: "agency" as const, label: "Agency", hint: "We run outbound for clients" },
                    { key: "enterprise" as const, label: "Enterprise", hint: "We run our own outbound" },
                  ]).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      title={opt.hint}
                      onClick={() => { setSignupKind(opt.key); setError(""); }}
                      className={`py-2 rounded-lg text-[13px] font-semibold transition-all ${
                        signupKind === opt.key
                          ? "bg-white text-[#C94C1E] shadow-sm"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleRegister} className="space-y-3.5">
                  {error && (
                    <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm">
                      <AlertCircle size={16} className="shrink-0" /> {error}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className={labelClass}>Full Name</label>
                    <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Enter your full name" required />
                  </div>

                  {signupKind === "enterprise" && (
                    <div className="space-y-1.5">
                      <label className={labelClass}>Company Name</label>
                      <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className={inputClass} placeholder="e.g. ABC Technologies" required />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className={labelClass}>
                      {signupKind === "enterprise" ? "Work Email" : "Email"}
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={inputClass}
                      placeholder={signupKind === "enterprise" ? "you@yourcompany.com" : "Enter your email"}
                      required
                    />
                  </div>

                  {/* Password and its confirmation sit side by side — they are one
                      decision, and stacking them makes the form read longer than it is.
                      Both answer while you type: waiting until submit to say "these do
                      not match" means retyping two fields you thought were done. */}
                  <div className="grid grid-cols-2 gap-3 items-start">
                    <div className="space-y-1.5">
                      <label className={labelClass}>Password</label>
                      <div className="relative">
                        <input
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => { setPassword(e.target.value); setError(""); }}
                          className={`${inputClass} pr-11`}
                          placeholder={`Min ${minPasswordLen} chars`}
                          required
                        />
                        <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors">
                          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                      <StrengthMeter password={password} minLen={minPasswordLen} />
                    </div>
                    <div className="space-y-1.5">
                      <label className={labelClass}>Confirm Password</label>
                      <input
                        type={showPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => { setConfirmPassword(e.target.value); setError(""); }}
                        className={`${inputClass} ${confirmPassword && !passwordsMatch ? "border-red-300 bg-red-50/60 focus:border-red-400 focus:ring-red-100" : ""}`}
                        placeholder="Re-enter password"
                        required
                      />
                      <div className="pt-1.5 min-h-[30px]">
                        {!!confirmPassword && (
                          <p className={`text-[11px] font-medium flex items-center gap-1 ${passwordsMatch ? "text-emerald-600" : "text-red-600"}`} aria-live="polite">
                            {passwordsMatch
                              ? <><CheckCircle2 size={12} className="shrink-0" /> Passwords match</>
                              : <><AlertCircle size={12} className="shrink-0" /> Passwords don&apos;t match</>}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <button type="submit" disabled={loading || (!!confirmPassword && !passwordsMatch)} className="w-full py-3 bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 disabled:shadow-none text-white text-sm font-semibold rounded-xl transition-colors mt-1 flex items-center justify-center gap-2 shadow-[0_4px_14px_0_rgba(201,76,30,0.25)]">
                    {loading ? <><Loader2 size={16} className="animate-spin" /> Creating account...</> : "Create Account"}
                  </button>
                </form>

                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200" /></div>
                  <div className="relative flex justify-center"><span className="px-4 bg-white text-[11px] text-slate-400 uppercase tracking-[0.12em]">or</span></div>
                </div>

                {/* Logo-only and side by side: the provider mark is the recognisable part,
                    and two full-width buttons would out-weigh the form's own action. */}
                <div className="flex items-center justify-center gap-3">
                  {/* Google renders its own widget; its logo arrives as an SVG with no
                      intrinsic size, which our flex context collapses to 0×0 — hence the
                      explicit sizing here rather than an empty circle. */}
                  {!!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && (
                    <div className="gsi-icon-fix">
                    <GoogleLogin
                      onSuccess={handleGoogleSuccess}
                      onError={() => setError("Google sign-in failed")}
                      theme="outline"
                      size="large"
                      type="icon"
                      shape="circle"
                    />
                    </div>
                  )}
                  <MicrosoftIconButton onClick={handleMicrosoft} disabled={loading} />
                </div>
              </>
            )}

            {view === "forgot" && (
              <>
                <div className="mb-6">
                  <button onClick={() => goTo("login")} className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-700 transition-colors mb-4">
                    <ArrowLeft size={14} /> Back to sign in
                  </button>
                  <h2 className="text-3xl font-serif text-slate-900 tracking-tight mb-2">Forgot Password?</h2>
                  <p className="text-slate-500 text-sm font-light">Enter your email and we&apos;ll send you a reset code</p>
                </div>

                <form onSubmit={handleForgotPassword} className="space-y-4">
                  {error && (
                    <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm">
                      <AlertCircle size={16} className="shrink-0" /> {error}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className={labelClass}>Email</label>
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="Enter your email" required />
                  </div>

                  <button type="submit" disabled={loading} className="w-full py-3 bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2">
                    {loading ? <><Loader2 size={16} className="animate-spin" /> Sending...</> : "Send Reset Code"}
                  </button>
                </form>
              </>
            )}

            {view === "otp" && (
              <>
                <div className="text-center mb-8">
                  <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-[#C94C1E]/10 flex items-center justify-center">
                    <Mail size={28} className="text-[#C94C1E]" />
                  </div>
                  <h2 className="text-3xl font-serif text-slate-900 tracking-tight mb-2">
                    {otpType === "login" ? "Verify Your Identity" : "Check Your Email"}
                  </h2>
                  <p className="text-slate-500 text-sm font-light">
                    {otpType === "login"
                      ? <>We sent a 6-digit verification code to <span className="font-medium text-slate-700">{email}</span></>
                      : <>We sent a 6-digit code to <span className="font-medium text-slate-700">{email}</span></>
                    }
                  </p>
                </div>

                {error && (
                  <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm mb-4">
                    <AlertCircle size={16} className="shrink-0" /> {error}
                  </div>
                )}
                {success && (
                  <div className="flex items-center gap-2 px-4 py-3 bg-emerald-50 border border-emerald-100 rounded-xl text-emerald-600 text-sm mb-4">
                    <CheckCircle2 size={16} className="shrink-0" /> {success}
                  </div>
                )}

                <div className="flex justify-center gap-3 mb-6" onPaste={handleOtpPaste}>
                  {otp.map((digit, i) => (
                    <input
                      key={i}
                      ref={(el) => { otpRefs.current[i] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleOtpChange(i, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(i, e)}
                      className={`w-12 h-14 text-center text-xl font-bold rounded-xl border-2 transition-all focus:outline-none ${
                        digit ? "border-[#C94C1E] bg-[#C94C1E]/5 text-[#C94C1E]" : "border-slate-200 bg-[#F7F7F9] text-slate-900"
                      } focus:border-[#C94C1E] focus:ring-4 focus:ring-[#C94C1E]/10`}
                    />
                  ))}
                </div>

                <button onClick={handleVerifyOtp} disabled={loading || otp.join("").length !== 6} className="w-full py-3 bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2">
                  {loading ? <><Loader2 size={16} className="animate-spin" /> Verifying...</> : "Verify Code"}
                </button>

                <p className="text-center text-sm text-slate-500 mt-4">
                  Didn&apos;t receive the code?{" "}
                  {countdown > 0 ? (
                    <span className="text-slate-400">Resend in {countdown}s</span>
                  ) : (
                    <button onClick={resendOtp} disabled={loading} className="text-[#C94C1E] hover:text-[#A93D18] font-semibold transition-colors">
                      Resend
                    </button>
                  )}
                </p>

                <button onClick={() => goTo("login")} className="flex items-center justify-center gap-1.5 text-sm text-slate-400 hover:text-slate-700 transition-colors mt-4 mx-auto">
                  <ArrowLeft size={14} /> Back to sign in
                </button>
              </>
            )}

            {view === "reset" && (
              <>
                <div className="mb-6">
                  <h2 className="text-3xl font-serif text-slate-900 tracking-tight mb-2">Set New Password</h2>
                  <p className="text-slate-500 text-sm font-light">Choose a strong password for your account</p>
                </div>

                <form onSubmit={handleResetPassword} className="space-y-4">
                  {error && (
                    <div className="flex items-center gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-xl text-red-600 text-sm">
                      <AlertCircle size={16} className="shrink-0" /> {error}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className={labelClass}>New Password</label>
                    <div className="relative">
                      <input type={showPassword ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} className={`${inputClass} pr-12`} placeholder="Min 6 characters" required />
                      <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors">
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    <StrengthMeter password={password} minLen={6} />
                  </div>

                  <div className="space-y-1.5">
                    <label className={labelClass}>Confirm New Password</label>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => { setConfirmPassword(e.target.value); setError(""); }}
                      className={`${inputClass} ${confirmPassword && !passwordsMatch ? "border-red-300 bg-red-50/60 focus:border-red-400 focus:ring-red-100" : ""}`}
                      placeholder="Re-enter password"
                      required
                    />
                    {!!confirmPassword && (
                      <p className={`text-[11px] font-medium flex items-center gap-1 pt-0.5 ${passwordsMatch ? "text-emerald-600" : "text-red-600"}`} aria-live="polite">
                        {passwordsMatch
                          ? <><CheckCircle2 size={12} className="shrink-0" /> Passwords match</>
                          : <><AlertCircle size={12} className="shrink-0" /> Passwords do not match</>}
                      </p>
                    )}
                  </div>

                  <button type="submit" disabled={loading} className="w-full py-3 bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2">
                    {loading ? <><Loader2 size={16} className="animate-spin" /> Resetting...</> : "Reset Password"}
                  </button>
                </form>
              </>
            )}

            {view === "success" && (
              <div className="text-center py-8">
                <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-emerald-50 flex items-center justify-center">
                  <CheckCircle2 size={40} className="text-emerald-500" />
                </div>
                <h2 className="text-3xl font-serif text-slate-900 tracking-tight mb-3">Success!</h2>
                <p className="text-slate-500 text-sm mb-6">{success}</p>
                <button onClick={() => goTo("login")} className="px-8 py-3 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-sm font-semibold rounded-xl transition-colors">
                  Go to Sign In
                </button>
              </div>
            )}
            </div>

          </div>
        </div>
      </div>
      <div className="absolute bottom-4 inset-x-0 text-center text-[11px] text-slate-400">
        <a href="/privacy" className="hover:text-slate-600 hover:underline">Privacy Policy</a>
        <span className="mx-2">·</span>
        <a href="/terms" className="hover:text-slate-600 hover:underline">Terms of Service</a>
      </div>
    </div>
  );
}
