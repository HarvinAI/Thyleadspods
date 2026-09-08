import { DEMO_COMPANY_ID } from "@/lib/demo-enterprise";

/**
 * The LinkedIn half of the demo enterprise.
 *
 * Kept apart from the rest of the seed because it cannot BE seeded: the LinkedIn inbox and
 * summary read straight through to the outreach platform rather than from our database, so
 * there is no row to write that those screens would ever look at. They are answered here
 * instead — the same approach the Acme demo client already takes for the agency portal.
 *
 * Deterministic, so the demo shows the same conversations every time somebody opens it.
 */

/**
 * Whether the person asking belongs to the demo company.
 *
 * The dialer is keyed on the actor rather than a project, so the project-name test below
 * cannot answer for it.
 */
export async function isDemoEnterpriseActor(email: string): Promise<boolean> {
  const e = String(email || "").toLowerCase().trim();
  if (!e) return false;
  const { connectDB } = await import("@/lib/mongodb");
  const { default: UserModel } = await import("@/lib/models/user");
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("companyId").lean<{ companyId?: string } | null>();
  return (u?.companyId || "") === DEMO_COMPANY_ID;
}

/** Every project belonging to the demo company is named for it. */
export function isDemoEnterpriseProject(projectId: string | null | undefined): boolean {
  return String(projectId || "").startsWith(`${DEMO_COMPANY_ID}__`);
}

const SENDERS = [
  { id: "li-acct-1", name: "Marcus Hale" },
  { id: "li-acct-2", name: "Deepa Krishnan" },
];

const CONTACTS: Array<[string, string, string, string, string]> = [
  ["Amelia", "Whitfield", "Northwind Logistics", "Head of Procurement", "interested"],
  ["Tomas", "Lindqvist", "Cobalt Systems", "Chief Technology Officer", "meeting-request"],
  ["Grace", "Mbeki", "Verdant Partners", "Head of Operations", "interested"],
  ["Julien", "Moreau", "Sable Industries", "Commercial Director", "not-interested"],
  ["Priya", "Raman", "Bluepeak Health", "Director of Marketing", "info-request"],
  ["Rohan", "Deshpande", "Meridian Systems", "Finance Director", "interested"],
  ["Elena", "Petrova", "Kestrel Partners", "Head of Partnerships", "meeting-request"],
  ["Callum", "Bright", "Ironbridge Industries", "Operations Lead", "out-of-office"],
  ["Sofia", "Castellanos", "Lumen Health", "Head of People", "interested"],
  ["Yusuf", "Haddad", "Nimbus Systems", "General Manager", "info-request"],
  ["Ingrid", "Halvorsen", "Silverline Logistics", "VP Operations", "interested"],
  ["Mateo", "Alvarez", "Alder Partners", "Head of Growth", "not-interested"],
];

const OPENERS = [
  "Hi {first} — we work with a few procurement teams in your sector and thought it might be worth connecting.",
  "Hi {first}, noticed {company} is expanding. Happy to share what similar teams are doing on outbound.",
  "Hi {first} — connecting as we've been helping teams like {company} cut manual coordination.",
];

const REPLIES = [
  "Thanks for reaching out — this is timely, we're reviewing our stack this quarter.",
  "Happy to talk. Does Thursday afternoon suit you?",
  "Interesting. What does onboarding look like for a team our size?",
  "Not for us right now, but do keep in touch.",
  "I'm away until the 14th — try me after that.",
  "Could you send something over I can share internally?",
];

