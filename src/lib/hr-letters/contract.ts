import { inr, inWords, ordinal } from "@/lib/hr-letters/format";

export type ContractParty = { name: string; operatingAs: string; gst: string; address: string };
export type ContractSigner = { name: string; designation: string };
export type ContractSection = { id: string; heading: string; body: string };

export type Contract = {
  title: string;
  date: string;
  client: ContractParty;
  contractor: ContractParty;
  clientSigner: ContractSigner;
  signer: ContractSigner;
  meetings: number;
  months: number;
  warmupWeeks: number;
  warmupIncluded: boolean;
  price: number;
  gstPct: number;
  website: string;
  extensionDays: number;
  refundDays: number;
  sections: ContractSection[];
};

export const THYLEADS_PARTY: ContractParty = {
  name: "Thyleads Private Limited",
  operatingAs: "",
  gst: "29AAICT9085D1ZU",
  address: "2nd Floor, #164, 1st Cross, 1st Main, AECS Layout, Sanjaynagar, ISRO Anthariksha Bhavan, Bangalore North, Bangalore, Karnataka, India - 560094",
};

export const PLACEHOLDERS: Array<{ key: string; label: string }> = [
  { key: "meetings", label: "Number of meetings" },
  { key: "period", label: "Delivery period, e.g. 3 calendar months (excluding the initial warm up period of 2 weeks)" },
  { key: "months", label: "Months" },
  { key: "price", label: "Price per meeting" },
  { key: "gst", label: "GST %" },
  { key: "fee", label: "Total fee before GST" },
  { key: "feeWithGst", label: "Total fee with GST" },
  { key: "website", label: "Client website" },
  { key: "extensionDays", label: "Extension days, in words and figures" },
  { key: "refundDays", label: "Refund days, in words and figures" },
  { key: "clientLine", label: "Client name, GST and address (for notices)" },
  { key: "contractorLine", label: "Contractor name, GST and address (for notices)" },
  { key: "clientShort", label: "Client brand name" },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function words(n: number): string {
  return n > 0 ? `${inWords(n).toLowerCase()} (${n})` : "";
}

export function partyLine(p: ContractParty): string {
  const name = p.name.trim();
  if (!name) return "";
  const op = p.operatingAs.trim() ? `, operating as ${p.operatingAs.trim()}` : "";
  const gst = p.gst.trim() ? ` (GST: ${p.gst.trim()})` : "";
  const addr = p.address.trim() ? `, ${p.address.trim().replace(/\.$/, "")}` : "";
  return `${name}${op}${gst}${addr}`;
}

export function periodText(c: Contract): string {
  if (!(c.months > 0)) return "";
  const base = `${c.months} calendar month${c.months === 1 ? "" : "s"}`;
  if (!(c.warmupWeeks > 0)) return base;
  const w = `${c.warmupWeeks} week${c.warmupWeeks === 1 ? "" : "s"}`;
  return `${base} (${c.warmupIncluded ? "including" : "excluding"} the initial warm up period of ${w})`;
}

export function feeTotals(c: Contract) {
  const fee = (c.price || 0) * (c.meetings || 0);
  const withGst = Math.round(fee * (1 + (c.gstPct || 0) / 100));
  return { fee, withGst };
}

export function placeholderValues(c: Contract): Record<string, string> {
  const { fee, withGst } = feeTotals(c);
  return {
    meetings: c.meetings > 0 ? String(c.meetings) : "",
    period: periodText(c),
    months: c.months > 0 ? String(c.months) : "",
    price: c.price > 0 ? inr(c.price) : "",
    gst: c.gstPct >= 0 ? String(c.gstPct) : "",
    fee: fee > 0 ? `INR ${inr(fee)}` : "",
    feeWithGst: withGst > 0 ? `INR ${inr(withGst)}` : "",
    website: c.website.trim(),
    extensionDays: words(c.extensionDays),
    refundDays: words(c.refundDays),
    clientLine: partyLine(c.client),
    contractorLine: partyLine(c.contractor),
    clientShort: c.client.operatingAs.trim() || c.client.name.trim(),
  };
}

export function datedLine(c: Contract): { day: string; rest: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.date || "");
  if (m) return { day: ordinal(Number(m[3])), rest: `${MONTHS[Number(m[2]) - 1]} ${m[1]}` };
  const now = new Date();
  return { day: "", rest: `${MONTHS[now.getMonth()]} ${now.getFullYear()}` };
}

export type Block =
  | { t: "num"; n: number; text: string }
  | { t: "letter"; mark: string; text: string }
  | { t: "li"; level: 0 | 1; text: string }
  | { t: "sub"; text: string }
  | { t: "p"; text: string };

