import type { Audience } from "@/lib/support/core";
import { CREDIT_PACKS, CREDIT_RATES, CREDIT_RULES_TEXT, FREE_PLAN, PAID_TIERS, PREVIEW_COMPANIES } from "@/lib/enterprise/pricing";

export type Place = { label: string; href: string; what: string };

const HEAD: Place[] = [
  { label: "Command Center", href: "/", what: "Team-wide dashboard: meetings booked, pipeline, replies and SDR performance over a date range." },
  { label: "Team", href: "/team", what: "Every SDR and AE, their targets, regions and activity. Invite or manage members from Team Settings." },
  { label: "Meetings", href: "/meetings", what: "All meetings booked by your SDRs, with status, AE and notes." },
  { label: "Inbox", href: "/inbox", what: "Replies from every campaign across email and LinkedIn, with categories like Interested or Not Interested." },
  { label: "Inbound", href: "/inbound", what: "Website forms and webhooks. Leads are looked up, qualified against a profile and assigned to the SDR for their region." },
  { label: "Data Building", href: "/data-building/build", what: "Build lists: upload a companies or people sheet to enrich it, or generate new companies and people from a Target Profile. Tabs: Build, Lists, Exclusions, Company Profile. Companies load without scores; press Score companies at the bottom to score them against the selected Company Profile and see the best first." },
  { label: "Data Building > Discover", href: "/data-building/discover", what: "Every company and person found. Net New shows what your latest build found. Filter by list, Target Profile, industry, location; export or add to the Target List." },
  { label: "Data Building > Lists", href: "/data-building/lists", what: "Every saved list in one place, with all companies and people by default. Pick one or more lists in the dropdown and switch between Companies and People. With one list picked, rename, favourite, export or delete it with the buttons below the dropdown. Select companies to find people or signals, or to remove them from the list." },
  { label: "Create a new list", href: "/data-building/build?mode=start", what: "Enrich an uploaded company or people list (Enrich existing data), or create a new list from scratch by telling Harvin who to target." },
  { label: "Data Building > Exclusions", href: "/data-building/exclusions", what: "Customers, Active Opportunities, DNC, Competitors, Rejected and Custom Rules. Excluded companies never appear in lists." },
  { label: "Data Building > Customer Profile", href: "/data-building/company-profile", what: "What your company does, deals won and lost, the people you target and which titles reply most, current clients and Do Not Contact. Used by every list Harvin builds." },
  { label: "Target List", href: "/active-tal", what: "The companies your SDR team is actively working, with Companies and People tabs, fit scores and owners." },
  { label: "Campaigns", href: "/campaigns", what: "Email and LinkedIn campaigns: create, launch, pause and see results." },
  { label: "Templates", href: "/templates", what: "Email templates and sequences shared with the team." },
  { label: "Dialer", href: "/dialer", what: "Call people from the browser, see call logs and outcomes." },
  { label: "Mailboxes", href: "/mailboxes", what: "Sending mailboxes and their health." },
  { label: "Leaderboard", href: "/leaderboard", what: "SDR rankings for meetings and activity." },
  { label: "Team Settings", href: "/members", what: "Invite and manage SDRs and AEs, roles and access." },
  { label: "Account & Billing (sidebar)", href: "/billing", what: "Your plan, credits, seats and payment history. Choose or cancel a plan and buy extra credits." },
];

const SDR: Place[] = [
  { label: "Home", href: "/", what: "Your day: tasks, meetings, replies and targets." },
  { label: "Inbox", href: "/inbox", what: "Replies to your campaigns on email and LinkedIn." },
  { label: "Meetings", href: "/meetings", what: "Meetings you booked." },
  { label: "Data Building", href: "/data-building/build", what: "Discover companies and people, enrich sheets and build new lists." },
  { label: "Target List", href: "/active-tal", what: "Companies assigned to you to work, and the people at each." },
  { label: "Intelligence", href: "/signals", what: "Buying signals and news for your companies." },
  { label: "Tasks", href: "/tasks", what: "Your follow-ups and to-dos." },
  { label: "Campaigns", href: "/campaigns", what: "Your email and LinkedIn campaigns." },
  { label: "Dialer", href: "/dialer", what: "Call people from the browser." },
  { label: "Templates", href: "/templates", what: "Email templates." },
  { label: "Mailboxes", href: "/mailboxes", what: "Your sending mailboxes." },
  { label: "Performance", href: "/performance", what: "Your numbers against target." },
  { label: "Leaderboard", href: "/leaderboard", what: "How you rank against the team." },
];

const AE: Place[] = [
  { label: "My Calendar", href: "/ae", what: "Your calendar with booked meetings. Connect Google Calendar here." },
  { label: "Inbox", href: "/ae/inbox", what: "Conversations with prospects." },
  { label: "Meetings", href: "/ae/meetings", what: "Meetings booked for you by SDRs, with context and notes." },
  { label: "Opportunities", href: "/ae/opportunities", what: "Your pipeline by stage." },
  { label: "Tasks", href: "/ae/tasks", what: "Your follow-ups." },
  { label: "SDR Workspaces", href: "/ae/workspaces", what: "The SDRs you work with." },
  { label: "Dialer", href: "/ae/dialer", what: "Call from the browser." },
  { label: "Performance", href: "/ae/performance", what: "Your results." },
  { label: "Feedback", href: "/ae/feedback", what: "Give feedback on meetings SDRs booked." },
];