const iso = (daysAgo: number, hour = 10) => {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

/**
 * Conversations in the shape the inbox parser reads.
 *
 * That parser is deliberately forgiving about field names, so this uses the plainest of
 * the ones it accepts rather than mimicking any particular platform payload.
 */
export function demoLinkedInConversations() {
  const items = CONTACTS.map(([first, last, company, title, category], i) => {
    const sender = SENDERS[i % SENDERS.length];
    const profileUrl = `https://www.linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}`;
    // Every third conversation is outreach with no reply yet, so the "replied" filter
    // has something to actually separate.
    const replied = i % 3 !== 2;
    const messages = [
      {
        id: `d${i}-1`,
        body: OPENERS[i % OPENERS.length].replace("{first}", first).replace("{company}", company),
        createdAt: iso(9 + (i % 12), 9),
        isFromMe: true,
      },
      ...(replied
        ? [{
            id: `d${i}-2`,
            body: REPLIES[i % REPLIES.length],
            createdAt: iso(6 + (i % 9), 14),
            isFromMe: false,
          }]
        : []),
    ];
    return {
      id: `demo-li-${i + 1}`,
      linkedInAccountId: sender.id,
      linkedInAccountName: sender.name,
      category,
      correspondentProfile: {
        firstName: first,
        lastName: last,
        headline: `${title} at ${company}`,
        companyName: company,
        profileUrl,
      },
      lastMessageAt: messages[messages.length - 1].createdAt,
      lastMessageText: messages[messages.length - 1].body,
      messages,
    };
  });
  return { configured: true, linked: true, items, totalCount: items.length };
}

/** The LinkedIn performance panel, in the shape the summary route returns. */
export function demoLinkedInSummary(days = 30) {
  const series = Array.from({ length: days }, (_, d) => {
    const i = days - 1 - d;
    return {
      date: iso(i, 0).slice(0, 10),
      connectionsSent: 18 + ((i * 7) % 22),
      connectionsAccepted: 6 + ((i * 5) % 11),
      replies: 2 + ((i * 3) % 6),
    };
  });
  const totals = series.reduce(
    (a, s) => ({
      connectionsSent: a.connectionsSent + s.connectionsSent,
      connectionsAccepted: a.connectionsAccepted + s.connectionsAccepted,
      messagesSent: a.messagesSent + s.connectionsAccepted * 2,
      totalMessageStarted: a.totalMessageStarted + s.connectionsAccepted,
      totalMessageReplies: a.totalMessageReplies + s.replies,
      totalInmailStarted: a.totalInmailStarted,
      totalInmailReplies: a.totalInmailReplies,
      autoTaggedInterested: a.autoTaggedInterested + (s.replies > 4 ? 1 : 0),
    }),
    { connectionsSent: 0, connectionsAccepted: 0, messagesSent: 0, totalMessageStarted: 0, totalMessageReplies: 0, totalInmailStarted: 0, totalInmailReplies: 0, autoTaggedInterested: 0 },
  );

  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);
  const replies = totals.totalMessageReplies + totals.totalInmailReplies;

  /**
   * Shaped as the real summary is, not as its raw totals are.
   *
   * The LinkedIn tab renders nothing at all unless it can see campaigns — deliberately, so
   * a client who has never run LinkedIn is told that rather than shown four zeroed cards.
   * A demo answer that omitted campaignsCount and topCampaigns tripped exactly that guard
   * and hid the whole tab.
   */
  return {
    configured: true,
    linked: true,
    campaignIds: [910001, 910002],
    days,
    series,
    kpis: {
      connectionsSent: totals.connectionsSent,
      connectionsAccepted: totals.connectionsAccepted,
      messagesSent: totals.messagesSent,
      messageReplies: totals.totalMessageReplies,
      inmailReplies: totals.totalInmailReplies,
      interestedLeads: totals.autoTaggedInterested,
      acceptanceRate: pct(totals.connectionsAccepted, totals.connectionsSent),
      replyRate: pct(replies, totals.connectionsAccepted),
      inmailReplyRate: pct(totals.totalInmailReplies, Math.max(totals.totalInmailStarted, 1)),
    },
    campaignsCount: 2,
    activeCampaigns: 1,
    sendersCount: SENDERS.length,
    topCampaigns: [
      {
        id: 910001,
        name: "LinkedIn — Procurement Heads (EMEA)",
        status: "ACTIVE",
        totalUsers: 1180,
        finished: 742,
        inProgress: 438,
        startedAt: iso(34, 9),
        connectionsSent: Math.round(totals.connectionsSent * 0.62),
        connectionsAccepted: Math.round(totals.connectionsAccepted * 0.64),
        replies: Math.round(replies * 0.66),
        interested: Math.max(1, Math.round(totals.autoTaggedInterested * 0.6)),
        acceptanceRate: pct(Math.round(totals.connectionsAccepted * 0.64), Math.round(totals.connectionsSent * 0.62)),
        replyRate: pct(Math.round(replies * 0.66), Math.round(totals.connectionsAccepted * 0.64)),
      },
      {
        id: 910002,
        name: "LinkedIn — Ops Leaders (DACH)",
        status: "PAUSED",
        totalUsers: 690,
        finished: 690,
        inProgress: 0,
        startedAt: iso(61, 9),
        connectionsSent: Math.round(totals.connectionsSent * 0.38),
        connectionsAccepted: Math.round(totals.connectionsAccepted * 0.36),
        replies: Math.round(replies * 0.34),
        interested: Math.max(1, Math.round(totals.autoTaggedInterested * 0.4)),
        acceptanceRate: pct(Math.round(totals.connectionsAccepted * 0.36), Math.round(totals.connectionsSent * 0.38)),
        replyRate: pct(Math.round(replies * 0.34), Math.round(totals.connectionsAccepted * 0.36)),
      },
    ],
  };
}