export function parseBody(body: string, start: number): { blocks: Block[]; next: number } {
  const blocks: Block[] = [];
  let n = start;
  for (const raw of body.split("\n")) {
    if (!raw.trim()) continue;
    const line = raw.replace(/\s+$/, "");
    let m: RegExpExecArray | null;
    if ((m = /^###\s*(.+)$/.exec(line.trim()))) blocks.push({ t: "sub", text: m[1] });
    else if ((m = /^(\s{2,}|\t)[-•*]\s+(.+)$/.exec(line)) || (m = /^--\s+(.+)$/.exec(line.trim()) as RegExpExecArray | null)) blocks.push({ t: "li", level: 1, text: m[m.length - 1] });
    else if ((m = /^[-•*]\s+(.+)$/.exec(line.trim()))) blocks.push({ t: "li", level: 0, text: m[1] });
    else if ((m = /^\d+\.\s+(.+)$/.exec(line.trim()))) blocks.push({ t: "num", n: ++n, text: m[1] });
    else if ((m = /^([A-Z]{1,3})\.\s+(.+)$/.exec(line.trim()))) blocks.push({ t: "letter", mark: m[1], text: m[2] });
    else blocks.push({ t: "p", text: line.trim() });
  }
  return { blocks, next: n };
}

export type Segment = { text: string; bold?: boolean; ph?: string };

export function segments(text: string, values: Record<string, string>): Segment[] {
  const out: Segment[] = [];
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    const bold = /^\*\*[^*]+\*\*$/.test(part);
    const inner = bold ? part.slice(2, -2) : part;
    for (const bit of inner.split(/(\{\{\w+\}\})/g)) {
      if (!bit) continue;
      const pm = /^\{\{(\w+)\}\}$/.exec(bit);
      if (pm && pm[1] in values) {
        const val = values[pm[1]];
        out.push(val ? { text: val, bold } : { text: PLACEHOLDERS.find((p) => p.key === pm[1])?.label || pm[1], bold, ph: pm[1] });
      } else {
        out.push({ text: bit, bold });
      }
    }
  }
  return out;
}

let seq = 0;
export function sectionId(): string {
  seq += 1;
  return `s${Date.now().toString(36)}${seq}`;
}

function sec(heading: string, body: string): ContractSection {
  return { id: sectionId(), heading, body: body.trim() };
}

const BACKGROUND = `A. The Client is of the opinion that the Contractor has the necessary qualifications, experience and abilities to provide services to the Client.
B. The Contractor is agreeable to providing such services to the Client on the terms and conditions set out in this Agreement.
**IN CONSIDERATION OF** the matters described above and of the mutual benefits and obligations set forth in this Agreement, the receipt and sufficiency of which consideration is hereby acknowledged, the Client and the Contractor (individually the "Party" and collectively the "Parties" to this Agreement) agree as follows:`;

function standardSections(paymentExtra: string): ContractSection[] {
  return [
    sec("TERM OF AGREEMENT", `1. The term of this Agreement (the "Term") will begin on the date of clearance of the payment, or on such other date as the Parties mutually agree in writing, and will remain in full force for a duration of {{period}} (the "Delivery Period"). The Term may be extended with the mutual written consent of the Parties.`),
    sec("PERFORMANCE", `1. The Parties agree to do everything necessary to ensure that the terms of this Agreement take effect.`),
    sec("CURRENCY", `1. Except as otherwise provided in this Agreement, all monetary amounts referred to in this Agreement are in INR.`),
    sec("PAYMENT", `1. The Contractor shall charge the Client INR {{price}} plus {{gst}}% GST per Qualified Meeting, for a total of {{meetings}} Qualified Meetings, being a total Engagement Value of {{fee}} plus {{gst}}% GST ({{feeWithGst}} in total). The total amount (100%) shall be paid by the Client in advance as an advance deposit for the {{meetings}} Qualified Meetings, and the invoice for {{fee}} (+{{gst}}% GST) shall be raised by the Contractor upon the signing of this Agreement.${paymentExtra ? ` ${paymentExtra}` : ""}
1. The Client shall pay only for Qualified Meetings that actually take place. If the Contractor falls short of the {{meetings}} Qualified Meetings by the end of the Delivery Period, the Contractor shall extend its outreach by up to {{extensionDays}} additional days at no additional service fee, to work towards completing the remaining Qualified Meetings. If any Qualified Meetings remain undelivered at the end of this extension, the Contractor shall refund the Client on a pro rata basis for the undelivered Qualified Meetings, at INR {{price}} plus applicable GST per undelivered Qualified Meeting, within {{refundDays}} days of the end of the extension.
1. Invoices submitted by the Contractor to the Client are due upon receipt.
1. The Payment as stated in this Agreement does not include GST or any other taxes or duties as may be required by law. Any such taxes and duties will be charged to the Client in addition to the Payment.`),
    sec("CONFIDENTIALITY", `1. Confidential information (the "Confidential Information") refers to any data or information relating to the business of the Client which would reasonably be considered to be proprietary to the Client including, but not limited to, accounting records, business processes, and client records and that is not generally known in the industry of the Client and where the release of that Confidential Information could reasonably be expected to cause harm to the Client.
1. The Contractor agrees that they will not disclose, divulge, reveal, report or use, for any purpose, any Confidential Information which the Contractor has obtained, except as authorised by the Client or as required by law. The obligations of confidentiality will apply during the Term and will survive indefinitely upon termination of this Agreement.
1. All written and oral information and material disclosed or provided by the Client to the Contractor under this Agreement is Confidential Information regardless of whether it was provided before or after the date of this Agreement or how it was provided to the Contractor.`),
    sec("OWNERSHIP OF INTELLECTUAL PROPERTY", `1. All intellectual property and related material, including any trade secrets, moral rights, goodwill, relevant registrations or applications for registration, and rights in any patent, copyright, trademark, trade dress, industrial design, and trade name (the "Intellectual Property") that is developed or produced under this Agreement, will be the sole property of the Client. The use of the Intellectual Property by the Client will not be restricted in any manner.
1. The Contractor may not use the Intellectual Property for any purpose other than that contracted for in this Agreement except with the written consent of the Client. The Contractor will be responsible for any and all damages resulting from the unauthorised use of the Intellectual Property.`),
    sec("RETURN OF PROPERTY", `1. Upon the expiry of this Agreement, the Contractor will return to the Client any property, documentation, records, or Confidential Information which is the property of the Client.`),
    sec("CAPACITY/INDEPENDENT CONTRACTOR", `1. In providing the Services under this Agreement it is expressly agreed that the Contractor is acting as an independent contractor and not as an employee. The Contractor and the Client acknowledge that this Agreement does not create a partnership or joint venture between them, and is exclusively a contract for service.`),
    sec("AUTONOMY", `1. Except as otherwise provided in this Agreement, the Contractor will have full control over working time, methods, and decision-making in relation to the provision of the Services in accordance with the Agreement. The Contractor will work autonomously and not at the direction of the Client. However, the Contractor will be responsive to the reasonable needs and concerns of the Client.`),
    sec("EQUIPMENT", `1. Except as otherwise provided in this Agreement, the Contractor will provide at the Contractor's own expense, any and all tools, machinery, equipment, raw materials, supplies, workwear and any other items or parts necessary to deliver the Services in accordance with the Agreement.`),
    sec("NO EXCLUSIVITY", `1. The Parties acknowledge that this Agreement is non-exclusive and that either Party will be free, during and after the Term, to engage or contract with third parties for the provision of services similar to the Services.`),
    sec("NOTICE", `1. All notices, requests, demands or other communications required or permitted by the terms of this Agreement will be given in writing and delivered to the Parties at the following addresses:
I. {{clientLine}}
II. {{contractorLine}}
or to such other addresses as either Party may from time to time notify the other.`),
    sec("INDEMNIFICATION", `1. Except to the extent paid in settlement from any applicable insurance policies, and to the extent permitted by applicable law, each Party agrees to indemnify and hold harmless the other Party, and its respective directors, shareholders, affiliates, officers, agents, employees, and permitted successors and assigns against any and all claims, losses, damages, liabilities, penalties, punitive damages, expenses, reasonable legal fees and costs of any kind or amount whatsoever, which result from or arise out of any act or omission of the indemnifying party, its respective directors, shareholders, affiliates, officers, agents, employees, and permitted successors and assigns that occur in connection with this Agreement. This indemnification will survive the termination of this Agreement.`),
    sec("MODIFICATION OF AGREEMENT", `1. Any amendment or modification of this Agreement or additional obligation assumed by either Party in connection with this Agreement will only be binding if evidenced in writing signed by each Party or an authorised representative of each Party.`),
    sec("TIME OF THE ESSENCE", `1. Time is of the essence in this Agreement. No extension or variation of this Agreement will operate as a waiver of this provision.`),
    sec("ASSIGNMENT", `1. The Contractor will not voluntarily, or by operation of law, assign or otherwise transfer its obligations under this Agreement without the prior written consent of the Client.`),
    sec("ENTIRE AGREEMENT", `1. It is agreed that there is no representation, warranty, collateral agreement or condition affecting this Agreement except as expressly provided in this Agreement.`),
    sec("ENUREMENT", `1. This Agreement will enure to the benefit of and be binding on the Parties and their respective heirs, executors, administrators and permitted successors and assigns.`),
    sec("TITLES/HEADINGS", `1. Headings are inserted for the convenience of the Parties only and are not to be considered when interpreting this Agreement.`),
    sec("GENDER", `1. Words in the singular mean and include the plural and vice versa. Words in the masculine mean and include the feminine and vice versa.`),
    sec("GOVERNING LAW", `1. This Agreement will be governed by and construed in accordance with the laws of Karnataka.`),
    sec("SEVERABILITY", `1. In the event that any of the provisions of this Agreement are held to be invalid or unenforceable in whole or in part, all other provisions will nevertheless continue to be valid and enforceable with the invalid or unenforceable parts severed from the remainder of this Agreement.`),
    sec("WAIVER", `1. The waiver by either Party of a breach, default, delay or omission of any of the provisions of this Agreement by the other Party will not be construed as a waiver of any subsequent breach of the same or other provisions.`),
  ];
}

const APPICE_SERVICES = `1. The Client hereby agrees to engage the Contractor to provide the Client with the following services (the "Services"):
The Contractor will provide the below service to the Client:
- **B2B Lead Generation** - The Contractor shall deliver {{meetings}} Qualified Meetings (meeting happened) between the Client's team and decision makers at BFSI organisations in India, in a duration of {{period}}, which will be decided mutually by both parties to be labeled as "meeting happened" with the Client's Ideal Customer Profile who wishes to explore the Client's product and agree to a meeting with the Client's team.
- **Client's Website:** {{website}}
- **Job Seniority:** CMOs, Heads of Digital, Growth, Customer Engagement, Product and relevant Technology leadership, or the ICPs on which both the Parties agree prior to the commencement of this engagement.
- **Target Industry:** BFSI
  - Mid-sized banks
  - NBFCs
  - Lending companies
  - Insurers
  - Other relevant financial institutions
- **Target Companies:**
  - Account Prioritization: Companies with meaningful digital customer engagement, cross sell, retention and personalization requirements
  - Account List: Built by the Contractor on the criteria shared by the Client, and shared with the Client for approval before outreach begins
  - Geography: India
- **Inclusions:** The Contractor will provide the following as part of the Services:
  - Target account research and prioritization: researching the BFSI target account universe and prioritizing companies with meaningful digital customer engagement, cross sell, retention and personalization requirements, and sharing the account list with the Client for approval before outreach begins
  - Decision maker mapping and data: identifying multiple decision makers within each company and providing verified contact data
  - Email domains and sending infrastructure: setup, mailbox warm up and campaign management
  - LinkedIn campaigns and cold calling: run together with email as a multichannel outreach
  - Messaging: persona specific messaging and A/B testing around customer engagement, real time personalization, cross selling and retention, using relevant customer stories and product use cases
  - Multichannel follow ups and reply handling
  - Prospect qualification and appointment scheduling, including no show follow ups and rescheduling
  - Dedicated campaign management, with weekly reporting and optimization
  - Platform access: access for the Client's team to the Contractor's Thyleads platform (client portal) for managing campaigns, prospects, conversations and meeting delivery
  - Data, software and outreach infrastructure: all standard data, software and outreach infrastructure required for the campaign, with no separate technology subscription required from the Client
- **Client Inputs:** The Client will provide the following to enable the Contractor to deliver the Services:
  - Sales deck, any other USP document and competitive analysis deck
  - Case studies and relevant product use cases, including customer stories from the large banks the Client already works with
  - Information on the last 5 deal closures (mostly industry and job title) and any 5 client examples
  - Do not contact list, if any, and any priority account list
  - Timely review and approval of the target account list, messaging and launch plan
  - Names, email ids and calendar links of the Client's team members to whom the meetings will be assigned
- **Collaboration:** The Parties will collaborate over a WhatsApp group for updates on every meeting generated, and the Contractor will share a Google Sheet with details of the meetings assigned to the Client, along with relevant account information and qualification notes before each meeting. After signing of this Agreement and payment, the Contractor will give the Client's team access to its client portal for onboarding, where the Client can complete the onboarding form and share the required product information, case studies, ICP preferences and campaign inputs, and will schedule a kickoff call to finalize the account strategy and launch plan.`;

const APPICE_QUALIFIED = `For the purpose of this Agreement, a "Qualified Meeting" shall mean a live sales conversation that meets all of the following criteria:
### ICP Fit
The meeting must be held with a prospect from a BFSI organisation in India (such as a mid-sized bank, NBFC, lending company, insurer or other relevant financial institution) that matches the mutually agreed ICP and forms part of the approved target account list, or is otherwise expressly approved in writing by the Client prior to outreach.
### Relevant Buyer Role
The attendee must hold a relevant decision making or influencing role, such as CMO, Head of Digital, Growth, Customer Engagement, Product or relevant Technology leadership.
### Sales Context Acknowledgement
The prospect must have expressed interest in discussing the Client's offering, with a reasonable understanding that the call is a commercial sales conversation regarding the Client's product or service, and not a support, partnership, or recruiting discussion.
### Live Attendance
The meeting must actually take place as a live interaction (video or voice) between the prospect and the Client's sales representative. The Contractor's representative may join the start of the meeting to hand over the call to the Client's sales representative.
### Uniqueness
A meeting with a prospect organisation already counted, or already present on the Client's do not contact list, shall not count as an additional Qualified Meeting.
No-shows, cancellations, and unattended calendar invites shall not be considered Qualified Meetings and shall not be charged to the Client, who may retain the contact details of such prospects.
1. The Services will also include any other tasks which the Parties may agree on. The Contractor hereby agrees to provide such Services to the Client.`;

const QB_SERVICES = `1. The Client hereby agrees to engage the Contractor to provide the Client with the following services (the "Services"):
The Contractor will provide the below service to the Client:
- **B2B Lead Generation** - The Contractor shall deliver {{meetings}} Qualified Meetings (meeting happened) in a duration of {{period}}, which will be decided mutually by both parties to be labeled as "meeting happened" with the Client's Ideal Customer Profile who wishes to explore the Client's product and agree to a meeting with the Client's team.
- **Client's Website:** {{website}}
- **Job Seniority:** Director and above, C-level and Business Owners, or the ICPs on which both the Parties agree prior to the commencement of this engagement.
- **Target Companies:**
  - Geography: Pan India
  - Company Type: Companies with a minimum of 5 stores
- **Target Account List:** The Contractor will research and prepare a target account list based on the agreed ICP and share it with the Client for review before outreach begins. The Client may flag priority accounts, existing customers, active opportunities and companies it would prefer to exclude. Given the duration of {{months}} calendar months, the Parties will jointly prioritize the accounts with the strongest potential for meaningful conversations.
- **Inclusions:** The Contractor will provide the following as part of the Services:
  - Data building and contact list
  - Software and tools
  - LinkedIn lead generation campaigns
  - Meetings with target priority accounts
  - Face to face meetings (not always guaranteed)
  - Anti spam campaigns
  - Email campaigns and warm up
  - Content writing service and A/B testing
  - Weekly reports and review
- **Client Inputs:** The Client will provide the following to enable the Contractor to deliver the Services:
  - Sales deck, any other USP document and competitive analysis deck
  - Recorded demo or presentation video
  - Client case studies and any customer interview videos
  - Information on the last 5 deal closures (mostly industry and job title) and any 5 client examples
  - Do not contact list (including existing customers, active opportunities and companies to be excluded), if any, and any priority account list
  - Email ids and calendar links of the sales people to whom the meetings will be assigned
- **Collaboration:** The Parties will collaborate over a Slack channel (via Slack Connect) or a WhatsApp group for updates on every meeting generated, and the Contractor will share a Google Sheet with details of the meetings assigned to the Client.`;

const QB_QUALIFIED = `For the purpose of this Agreement, a "Qualified Meeting" shall mean a live sales conversation that meets all of the following criteria:
### ICP Fit
The meeting must be held with a prospect from a company with a minimum of 5 stores, in India, or otherwise expressly approved in writing by the Client prior to outreach.
### Relevant Buyer Role
The attendee must be at Director level or above, a C-level executive or a Business Owner.
### Sales Context Acknowledgement
The prospect must have given an explicit agreement to a discussion with the Client's sales representative, with a reasonable understanding that the call is a commercial sales conversation regarding the Client's product or service, and not a support, partnership, or recruiting discussion.
### Relevant Interest and Need
The prospect must have shown genuine interest in evaluating the Client's offering, along with a relevant business requirement or challenge. The prospect is not required to have an immediate plan to replace an existing solution and may be exploring alternatives. A meeting in which the prospect is merely gathering information, with no relevant need or willingness to consider a solution, shall not be counted as a Qualified Meeting.
### Live Attendance and Duration
The meeting must take place as a live interaction (video or voice) between the prospect and the Client's sales representative, and must be of not less than 30 (thirty) minutes' live duration. The Contractor's representative may join the start of the meeting to hand over the call to the Client's sales representative.
### Uniqueness
A meeting with a prospect organisation already counted, or already present on the Client's do not contact list, shall not count as an additional Qualified Meeting.
No-shows, cancellations, and unattended calendar invites shall not be considered Qualified Meetings and shall not be charged to the Client, who may retain the contact details of such prospects.
Only meetings that match the approved ICP, involve the right stakeholder, demonstrate relevant interest and actually take place shall count towards the commitment of {{meetings}} Qualified Meetings.
1. The Services will also include any other tasks which the Parties may agree on. The Contractor hereby agrees to provide such Services to the Client.`;

const BLANK_SERVICES = `1. The Client hereby agrees to engage the Contractor to provide the Client with the following services (the "Services"):
The Contractor will provide the below service to the Client:
- **B2B Lead Generation** - The Contractor shall deliver {{meetings}} Qualified Meetings (meeting happened) in a duration of {{period}}, which will be decided mutually by both parties to be labeled as "meeting happened" with the Client's Ideal Customer Profile who wishes to explore the Client's product and agree to a meeting with the Client's team.
- **Client's Website:** {{website}}
- **Job Seniority:**
- **Target Companies:**
  - Geography:
- **Inclusions:** The Contractor will provide the following as part of the Services:
  - Data building and contact list
  - Software and tools
  - Email campaigns and warm up
  - LinkedIn lead generation campaigns
  - Content writing service and A/B testing
  - Weekly reports and review
- **Client Inputs:** The Client will provide the following to enable the Contractor to deliver the Services:
  - Sales deck, any other USP document and competitive analysis deck
  - Client case studies
  - Information on the last 5 deal closures (mostly industry and job title) and any 5 client examples
  - Do not contact list, if any, and any priority account list
  - Email ids and calendar links of the sales people to whom the meetings will be assigned
- **Collaboration:** The Parties will collaborate over a WhatsApp group for updates on every meeting generated, and the Contractor will share a Google Sheet with details of the meetings assigned to the Client.`;

const BLANK_QUALIFIED = `For the purpose of this Agreement, a "Qualified Meeting" shall mean a live sales conversation that meets all of the following criteria:
### ICP Fit
The meeting must be held with a prospect that matches the mutually agreed ICP, or is otherwise expressly approved in writing by the Client prior to outreach.
### Relevant Buyer Role
The attendee must hold a relevant decision making or influencing role.
### Sales Context Acknowledgement
The prospect must have expressed interest in discussing the Client's offering, with a reasonable understanding that the call is a commercial sales conversation regarding the Client's product or service, and not a support, partnership, or recruiting discussion.
### Live Attendance
The meeting must actually take place as a live interaction (video or voice) between the prospect and the Client's sales representative. The Contractor's representative may join the start of the meeting to hand over the call to the Client's sales representative.
### Uniqueness
A meeting with a prospect organisation already counted, or already present on the Client's do not contact list, shall not count as an additional Qualified Meeting.
No-shows, cancellations, and unattended calendar invites shall not be considered Qualified Meetings and shall not be charged to the Client, who may retain the contact details of such prospects.
1. The Services will also include any other tasks which the Parties may agree on. The Contractor hereby agrees to provide such Services to the Client.`;

function base(): Omit<Contract, "client" | "sections" | "meetings" | "months" | "warmupWeeks" | "warmupIncluded" | "price" | "website"> {
  return {
    title: "GENERAL SERVICE AGREEMENT",
    date: "",
    contractor: { ...THYLEADS_PARTY },
    clientSigner: { name: "", designation: "" },
    signer: { name: "Rahul Dev", designation: "Co-Founder & Director" },
    gstPct: 18,
    extensionDays: 15,
    refundDays: 15,
  };
}

export type ContractTemplate = "standard" | "appice" | "queuebuster";

export const CONTRACT_TEMPLATES: Array<{ key: ContractTemplate; label: string; hint: string }> = [
  { key: "standard", label: "Standard (blank client)", hint: "Thyleads' standard meetings agreement with an empty scope to fill in" },
  { key: "appice", label: "Appice pilot", hint: "BFSI, 15 meetings, 3 months excluding a 2 week warm up, INR 10,000 a meeting" },
  { key: "queuebuster", label: "QueueBuster", hint: "Retail (5+ stores), 10 meetings, 2 months including warm up, INR 7,000 a meeting" },
];

export function contractFromTemplate(key: ContractTemplate): Contract {
  if (key === "appice") {
    return {
      ...base(),
      client: { name: "Semusi Technologies Private Limited", operatingAs: "Appice", gst: "07AANCS3664E1Z5", address: "55 Vaishali, Maurya Enclave, Pitampura, New Delhi - 110034" },
      meetings: 15, months: 3, warmupWeeks: 2, warmupIncluded: false, price: 10000, website: "https://appice.ai/",
      sections: [
        sec("BACKGROUND", BACKGROUND),
        sec("SERVICES PROVIDED", APPICE_SERVICES),
        sec("Qualified Meeting Definition", APPICE_QUALIFIED),
        ...standardSections("The standard data, software and outreach infrastructure required for the campaign are included in the Engagement Value, and no separate technology subscription is payable by the Client."),
      ],
    };
  }
  if (key === "queuebuster") {
    return {
      ...base(),
      client: { name: "DPD Technologies Private Limited", operatingAs: "QueueBuster", gst: "09AAICD9088L1ZS", address: "B-61, Ground Floor, Sector 67, Noida, Uttar Pradesh - 201301" },
      meetings: 10, months: 2, warmupWeeks: 2, warmupIncluded: true, price: 7000, website: "https://queuebuster.co/in-en",
      sections: [
        sec("BACKGROUND", BACKGROUND),
        sec("SERVICES PROVIDED", QB_SERVICES),
        sec("Qualified Meeting Definition", QB_QUALIFIED),
        ...standardSections(""),
      ],
    };
  }
  return {
    ...base(),
    client: { name: "", operatingAs: "", gst: "", address: "" },
    meetings: 0, months: 3, warmupWeeks: 2, warmupIncluded: false, price: 0, website: "",
    sections: [
      sec("BACKGROUND", BACKGROUND),
      sec("SERVICES PROVIDED", BLANK_SERVICES),
      sec("Qualified Meeting Definition", BLANK_QUALIFIED),
      ...standardSections(""),
    ],
  };
}

export type SourcePara = { text: string; list: number; bold: "all" | "lead" | "none"; lead?: string; center?: boolean };

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzipEntry(buf: ArrayBuffer, name: string): Promise<string | null> {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) return null;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const fname = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    if (fname === name) {
      const lnlen = dv.getUint16(off + 26, true);
      const lelen = dv.getUint16(off + 28, true);
      const start = off + 30 + lnlen + lelen;
      const raw = u8.subarray(start, start + csize);
      const out = method === 0 ? raw : await inflateRaw(raw);
      return dec.decode(out);
    }
    p += 46 + nlen + elen + clen;
  }
  return null;
}

