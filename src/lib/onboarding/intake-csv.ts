import type { IntakeAnswers } from "@/components/onboarding/intake-form";

/**
 * The onboarding form as a spreadsheet.
 *
 * Written to be read by a person deciding what to search for, not to be parsed back in —
 * so it carries the question a client was actually asked rather than the field name, keeps
 * the form's own section order, and flattens the repeating blocks (customers, deals,
 * competitors) into one row each instead of a column per index.
 *
 * Unanswered questions are kept, not dropped. On a half-filled form the gaps are the most
 * useful thing on the page: they are what to go back and ask for.
 */

type Field = { key: keyof IntakeAnswers; label: string };
type Section = { title: string; fields: Field[] };

/** The form's own order, so the CSV reads like the thing the client filled in. */
export const INTAKE_SECTIONS: Section[] = [
  {
    title: "A · Company & product",
    fields: [
      { key: "companyWebsite", label: "Company website" },
      { key: "productSegment", label: "Product segment" },
      { key: "productSegmentOther", label: "Product segment — other" },
      { key: "companyStage", label: "Company stage" },
      { key: "geoSplit", label: "Geography split" },
      { key: "yourName", label: "Contact name" },
      { key: "yourRole", label: "Contact role" },
      { key: "yourEmail", label: "Contact email" },
      { key: "yourPhone", label: "Contact phone" },
      { key: "productDescription", label: "What the product does" },
      { key: "usps", label: "USPs" },
      { key: "directCompetitors", label: "Direct competitors" },
      { key: "indirectCompetitors", label: "Indirect competitors" },
      { key: "reasonsBuyersChoose", label: "Why buyers choose them" },
      { key: "commonObjections", label: "Common objections" },
    ],
  },
  {
    title: "B · Customers & deals",
    fields: [
      { key: "activeCustomers", label: "Active customers" },
      { key: "champions", label: "Champions" },
      { key: "deals", label: "Recent deals" },
      { key: "antiIcp", label: "Anti-ICP (who never buys)" },
      { key: "fastestDealDays", label: "Fastest deal (days)" },
      { key: "typicalDealDays", label: "Typical deal (days)" },
      { key: "longestDealDays", label: "Longest deal (days)" },
      { key: "smallestAcv", label: "Smallest ACV" },
      { key: "medianAcv", label: "Median ACV" },
      { key: "largestAcv", label: "Largest ACV" },
    ],
  },
  {
    title: "C · ICP & targeting",
    fields: [
      { key: "primaryIndustries", label: "Primary industries" },
      { key: "secondaryIndustries", label: "Secondary industries" },
      { key: "neverIndustries", label: "Never these industries" },
      { key: "sweetSpotMin", label: "Sweet spot — min size" },
      { key: "sweetSpotMax", label: "Sweet spot — max size" },
      { key: "acceptableMin", label: "Acceptable — min size" },
      { key: "acceptableMax", label: "Acceptable — max size" },
      { key: "tooSmallUnder", label: "Too small under" },
      { key: "tooLargeOver", label: "Too large over" },
      { key: "championPersonaTitles", label: "Champion — job titles" },
      { key: "championPersonaWhy", label: "Champion — why they care" },
      { key: "championPersonaKpis", label: "Champion — KPIs" },
      { key: "economicBuyerTitles", label: "Economic buyer — titles" },
      { key: "economicBuyerBlockers", label: "Economic buyer — blockers" },
      { key: "technicalBuyerTitles", label: "Technical buyer — titles" },
      { key: "technicalBuyerVeto", label: "Technical buyer — veto reasons" },
      { key: "painPoints", label: "Pain points" },
      { key: "strongTriggers", label: "Strong buying triggers" },
      { key: "strongTriggersOther", label: "Strong triggers — other" },
      { key: "strongTriggersCompetitor", label: "Strong triggers — competitor" },
      { key: "moderateTriggers", label: "Moderate buying triggers" },
      { key: "moderateTriggersOther", label: "Moderate triggers — other" },
      { key: "customerPhrases", label: "Words customers use" },
      { key: "complianceTriggers", label: "Compliance triggers" },
      { key: "buyerMediaSources", label: "What buyers read / follow" },
      { key: "inboundConvertorPattern", label: "Inbound that converts" },
      { key: "inboundGhostPattern", label: "Inbound that ghosts" },
      { key: "targetCompetitors", label: "Competitors to target customers of" },
      { key: "hasApollo", label: "Has Apollo" },
      { key: "apolloSeats", label: "Apollo seats" },
      { key: "hasLinkedInSalesNav", label: "Has LinkedIn Sales Navigator" },
      { key: "hasSmartlead", label: "Has sending tool" },
      { key: "crm", label: "CRM" },
      { key: "outreachTool", label: "Outreach tool" },
      { key: "otherTools", label: "Other tools" },
      { key: "bestSubjectLines", label: "Best subject lines" },
    ],
  },
  {
    title: "D · Targets & team",
    fields: [
      { key: "meetingTarget", label: "Meeting target" },
      { key: "meetingHandlers", label: "Who takes the meetings" },
      { key: "podLead", label: "Pod lead" },
      { key: "sdrs", label: "SDRs" },
      { key: "senderDomains", label: "Sending domains" },
      { key: "senderMailboxes", label: "Sending mailboxes" },
      { key: "domainAge", label: "Domain age" },
    ],
  },
  {
    title: "E · Documents provided",
    fields: [
      { key: "docsSalesDeck", label: "Sales deck" },
      { key: "docsCaseStudies", label: "Case studies" },
      { key: "docsTestimonials", label: "Testimonials" },
      { key: "docsCompetitorAnalysis", label: "Competitor analysis" },
      { key: "docsPastMeetings", label: "Past meetings" },
      { key: "docsActiveCustomers", label: "Active customer list" },
      { key: "docsDnc", label: "DNC list" },
      { key: "docsDemoRecording", label: "Demo recording" },
    ],
  },
  {
    title: "F · Sign-off",
    fields: [
      { key: "signoffAllCritical", label: "All critical fields complete" },
      { key: "signoffCustomers", label: "Customers confirmed" },
      { key: "signoffDeals", label: "Deals confirmed" },
      { key: "signoffAntiIcp", label: "Anti-ICP confirmed" },
      { key: "signoffDocs", label: "Documents confirmed" },
      { key: "signoffName", label: "Signed off by" },
      { key: "signoffDate", label: "Signed off on" },
      { key: "podLeadApproval", label: "Pod lead approval" },
    ],
  },
];

