import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — Thyleads",
  description: "How the Thyleads dashboard collects, uses, and protects your data, including Google user data.",
};

const UPDATED = "June 17, 2026";

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-white text-slate-800">
      <div className="max-w-3xl mx-auto px-6 py-12">
        <header className="mb-8 border-b border-slate-200 pb-6">
          <h1 className="text-3xl font-bold text-slate-900">Privacy Policy</h1>
          <p className="text-sm text-slate-500 mt-2">Thyleads · Last updated {UPDATED}</p>
        </header>

        <div className="space-y-6 text-[15px] leading-relaxed">
          <section>
            <p>
              This Privacy Policy explains how Thyleads (&quot;we&quot;, &quot;us&quot;) collects, uses, and
              safeguards information when you use the Thyleads dashboard at
              <a className="text-[#C94C1E] underline ml-1" href="https://portal-thyleads.com">portal-thyleads.com</a>
              {" "}(the &quot;Service&quot;). The Service is an internal tool used by Thyleads staff and its clients to
              manage outbound campaigns, accounts, leads, meetings, and reporting.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Information we collect</h2>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong>Account information</strong> — your name, email address, role, and profile photo, used to sign you in and control access.</li>
              <li><strong>Business data</strong> — campaigns, accounts, leads, meeting records, templates, and related notes you or your team enter.</li>
              <li><strong>Google account data</strong> — if you choose to connect your Google Calendar, we access your calendar events on a read‑only basis (see below).</li>
              <li><strong>Usage data</strong> — basic activity needed to operate the Service (e.g., actions you perform in the dashboard).</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Google user data &amp; Calendar access</h2>
            <p>
              If you connect Google Calendar, the Service requests the read‑only scopes
              <code className="px-1 bg-slate-100 rounded mx-1">calendar.readonly</code> and
              <code className="px-1 bg-slate-100 rounded mx-1">calendar.events.readonly</code>. We use this access
              solely to display <strong>your own upcoming meetings</strong> inside your attendance dashboard. We do not
              modify, create, or delete any calendar events. We store only the OAuth refresh token needed to keep the
              connection active; you can disconnect at any time, which revokes our access.
            </p>
            <p className="mt-3">
              <strong>Limited Use disclosure.</strong> Thyleads&apos; use and transfer of information received from
              Google APIs adheres to the
              <a className="text-[#C94C1E] underline mx-1" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>,
              including the Limited Use requirements. Google user data is never sold, never used for advertising, and is
              not shared with third parties except as required to provide the Service or by law.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">How we use information</h2>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>To provide, operate, and secure the dashboard and its features.</li>
              <li>To display your meetings, campaigns, accounts, and reports.</li>
              <li>To authenticate users and enforce role‑based access.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Data sharing</h2>
            <p>We do not sell your data. We share information only with infrastructure providers needed to run the Service (e.g., Google Cloud for hosting, our email/news/data providers) under their own data‑protection terms, and where required by law.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Data retention &amp; deletion</h2>
            <p>We retain data for as long as your account is active or as needed to provide the Service. To request access to, or deletion of, your data — including revoking Google Calendar access — contact us at the address below, or disconnect Calendar from within the dashboard.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Security</h2>
            <p>We use industry‑standard measures including encrypted transport (HTTPS), access controls, and secrets management to protect your information.</p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-slate-900 mb-2">Contact</h2>
            <p>Questions about this policy or your data? Email <a className="text-[#C94C1E] underline" href="mailto:akash@thyleads.com">akash@thyleads.com</a>.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