function xmlText(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

export async function docxParagraphs(buf: ArrayBuffer): Promise<SourcePara[]> {
  const xml = await unzipEntry(buf, "word/document.xml");
  if (!xml) throw new Error("That file isn't a readable Word document.");
  const body = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
  const paras = body.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
  const out: SourcePara[] = [];
  for (const p of paras) {
    const runs = p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || [];
    let text = "";
    let lead = "";
    let leadDone = false;
    let anyPlain = false;
    let anyBold = false;
    for (const r of runs) {
      const rpr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(r)?.[1] || "";
      const bold = /<w:b\/>|<w:b w:val="(1|true|on)"\/>/.test(rpr);
      let t = "";
      const re = /<w:t[^>]*>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(r))) t += m[1] !== undefined ? xmlText(m[1]) : m[0] === "<w:tab/>" ? "\t" : " ";
      if (!t) continue;
      text += t;
      if (t.trim()) {
        if (bold) anyBold = true; else anyPlain = true;
      }
      if (!leadDone) {
        if (bold) lead += t;
        else if (t.trim()) leadDone = true;
        else lead += t;
      }
    }
    const numPr = /<w:numPr>[\s\S]*?<w:ilvl w:val="(\d)"\/>/.exec(p);
    const listStyle = /<w:pStyle w:val="List/.test(p);
    const list = numPr ? Number(numPr[1]) + 1 : listStyle ? 1 : 0;
    const center = /<w:jc w:val="center"\/>/.test(p);
    const bold: SourcePara["bold"] = anyBold && !anyPlain ? "all" : anyBold && lead.trim() ? "lead" : "none";
    out.push({ text: text.replace(/ /g, " "), list, bold, lead: bold === "lead" ? lead : undefined, center });
  }
  return out;
}