/**
 * One answer, as a person would write it.
 *
 * The repeating blocks are objects — a customer has a name and a website, a "never"
 * industry has a name and a reason — and joining those raw prints [object Object], which
 * has reached a user twice in this codebase already.
 */
function renderAnswer(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value.trim();

  if (Array.isArray(value)) {
    return value
      .map((v) => renderAnswer(v))
      .filter(Boolean)
      .join(" | ");
  }

  if (typeof value === "object") {
    // Label the parts so a row stays readable once several are joined together.
    const parts = Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => {
        const text = renderAnswer(v);
        if (!text) return "";
        const label = k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
        return `${label}: ${text}`;
      })
      .filter(Boolean);
    return parts.join("; ");
  }

  return String(value);
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The whole form as CSV: section, question, answer, and whether it was answered. */
export function intakeToCsv(answers: Partial<IntakeAnswers>, clientName: string): string {
  const rows: string[][] = [["Section", "Question", "Answer", "Answered"]];
  for (const section of INTAKE_SECTIONS) {
    for (const field of section.fields) {
      const raw = (answers as Record<string, unknown>)[field.key as string];
      const text = renderAnswer(raw);
      // An unticked checkbox reads as "No", which is an answer to look at but not one
      // anybody gave — counting it as answered makes an untouched form look two-thirds
      // complete, which is the opposite of what this column is for.
      const answered = typeof raw === "boolean" ? raw : Boolean(text);
      rows.push([section.title, field.label, text, answered ? "yes" : "no"]);
    }
  }
  const answered = rows.slice(1).filter((r) => r[3] === "yes").length;
  const total = rows.length - 1;
  // A header line the researcher sees first: a form that is a third filled is a different
  // document from one that is complete, and the difference should not need counting.
  const preamble = [
    ["Onboarding form", clientName, `${answered} of ${total} answered`, ""],
    ["", "", "", ""],
  ];
  return [...preamble, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}
