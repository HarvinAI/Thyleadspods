export const HARVIN_BRAND = "#C94C1E";
const ASSET_BASE = "https://harvin.ai/dashboard/email";
export const HARVIN_LOGO_URL = `${ASSET_BASE}/harvin-mark.png`;
const LINKEDIN_ICON = `${ASSET_BASE}/linkedin.png`;
const GLOBE_ICON = `${ASSET_BASE}/globe.png`;
const PHONE_ICON = `${ASSET_BASE}/phone.png`;
export const HARVIN_WEBSITE = "www.harvin.ai";

export const HARVIN_ADDRESS_LINES: string[] = [
  "124 City Road",
  "London EC1V 2NX",
  "United Kingdom",
];

export const HARVIN_DISCLAIMER =
  "The content of this email is confidential and intended for the recipient specified in message only. It is strictly forbidden to share any part of this message with any third party, without a written consent of the sender. If you received this message by mistake, please reply to this message and follow with its deletion, so that we can ensure such a mistake does not occur in the future.";

export interface HarvinSignatureFields {
  name: string;
  title: string;
  phone: string;
  linkedInUrl: string;
  website: string;
  disclaimer: boolean;
}

export const BLANK_HARVIN_SIGNATURE: HarvinSignatureFields = {
  name: "",
  title: "",
  phone: "",
  linkedInUrl: "",
  website: HARVIN_WEBSITE,
  disclaimer: true,
};

const FONT = "Inter,Arial,Helvetica,sans-serif";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function toHref(url: string): string {
  const v = url.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

export function displayUrl(url: string): string {
  return url.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

function iconText(icon: string, size: number, text: string): string {
  return `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="display:inline-table;border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;"><tr>` +
    `<td style="vertical-align:middle;padding-right:6px;line-height:0;font-size:0;"><img src="${icon}" alt="" width="${size}" height="${size}" style="display:block;border:0;outline:none;width:${size}px;height:${size}px;"/></td>` +
    `<td style="vertical-align:middle;">${text}</td>` +
  `</tr></table>`;
}

export function renderHarvinSignature(f: HarvinSignatureFields): string {
  const name = f.name.trim() || "Your Name";
  const title = f.title.trim();
  const phone = f.phone.trim();
  const linkedIn = f.linkedInUrl.trim();
  const site = displayUrl(f.website);

  const linkText = (t: string) => `<span style="color:#0f172a;text-decoration:underline;font-weight:700;font-size:12px;line-height:1;font-family:${FONT};white-space:nowrap;">${esc(t)}</span>`;
  const linkedInLink = linkedIn
    ? `<a href="${esc(toHref(linkedIn))}" style="text-decoration:none;color:inherit;display:inline-block;vertical-align:middle;">${iconText(LINKEDIN_ICON, 18, linkText("Linkedin"))}</a>`
    : "";
  const websiteLink = site
    ? `<a href="${esc(toHref(site))}" style="text-decoration:none;color:inherit;display:inline-block;vertical-align:middle;">${iconText(GLOBE_ICON, 18, linkText(site))}</a>`
    : "";
  const sep = linkedInLink && websiteLink
    ? `<span style="display:inline-block;vertical-align:middle;color:#cbd5e1;margin:0 8px;font-weight:300;font-size:14px;line-height:1;">|</span>`
    : "";
  const links = linkedInLink || websiteLink
    ? `<div style="margin-top:10px;font-size:12px;line-height:1.4;font-family:${FONT};">${linkedInLink}${sep}${websiteLink}</div>`
    : "";

  const phoneRow = phone
    ? `<div style="margin-top:8px;font-family:${FONT};">${iconText(PHONE_ICON, 14, `<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}" style="color:#334155;font-size:12px;line-height:1;font-family:${FONT};text-decoration:none;">${esc(phone)}</a>`)}</div>`
    : "";

  const addressRow = `<div style="margin-top:4px;color:#64748b;font-size:11px;line-height:1.3;font-family:${FONT};">${HARVIN_ADDRESS_LINES.map((line) => `<div>${line}</div>`).join("")}</div>`;

  const disclaimer = f.disclaimer
    ? `<div style="max-width:720px;margin-top:10px;padding:0 4px;font-family:${FONT};font-size:10px;line-height:1.5;color:#94a3b8;font-style:italic;">${HARVIN_DISCLAIMER}</div>`
    : "";

  return `<div style="font-family:${FONT};">` +
    `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:separate;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;mso-table-lspace:0pt;mso-table-rspace:0pt;color-scheme:light only;">` +
      `<tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:14px 26px;border-radius:14px;">` +
        `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;font-family:${FONT};color:#0f172a;">` +
          `<tr>` +
            `<td style="vertical-align:middle;padding:4px 30px 4px 8px;text-align:center;border-right:1px solid #cbd5e1;">` +
              `<img src="${HARVIN_LOGO_URL}" alt="HarvinAI" width="64" height="66" style="display:block;border:0;outline:none;width:64px;height:66px;margin:0 auto;"/>` +
              `<div style="font-size:26px;font-weight:800;color:#0f172a;line-height:1;margin-top:8px;letter-spacing:-0.5px;font-family:${FONT};white-space:nowrap;">HarvinAI</div>` +
            `</td>` +
            `<td style="vertical-align:middle;padding:4px 4px 4px 26px;">` +
              `<div style="font-size:22px;font-weight:800;color:${HARVIN_BRAND};line-height:1.1;font-family:${FONT};">${esc(name)}</div>` +
              `<div style="font-size:14px;font-weight:700;color:#0f172a;margin-top:4px;line-height:1.2;font-family:${FONT};">${title ? `${esc(title)} | ` : ""}HarvinAI</div>` +
              phoneRow +
              addressRow +
              links +
            `</td>` +
          `</tr>` +
        `</table>` +
      `</td></tr>` +
    `</table>` +
    disclaimer +
  `</div>`;
}