/**
 * Call history for the demo workspace.
 *
 * Lives here with the LinkedIn answers for the same reason: the dialer reads straight
 * through to the calling platform, so no row we could write would ever reach that screen.
 * The demo company has no seat there and never will, which is exactly why it needs one.
 */
const OUTCOMES = ["Connected", "No answer", "Voicemail", "Callback requested", "Wrong number", "Not interested"];
const REASONS = ["Follow-up", "Discovery", "Meeting confirmation", "Re-engagement"];

export function demoDialerCalls(pageSize = 25, page = 1) {
  const CALLERS = ["Marcus Hale", "Deepa Krishnan"];
  const rows = Array.from({ length: 64 }, (_, i) => {
    const [first, last, company] = [
      ["Amelia", "Whitfield", "Northwind Logistics"], ["Tomas", "Lindqvist", "Cobalt Systems"],
      ["Grace", "Mbeki", "Verdant Partners"], ["Julien", "Moreau", "Sable Industries"],
      ["Priya", "Raman", "Bluepeak Health"], ["Rohan", "Deshpande", "Meridian Systems"],
      ["Elena", "Petrova", "Kestrel Partners"], ["Callum", "Bright", "Ironbridge Industries"],
    ][i % 8];
    const outcome = OUTCOMES[i % OUTCOMES.length];
    const connected = outcome === "Connected" || outcome === "Callback requested";
    const start = new Date(Date.now() - (i * 3.4 + 1) * 3_600_000);
    const duration = connected ? 90 + ((i * 37) % 520) : 0;
    return {
      id: 500000 + i,
      call_id: `demo-call-${i + 1}`,
      candidate_name: `${first} ${last}`,
      candidate_number: `+44 7700 9${String(200 + i).slice(-3)}${String(10 + (i % 80)).slice(-2)}`,
      creator: CALLERS[i % CALLERS.length],
      virtual_number: `+44 20 7946 0${String(10 + (i % 80))}`,
      call_reason: REASONS[i % REASONS.length],
      call_outcome: outcome,
      cost: (duration / 60 * 0.011).toFixed(3),
      notes: connected ? `Spoke with ${first} at ${company}. ${outcome === "Callback requested" ? "Asked for a callback next week." : "Walked through the workflow; sending a summary."}` : "",
      call_type: i % 4 === 3 ? "incoming" : "outgoing",
      call_start_time: start.toISOString(),
      call_end_time: new Date(start.getTime() + duration * 1000).toISOString(),
      status: connected ? "completed" : "missed",
      call_duration: duration,
      recording_url: connected ? `https://recordings.example.com/demo-call-${i + 1}.mp3` : "",
      campaign_name: i % 3 === 0 ? "EMEA Logistics — Q3 Outbound" : "SaaS Ops Leaders — Founder-led",
      tags: [],
      client: company,
      member: CALLERS[i % CALLERS.length],
    };
  });
  const start = (page - 1) * pageSize;
  return {
    configured: true,
    scope: "all",
    client: "",
    count: rows.length,
    hasMore: start + pageSize < rows.length,
    calls: rows.slice(start, start + pageSize),
    members: CALLERS.map((n) => ({ email: n === "Marcus Hale" ? "sdrdemo@harvin.ai" : "sdrheaddemo@harvin.ai", name: n })),
    clients: [...new Set(rows.map((r) => r.client))],
    truncated: false,
  };
}

/**
 * Per-caller totals for the dialer dashboard.
 *
 * A separate endpoint from the call log, so it needs its own answer — the dashboard was
 * still reporting "No Calllog Found" over zeroed cards while the log behind it was full.
 * Derived from the same calls so the two views cannot disagree.
 */
export function demoDialerAnalytics() {
  const calls = demoDialerCalls(1000, 1).calls;
  const byUser = new Map<string, { name: string; totalCalls: number; answered: number; unanswered: number; minutes: number }>();
  for (const c of calls) {
    const email = c.creator === "Marcus Hale" ? "sdrdemo@harvin.ai" : "sdrheaddemo@harvin.ai";
    const row = byUser.get(email) || { name: c.creator, totalCalls: 0, answered: 0, unanswered: 0, minutes: 0 };
    row.totalCalls += 1;
    if (c.call_duration > 0) row.answered += 1; else row.unanswered += 1;
    row.minutes += c.call_duration;
    byUser.set(email, row);
  }
  return {
    configured: true,
    scope: "all",
    rows: [...byUser.entries()].map(([user, r]) => ({ user, ...r, team: "Harvin Demo" })),
  };
}
