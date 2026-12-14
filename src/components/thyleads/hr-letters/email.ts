import { ordinal, firstName } from "@/lib/hr-letters/format";
import type { Fields } from "./model";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function day(iso: string, label: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${ordinal(Number(m[3]))} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : `[${label}]`;
}

export const ONBOARDING_DOCS = [
  "Copy of PAN card",
  "Experience letter / relieving letter from your previous organisation",
  "Last 3 months' payslips",
  "UAN and PF number",
  "Bank account details",
  "Copy of Aadhaar card",
  "Education certificates",
  "Passport-size photo (digital)",
  "Local address proof (any utility bill in your name, rental agreement or the first page of your bank passbook)",
];

export function onboardingSubject(f: Fields) {
  return `Offer of Employment: ${f.designation.trim() || "[Designation]"} at Thyleads Private Limited`;
}

export function onboardingEmail(f: Fields): { html: string; text: string } {
  const hi = f.salutation.trim() || firstName(f.name) || "[First name]";
  const role = f.designation.trim() || "[Designation]";
  const mode = f.workMode.trim();
  const roleLine = mode ? `${role} (${mode})` : role;
  const join = day(f.joiningDate, "Joining date");
  const signBy = day(f.signBy, "Sign-by date");
  const sender = f.sender.trim() || "[Your name]";

  const P = 'style="margin:0 0 14px 0"';
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1d1b24">
<p ${P}>Dear ${esc(hi)},</p>
<p ${P}>We are pleased to offer you the position of <b>${esc(role)}</b> at Thyleads Private Limited. We are very impressed with your skills and experience, and we believe you will be a valuable addition to our team.</p>
<p ${P}>Please find the offer details below:</p>
<p ${P}><b>Role: ${esc(roleLine)}</b><br><b>Joining Date: ${esc(join)}</b></p>
<p ${P}>Attached to this email, you will find the full offer letter and employment agreement. Please review the document, sign where indicated, and return it to us by the end of the day on <b>${esc(signBy)}</b>.</p>
<p style="margin:0 0 6px 0">Additionally, please provide the following mandatory documents at your earliest convenience:</p>
<ul style="margin:0 0 14px 0;padding-left:24px;list-style:disc">${ONBOARDING_DOCS.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
<p ${P}>If you have any questions regarding the terms of this offer, please feel free to reach out to me directly. We look forward to welcoming you to the team.</p>
<p style="margin:0">Best Regards,<br>${esc(sender)}</p>
</div>`;

  const text = [
    `Dear ${hi},`,
    "",
    `We are pleased to offer you the position of ${role} at Thyleads Private Limited. We are very impressed with your skills and experience, and we believe you will be a valuable addition to our team.`,
    "",
    "Please find the offer details below:",
    "",
    `Role: ${roleLine}`,
    `Joining Date: ${join}`,
    "",
    `Attached to this email, you will find the full offer letter and employment agreement. Please review the document, sign where indicated, and return it to us by the end of the day on ${signBy}.`,
    "",
    "Additionally, please provide the following mandatory documents at your earliest convenience:",
    ...ONBOARDING_DOCS.map((d) => `• ${d}`),
    "",
    "If you have any questions regarding the terms of this offer, please feel free to reach out to me directly. We look forward to welcoming you to the team.",
    "",
    "Best Regards,",
    sender,
  ].join("\n");

  return { html, text };
}