export function textParagraphs(text: string): SourcePara[] {
  return text.replace(/\r/g, "").split("\n").map((line) => {
    const m = /^(\s*)([•\-*–·▪◦o])\s+(.*)$/.exec(line);
    if (m) {
      const indent = m[1].replace(/\t/g, "    ").length;
      return { text: m[3], list: indent >= 2 || m[2] === "◦" || m[2] === "o" || m[2] === "▪" ? 2 : 1, bold: "none" as const };
    }
    return { text: line.trim(), list: 0, bold: "none" as const };
  });
}

function isHeading(p: SourcePara): boolean {
  const t = p.text.trim();
  if (!t || p.list || t.length > 60) return false;
  if (/^\d+\./.test(t) || /^[A-Z]\.\s?\S/.test(t)) return false;
  if (/[.:;,]$/.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, "");
  const upper = letters.length > 2 && letters === letters.toUpperCase();
  return upper || (p.bold === "all" && t.split(/\s+/).length <= 6);
}

function lineFor(p: SourcePara, next: SourcePara | undefined): string {
  let t = p.text.replace(/\t/g, " ").replace(/\s{2,}/g, " ").trim();
  const num = /^(\d+)\.\s*(.+)$/.exec(t);
  if (!p.list && num) return `1. ${num[2]}`;
  const let_ = /^([A-Z]{1,3})\.\s*(.+)$/.exec(t);
  if (!p.list && let_ && /^[A-Z]/.test(let_[2])) return `${let_[1]}. ${let_[2]}`;
  if (p.list) {
    if (p.bold === "all" && !/:/.test(t) && t.length <= 60 && next && !next.list) return `### ${t}`;
    if (p.bold === "all" && /:/.test(t)) {
      const i = t.indexOf(":");
      t = `**${t.slice(0, i + 1)}**${t.slice(i + 1)}`;
    } else if (p.bold === "lead" && p.lead) {
      const lead = p.lead.trim();
      if (t.startsWith(lead)) t = `**${lead}**${t.slice(lead.length)}`;
    }
    return `${p.list >= 2 ? "  - " : "- "}${t}`;
  }
  if (p.bold === "lead" && p.lead) {
    const lead = p.lead.trim();
    if (t.startsWith(lead)) t = `**${lead}**${t.slice(lead.length)}`;
  }
  return t;
}

