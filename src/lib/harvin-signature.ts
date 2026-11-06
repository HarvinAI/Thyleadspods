export const HARVIN_BRAND = "#C94C1E";
export const HARVIN_LOGO_URL = "https://harvin.ai/dashboard/email/harvin-mark.png";
export const HARVIN_WEBSITE = "harvin.ai";

export const HARVIN_DISCLAIMER =
  "This email and any attachments are confidential and intended only for the named recipient. If you received it in error, please notify the sender and delete it. Do not copy, forward or disclose its contents.";

export interface HarvinSignatureFields {
  name: string;
  title: string;
  email: string;
  phone: string;
  linkedInUrl: string;
  website: string;
  meetingUrl: string;
  disclaimer: boolean;
}

export const BLANK_HARVIN_SIGNATURE: HarvinSignatureFields = {
  name: "",
  title: "",
  email: "",
  phone: "",
  linkedInUrl: "",
  website: HARVIN_WEBSITE,
  meetingUrl: "",
  disclaimer: true,
};

const FONT = "Arial,Helvetica,sans-serif";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function toHref(url: string): string {
  const v = url.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

export function displayUrl(url: string): string {
  return url.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
}

function contactRow(label: string, value: string, href: string): string {
  return `<tr>` +
    `<td style="padding:2px 8px 2px 0;font-family:${FONT};font-size:11px;line-height:18px;font-weight:700;color:${HARVIN_BRAND};letter-spacing:0.4px;vertical-align:top;white-space:nowrap;">${label}</td>` +
    `<td style="padding:2px 0;font-family:${FONT};font-size:13px;line-height:18px;color:#334155;vertical-align:top;"><a href="${esc(href)}" style="color:#334155;text-decoration:none;">${esc(value)}</a></td>` +
  `</tr>`;
}

export function renderHarvinSignature(f: HarvinSignatureFields): string {
  const name = f.name.trim() || "Your Name";
  const title = f.title.trim();
  const site = displayUrl(f.website) || HARVIN_WEBSITE;
  const siteHref = toHref(site);
  const phone = f.phone.trim();
  const email = f.email.trim();
  const linkedIn = f.linkedInUrl.trim();
  const meeting = f.meetingUrl.trim();

  const rows = [
    phone ? contactRow("M", phone, `tel:${phone.replace(/[^\d+]/g, "")}`) : "",
    email ? contactRow("E", email, `mailto:${email}`) : "",
    contactRow("W", site, siteHref),
  ].join("");

  const linkedInLink = linkedIn
    ? `<a href="${esc(toHref(linkedIn))}" style="font-family:${FONT};font-size:12px;font-weight:700;color:#0A66C2;text-decoration:none;">LinkedIn</a>`
    : "";
  const meetingButton = meeting
    ? `<a href="${esc(toHref(meeting))}" style="display:inline-block;font-family:${FONT};font-size:12px;font-weight:700;color:#ffffff;background-color:${HARVIN_BRAND};text-decoration:none;padding:7px 14px;border-radius:6px;">Book a meeting</a>`
    : "";
  const actions = linkedInLink || meetingButton
    ? `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;margin-top:12px;"><tr>` +
        (meetingButton ? `<td style="padding-right:14px;vertical-align:middle;">${meetingButton}</td>` : "") +
        (linkedInLink ? `<td style="vertical-align:middle;">${linkedInLink}</td>` : "") +
      `</tr></table>`
    : "";

  const titleLine = `<div style="font-family:${FONT};font-size:13px;line-height:18px;color:#64748b;margin-top:2px;">` +
    (title ? `${esc(title)}<span style="color:#cbd5e1;padding:0 6px;">|</span>` : "") +
    `<span style="color:#0f172a;font-weight:700;">HarvinAI</span></div>`;

  const disclaimer = f.disclaimer
    ? `<div style="max-width:520px;margin-top:14px;padding-top:10px;border-top:1px solid #e2e8f0;font-family:${FONT};font-size:10px;line-height:15px;color:#94a3b8;">${HARVIN_DISCLAIMER}</div>`
    : "";

  return `<div style="font-family:${FONT};color:#0f172a;">` +
    `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;">` +
      `<tr>` +
        `<td style="vertical-align:middle;padding:4px 24px 4px 4px;text-align:center;">` +
          `<a href="${esc(siteHref)}" style="text-decoration:none;color:#0f172a;">` +
            `<img src="${HARVIN_LOGO_URL}" alt="HarvinAI" width="62" height="64" style="display:block;border:0;outline:none;width:62px;height:64px;margin:0 auto;"/>` +
            `<div style="font-family:${FONT};font-size:24px;line-height:1;font-weight:800;color:#0f172a;letter-spacing:-0.5px;margin-top:8px;white-space:nowrap;">HarvinAI</div>` +
          `</a>` +
        `</td>` +
        `<td style="vertical-align:middle;padding:4px 0 4px 24px;border-left:2px solid ${HARVIN_BRAND};">` +
          `<div style="font-family:${FONT};font-size:17px;line-height:22px;font-weight:700;color:#0f172a;">${esc(name)}</div>` +
          titleLine +
          `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;margin-top:10px;">${rows}</table>` +
          actions +
        `</td>` +
      `</tr>` +
    `</table>` +
    disclaimer +
  `</div>`;
}
