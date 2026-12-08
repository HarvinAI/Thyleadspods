import { withBase } from "@/lib/base-path";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service — Harvin",
  description: "Terms governing use of the Harvin dashboard.",
};

const UPDATED = "June 17, 2026";

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-white text-slate-800">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <header className="mb-8 border-b border-slate-200 pb-6">
          <h1 className="text-3xl font-bold text-slate-900">Terms of Service</h1>
          <p className="text-sm text-slate-500 mt-2">Harvin · Last updated {UPDATED}</p>
        </header>

        <div className="space-y-6 text-[15px] leading-relaxed">
          <section>
            <p>
              These Terms govern your use of the Harvin dashboard at
              <a className="text-[#8B2E3A] underline mx-1" href="https://portal-thyleads.com">portal-thyleads.com</a>
              (the &quot;Service&quot;), an internal tool provided by Harvin to its staff and clients. By accessing the
              Service you agree to these Terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Access &amp; accounts</h2>
            <p>Access is by invitation and authentication only. You are responsible for keeping your credentials secure and for activity under your account. Access may be granted, changed, or revoked by an administrator at any time.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Acceptable use</h2>
            <p>You agree to use the Service only for its intended business purpose and not to misuse, disrupt, reverse‑engineer, or attempt unauthorized access to it or its data.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Google services</h2>
            <p>Connecting Google Calendar is optional and read‑only. Your use of Google features is also subject to Google&apos;s terms. See our <a className="text-[#8B2E3A] underline" href={withBase("/privacy")}>Privacy Policy</a> for how Google data is handled.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Disclaimer &amp; liability</h2>
            <p>The Service is provided &quot;as is&quot; without warranties. To the extent permitted by law, Harvin is not liable for indirect or incidental damages arising from use of the Service.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Changes</h2>
            <p>We may update these Terms from time to time. Continued use after changes constitutes acceptance.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Contact</h2>
            <p>Questions? Email <a className="text-[#8B2E3A] underline" href="mailto:admin@harvin.ai">admin@harvin.ai</a>.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