function parseParty(lines: string[]): ContractParty {
  const party: ContractParty = { name: "", operatingAs: "", gst: "", address: "" };
  const addr: string[] = [];
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || /^\(the\s+"?.+"?\)$/i.test(l) || /^\(the\s+[“"]/.test(l)) continue;
    const gst = /GST(?:IN)?\s*[:\-]?\s*([0-9A-Z]{15})/i.exec(l);
    if (gst) { party.gst = gst[1].toUpperCase(); continue; }
    if (!party.name) {
      const op = /^(.*?)\s*\((?:operating|trading)\s+as\s+(.+?)\)\s*$/i.exec(l);
      party.name = titleCase(op ? op[1] : l);
      if (op) party.operatingAs = op[2].trim();
      continue;
    }
    addr.push(l.replace(/\.$/, ""));
  }
  party.address = addr.join(", ");
  return party;
}

const SMALL = new Set(["of", "and", "the", "for", "pvt", "ltd", "inc", "llc", "co"]);

function titleCase(s: string): string {
  const t = s.trim();
  if (t !== t.toUpperCase()) return t;
  return t.split(/(\s+)/).map((w) => {
    if (!/[A-Z]/.test(w)) return w;
    const lower = w.toLowerCase();
    if (w.replace(/[^A-Z]/g, "").length <= 3 && !SMALL.has(lower.replace(/[^a-z]/g, ""))) return w;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }).join("");
}

function toNum(s: string): number {
  return Number(s.replace(/[^\d]/g, "")) || 0;
}

export function contractFromSource(paras: SourcePara[]): { contract: Contract; notes: string[] } {
  const notes: string[] = [];
  const c = contractFromTemplate("standard");
  c.sections = [];
  const items = paras.filter((p) => p.text.trim());
  const idx = (re: RegExp, from = 0) => items.findIndex((p, i) => i >= from && re.test(p.text.trim()));

  const titleAt = idx(/AGREEMENT|CONTRACT/i);
  if (titleAt >= 0 && titleAt < 4 && items[titleAt].text.trim().length < 80) c.title = items[titleAt].text.trim().toUpperCase();

  const dated = items.find((p) => /is dated this/i.test(p.text));
  const dm = dated && /dated this\s+(\d{1,2})\w*\s+day of\s+([A-Za-z]+),?\s+(\d{4})/i.exec(dated.text);
  if (dm) {
    const mi = MONTHS.findIndex((m) => m.toLowerCase() === dm[2].toLowerCase());
    if (mi >= 0) c.date = `${dm[3]}-${String(mi + 1).padStart(2, "0")}-${String(Number(dm[1])).padStart(2, "0")}`;
  }

  let bodyStart = idx(/^(BACKGROUND|RECITALS|WHEREAS)\b/i);
  const clientAt = idx(/^CLIENT\s*:?$/i);
  const contractorAt = idx(/^(CONTRACTOR|SERVICE PROVIDER|VENDOR)\s*:?$/i);
  if (clientAt >= 0 && contractorAt > clientAt) {
    c.client = parseParty(items.slice(clientAt + 1, contractorAt).map((p) => p.text));
    const end = bodyStart > contractorAt ? bodyStart : Math.min(items.length, contractorAt + 6);
    const parsed = parseParty(items.slice(contractorAt + 1, end).map((p) => p.text));
    if (/thyleads/i.test(parsed.name)) {
      c.contractor = { ...THYLEADS_PARTY, gst: parsed.gst || THYLEADS_PARTY.gst };
    } else if (parsed.name) {
      c.contractor = parsed;
    }
  } else {
    notes.push("Couldn't find the CLIENT / CONTRACTOR blocks, so fill in the parties on the left.");
  }
  if (bodyStart < 0) bodyStart = Math.max(contractorAt + 1, 0);

  let bodyEnd = items.length;
  for (let i = items.length - 1; i > bodyStart; i--) {
    if (/^CLIENT\s*:?$/i.test(items[i].text.trim()) || /^IN WITNESS WHEREOF/i.test(items[i].text.trim())) { bodyEnd = i; break; }
  }
  const sig = items.slice(bodyEnd);
  const contractorSig = sig.findIndex((p) => /^(CONTRACTOR|SERVICE PROVIDER|VENDOR)\s*:?$/i.test(p.text.trim()));
  const pick = (list: SourcePara[], re: RegExp) => {
    const hit = list.find((p) => re.test(p.text));
    const v = hit ? hit.text.replace(re, "").replace(/_+/g, "").trim() : "";
    return v;
  };
  if (contractorSig >= 0) {
    const cl = sig.slice(0, contractorSig);
    const co = sig.slice(contractorSig);
    c.clientSigner = { name: pick(cl, /^\s*Name\s*:\s*/i), designation: pick(cl, /^\s*Designation\s*:\s*/i) };
    const n = pick(co, /^\s*Name\s*:\s*/i);
    const d = pick(co, /^\s*Designation\s*:\s*/i);
    if (n) c.signer = { name: n, designation: d || c.signer.designation };
  }

  const body = items.slice(bodyStart, bodyEnd);
  let current: ContractSection | null = null;
  const lines: string[] = [];
  const flush = () => {
    if (current) { current.body = lines.join("\n"); c.sections.push(current); }
    lines.length = 0;
  };
  body.forEach((p, i) => {
    if (isHeading(p)) {
      flush();
      current = { id: sectionId(), heading: p.text.trim(), body: "" };
      return;
    }
    if (!current) current = { id: sectionId(), heading: "", body: "" };
    lines.push(lineFor(p, body[i + 1]));
  });
  flush();

  const all = c.sections.map((s) => s.body).join("\n");
  const meet = /deliver\s+(\d+)\s+/i.exec(all) || /total of\s+(\d+)\s+/i.exec(all);
  if (meet) c.meetings = Number(meet[1]);
  const months = /duration of\s+(\d+)\s+calendar months?/i.exec(all);
  if (months) c.months = Number(months[1]);
  const warm = /(including|excluding) the initial warm[ -]?up period of\s+(\d+)\s+weeks?/i.exec(all);
  if (warm) { c.warmupIncluded = warm[1].toLowerCase() === "including"; c.warmupWeeks = Number(warm[2]); } else { c.warmupWeeks = 0; }
  const price = /INR\s*([\d,]+)\s*(?:\/-)?\s*plus\s*(\d+)%\s*GST\s*per/i.exec(all);
  if (price) { c.price = toNum(price[1]); c.gstPct = Number(price[2]); }
  const site = /Website:\**\s*(\S+)/i.exec(all);
  if (site) c.website = site[1];
  const ext = /extend its outreach by up to[^(]*\((\d+)\)/i.exec(all);
  if (ext) c.extensionDays = Number(ext[1]);
  const ref = /within[^(]*\((\d+)\)\s*days/i.exec(all);
  if (ref) c.refundDays = Number(ref[1]);

  const { fee, withGst } = feeTotals(c);
  const feeStr = inr(fee);
  const withStr = inr(withGst);
  for (const s of c.sections) {
    let b = s.body;
    if (warm && months) b = b.replace(new RegExp(`${months[1]}\\s+calendar months?\\s*[,(]?\\s*(?:including|excluding) the initial warm[ -]?up period of\\s+${warm[2]}\\s+weeks?\\)?`, "gi"), "{{period}}");
    else if (months) b = b.replace(new RegExp(`${months[1]}\\s+calendar months?`, "gi"), "{{period}}");
    if (price) b = b.replace(/INR\s*[\d,]+\s*(?:\/-)?\s*plus\s*\d+%\s*GST\s*per/gi, "INR {{price}} plus {{gst}}% GST per");
    if (fee > 0) {
      b = b.replace(new RegExp(`INR\\s*${withStr.replace(/,/g, ",?")}(?:\\/-)?`, "g"), "{{feeWithGst}}");
      b = b.replace(new RegExp(`INR\\s*${feeStr.replace(/,/g, ",?")}(?:\\/-)?`, "g"), "{{fee}}");
      b = b.replace(/\(\+\s*\d+%\s*GST\)/g, "(+{{gst}}% GST)").replace(/plus\s+\d+%\s*GST\s*\(/g, "plus {{gst}}% GST (");
    }
    if (price) b = b.replace(/at INR\s*[\d,]+\s*plus applicable GST/gi, "at INR {{price}} plus applicable GST");
    if (meet) {
      const n = meet[1];
      b = b.replace(new RegExp(`(deliver|total of|the|commitment of|short of the)\\s+${n}\\s+(Sales\\s+)?(Qualified|Appointments|Meetings)`, "gi"), (_m, a: string, _s: string, q: string) => `${a} {{meetings}} ${q}`);
    }
    if (site) b = b.replace(site[1], "{{website}}");
    if (ext) b = b.replace(/extend its outreach by up to\s+[a-z\s-]*\(\d+\)/i, "extend its outreach by up to {{extensionDays}}");
    if (ref) b = b.replace(/within\s+[a-z\s-]*\(\d+\)\s*days/i, "within {{refundDays}} days");
    if (c.client.name) {
      b = b.split("\n").map((l) => {
        const m = /^([IVX]+)\.\s+(.*)$/.exec(l);
        if (!m) return l;
        if (c.client.gst && l.includes(c.client.gst)) return `${m[1]}. {{clientLine}}`;
        if (c.contractor.gst && l.includes(c.contractor.gst)) return `${m[1]}. {{contractorLine}}`;
        return l;
      }).join("\n");
    }
    s.body = b;
  }

  if (!c.sections.length) notes.push("No sections were recognised. The whole text was placed in one section to edit.");
  if (!meet) notes.push("Couldn't find how many meetings are delivered. Set it on the left.");
  if (!price) notes.push("Couldn't find the price per meeting. Set it on the left.");
  if (/Shortfall/i.test(all) && !/^SHORTFALL$/im.test(c.sections.map((s) => s.heading).join("\n"))) {
    notes.push("The text refers to a \"Shortfall\" clause that isn't in the document. Check the PAYMENT section.");
  }
  return { contract: c, notes };
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function runs(segs: Segment[], baseBold = false): string {
  return segs.map((s) => {
    const b = baseBold || s.bold ? "<w:b/>" : "";
    const hl = s.ph ? "<w:highlight w:val=\"yellow\"/>" : "";
    const text = s.ph ? `[${s.text}]` : s.text;
    return `<w:r><w:rPr>${b}${hl}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  }).join("");
}

function para(inner: string, opts: { jc?: string; ind?: number; hanging?: number; before?: number; after?: number; keep?: boolean } = {}): string {
  const ppr = [
    opts.keep ? "<w:keepNext/>" : "",
    `<w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 120}" w:line="276" w:lineRule="auto"/>`,
    opts.ind || opts.hanging ? `<w:ind w:left="${opts.ind || 0}"${opts.hanging ? ` w:hanging="${opts.hanging}"` : ""}/>` : "",
    opts.jc ? `<w:jc w:val="${opts.jc}"/>` : "",
  ].join("");
  return `<w:p><w:pPr>${ppr}</w:pPr>${inner}</w:p>`;
}

function tr(text: string, bold = false): string {
  return runs([{ text, bold }]);
}

function brand(text: string): string {
  return `<w:r><w:rPr><w:b/><w:color w:val="6800FF"/><w:spacing w:val="20"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function table(cells: string[], keepTogether = false): string {
  const border = '<w:top w:val="single" w:sz="6" w:color="CDBDF5"/><w:left w:val="single" w:sz="6" w:color="CDBDF5"/><w:bottom w:val="single" w:sz="6" w:color="CDBDF5"/><w:right w:val="single" w:sz="6" w:color="CDBDF5"/><w:insideH w:val="single" w:sz="6" w:color="CDBDF5"/><w:insideV w:val="single" w:sz="6" w:color="CDBDF5"/>';
  const w = Math.floor(9306 / cells.length);
  const row = cells.map((x) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="FBF9FF"/><w:tcMar><w:left w:w="200" w:type="dxa"/><w:right w:w="200" w:type="dxa"/></w:tcMar></w:tcPr>${x || "<w:p/>"}</w:tc>`).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="9306" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${cells.map(() => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid><w:tr>${keepTogether ? "<w:trPr><w:cantSplit/></w:trPr>" : ""}${row}</w:tr></w:tbl>`;
}

export function contractDocumentXml(c: Contract): string {
  const v = placeholderValues(c);
  const P: string[] = [];
  const dl = datedLine(c);
  P.push(para(tr(c.title, true), { jc: "center", after: 240 }));
  P.push(para(runs([{ text: `THIS ${c.title} (the "Agreement") is dated this `, bold: true }, { text: dl.day || "[__]", bold: true }, { text: ` day of ${dl.rest}.`, bold: true }]), { jc: "both", after: 240 }));
  const partyCell = (label: string, p: ContractParty, role: string) => [
    para(brand(label), { jc: "center", before: 120, after: 80 }),
    para(tr(p.name.toUpperCase() || "[NAME]", true), { jc: "center", after: 0 }),
    p.operatingAs ? para(tr(`(operating as ${p.operatingAs})`, true), { jc: "center", after: 0 }) : "",
    para(tr(p.gst ? `(GST: ${p.gst})` : "(GST: [__])", true), { jc: "center", before: 60, after: 60 }),
    para(tr(p.address || "[Address]"), { jc: "center", after: 80 }),
    para(tr(`(the "${role}")`, true), { jc: "center", after: 120 }),
  ].join("");
  P.push(table([partyCell("CLIENT", c.client, "Client"), partyCell("CONTRACTOR", c.contractor, "Contractor")]));
  P.push(para("", { after: 120 }));
  let n = 0;
  for (const s of c.sections) {
    if (s.heading.trim()) P.push(para(tr(s.heading.trim(), true), { before: 200, after: 80, keep: true }));
    const { blocks, next } = parseBody(s.body, n);
    n = next;
    for (const b of blocks) {
      const sg = segments(b.text, v);
      if (b.t === "num") P.push(para(tr(`${b.n}.\t`) + runs(sg), { jc: "both", ind: 360, hanging: 360 }));
      else if (b.t === "letter") P.push(para(tr(`${b.mark}.\t`) + runs(sg), { jc: "both", ind: 360, hanging: 360 }));
      else if (b.t === "li") P.push(para(tr(b.level ? "◦\t" : "•\t") + runs(sg), { jc: "both", ind: b.level ? 1440 : 1080, hanging: 360, after: 60 }));
      else if (b.t === "sub") P.push(para(tr("•\t", true) + runs(sg, true), { ind: 1080, hanging: 360, after: 40, keep: true }));
      else P.push(para(runs(sg), { jc: "both", ind: 360 }));
    }
  }
  const sigCell = (label: string, p: ContractParty, sg: ContractSigner) => [
    para(brand(label), { before: 120, after: 60, keep: true }),
    para(tr(p.name.toUpperCase() || "____________________", true), { after: 0, keep: true }),
    p.operatingAs ? para(tr(`(operating as ${p.operatingAs})`, true), { after: 0, keep: true }) : "",
    p.gst ? para(tr(`(GST: ${p.gst})`, true), { after: 0, keep: true }) : "",
    para(tr("Authorized Signatory:"), { before: 160, after: 720, keep: true }),
    para(tr("____________________"), { after: 0, keep: true }),
    para(tr(`Name: ${sg.name || "____________________"}`), { after: 0, keep: true }),
    para(tr(`Designation: ${sg.designation || "____________________"}`), { after: 0, keep: true }),
    para(tr("Date: ____________________"), { after: 120 }),
  ].join("");
  P.push(para(runs([{ text: "IN WITNESS WHEREOF", bold: true }, { text: " the Parties have executed this Agreement through their authorised signatories on the date first written above." }]), { jc: "both", before: 360, after: 160, keep: true }));
  P.push(table([sigCell("CLIENT", c.client, c.clientSigner), sigCell("CONTRACTOR", c.contractor, c.signer)], true));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${P.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipStore(files: Array<{ name: string; data: string }>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.data);
    const crc = crc32(data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lh.set(name, 30);
    locals.push(lh, data);
    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    centrals.push(ch);
    offset += lh.length + data.length;
  }
  const csize = centrals.reduce((s, x) => s + x.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, csize, true);
  ev.setUint32(16, offset, true);
  const total = offset + csize + 22;
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, p); p += part.length; }
  return out;
}

export function contractDocx(c: Contract): Blob {
  const bytes = zipStore([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "word/document.xml", data: contractDocumentXml(c) },
    { name: "word/styles.xml", data: STYLES },
  ]);
  return new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

export function contractFileName(c: Contract): string {
  const who = (c.client.operatingAs || c.client.name).trim();
  return who ? `${who} X Thyleads - Service Agreement` : "Thyleads Service Agreement";
}