const CLIENT: Place[] = [
  { label: "Meeting Details", href: "portal:meetings", what: "Every meeting booked for you, with status and notes." },
  { label: "Email Campaign", href: "portal:campaigns", what: "Your email campaigns and their results." },
  { label: "LinkedIn", href: "portal:linkedin-campaigns", what: "Your LinkedIn campaigns." },
  { label: "Inbox", href: "portal:inbox", what: "Replies from prospects." },
  { label: "Verified Database", href: "portal:accounts", what: "Verified companies and people ready for campaigns." },
  { label: "Data Building", href: "portal:leads", what: "Companies and people being built for you." },
  { label: "Account Intelligence", href: "portal:intelligence", what: "Signals and research on your target companies." },
  { label: "Templates", href: "portal:templates", what: "Email templates." },
  { label: "Reports", href: "portal:reports", what: "Campaign and meeting reports." },
  { label: "Mailboxes", href: "portal:mailboxes", what: "Sending mailboxes." },
  { label: "Onboarding", href: "portal:onboarding", what: "Your onboarding form." },
  { label: "Settings", href: "portal:settings", what: "Your account settings." },
];

export function placesFor(a: Audience): Place[] {
  return a === "head" ? HEAD : a === "sdr" ? SDR : a === "ae" ? AE : CLIENT;
}

export const FACTS = `
- Credits: one shared balance for the whole team. ${CREDIT_RULES_TEXT.join(" ")} Data you already bought can be reused and re-exported free. Calling (the dialer) is billed separately from credits.
- Creating a list from scratch finds companies that match the Target Profile, and scores each one. There is no limit on how many companies a list can have, and building it from filters is free; look-alike lists use credits. Lists from the same Target Profile never repeat companies. If a list stops before it finishes it is saved as a Draft; pick it under Lists and click Resume.
- Builds run in the background; you can leave the page. Results appear in Data Building > Lists.
- Job titles are searched in rank order. If a company has nobody with a title, Harvin finds the closest person who handles that job (e.g. a CTO or VP Engineering for Head of Technology).
- "Not scored" means no fit score yet; "Not available" means Harvin found nothing for that field.
- Exclusions apply to every build and to Discover.
- Signals (Growth plan and above): on a company (Target List Signals column, or the company page) click Monitor to track hiring, layoff, M&A, funding and expansion news. Harvin checks it every day. It costs ${CREDIT_RATES.signalMonitorMonth} credits per company per month however many signals are found, renews on the 1st, and can be stopped any time; signals already found stay visible after stopping. If the team runs out of credits at renewal, monitoring pauses.
- Email and phone reveals search Harvin's own database first, then verified sources, then a deep search. A reveal can show 'Searching deeper' for up to a few minutes; you're only charged if it's found.
- To find people for one company that a build missed, open the build, tick the company and click Find people.
- To get LinkedIn details (headline, past company, education, job change) for an older build, open it and click Get LinkedIn details.
- Calls with the Harvin team are requested by raising a ticket (Request a call). The team emails a meeting link to the user's login email and posts it on the ticket.
- CRM sync (Growth plan and above): connect HubSpot or Salesforce in Integrations (admin menu, /integrations; only a workspace admin can connect). It works both ways about every 10 minutes. Companies and people come in as a list, customers and open deals are left out of new searches, and lists go to the CRM with the Send to CRM button under Data Building > Lists. Existing CRM records are matched, not duplicated, and values already in the CRM are kept unless an admin turns on Replace existing CRM values.
- Plans: Free (${FREE_PLAN.credits} credits once, ${PREVIEW_COMPANIES} companies previewed per search, emails and phone numbers locked, 1 seat, no export); ${PAID_TIERS.map((t) => `${t.name} at $${t.monthlyUsd}/month, or $${t.annualUsd}/month billed yearly, with ${(t.credits || 0).toLocaleString()} credits a month`).join("; ")}; and Enterprise (talk to sales). Every paid plan has unlimited seats. Growth adds 3 Company Profiles, Enrich Column and Signals. Annual plans get all credits up front.
- Plans and credit packs are bought from Account & Billing (sidebar) > Manage Subscription (SDR head only). Monthly plan credits roll over for one month, then expire. Credit packs (${CREDIT_PACKS.map((k) => `${k.credits.toLocaleString()} credits for $${k.priceUsd}`).join(", ")}) are for paid plans and last ${CREDIT_PACKS[0].months} months. Plan changes apply from the next billing date; cancelling moves the workspace to Free at the end of the period.
- Tickets (Request a call, Report a problem, Billing) are tracked in the Tickets tab of this chat window.
- Never mention Smartlead, Instantly, Apollo, Blitz or other vendors by name; Harvin does it in-house.
`;
