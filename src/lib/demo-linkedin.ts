import { isDemoProject } from "@/lib/demo-data";

/**
 * The LinkedIn and dialer halves of the Acme demo.
 *
 * Kept apart from demo-data.ts because these cannot BE seeded the way the rest is: the
 * LinkedIn panels and the call log read straight through to the outreach and calling
 * platforms rather than from our database, so there is no row anybody could write that
 * those screens would ever look at. They are answered here instead.
 *
 * Deterministic, so a demo shows the same conversations and the same numbers every time
 * somebody opens it — a prospect watching two people demo the product should not see two
 * different products.
 */

export { isDemoProject };

const DAY = 86_400_000;
const iso = (daysAgo: number, hour = 10) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  d.setHours(hour, (daysAgo * 7) % 60, 0, 0);
  return d.toISOString();
};

const SENDERS = [
  { id: "li-acct-1", name: "Jordan Reese" },
  { id: "li-acct-2", name: "Priya Raman" },
];

/** The same companies the rest of the demo uses, so a prospect clicking across tabs
 *  meets the same people rather than a second, unrelated set. */
const CONTACTS: Array<[string, string, string, string, string]> = [
  ["Maya", "Chen", "Northwind Analytics", "VP Marketing", "Interested"],
  ["Daniel", "Okoro", "Northwind Analytics", "Head of Growth", "Interested"],
  ["Lena", "Muller", "Globex Cloud", "Director of Demand Gen", "Follow up"],
  ["Tomas", "Novak", "Globex Cloud", "VP Sales", "Interested"],
  ["Samir", "Patel", "Initech Systems", "Chief Revenue Officer", "Meeting booked"],
  ["Erin", "Walsh", "Initech Systems", "Head of Partnerships", "Follow up"],
  ["Dana", "Kim", "Umbrella Health", "VP Product", "Interested"],
  ["Robert", "Hayes", "Umbrella Health", "Director of Operations", "Not now"],
  ["Aisha", "Bello", "Stark Robotics", "Head of Marketing", "Interested"],
  ["Igor", "Petrov", "Stark Robotics", "VP Engineering", "Follow up"],
  ["Nina", "Alvarez", "Soylent Foods", "Brand Director", "Meeting booked"],
  ["Greg", "Tan", "Soylent Foods", "Ecommerce Lead", "Interested"],
  ["Hannah", "Weiss", "Pied Piper", "Head of Data", "Follow up"],
  ["Marco", "Silva", "Vandelay Imports", "COO", "Not now"],
  ["Ruth", "Adeyemi", "Wonka Industries", "VP Digital", "Interested"],
];

const OPENERS = [
  "Hi {first} — saw {company} is scaling its outbound motion. We help teams book qualified meetings without adding headcount. Worth a quick chat?",
  "{first}, your team's growth at {company} caught my eye. We run outbound for similar companies — happy to share what's working.",
  "Hi {first} — we've been helping teams like {company} turn cold lists into booked meetings. Open to comparing notes?",
];

const REPLIES = [
  "Thanks for reaching out — we're reviewing options this quarter. Send over a one-pager?",
  "Interesting timing. Can you do Thursday afternoon?",
  "We handle this in-house today, but I'd like to see how you'd approach it.",
  "Happy to chat. What does onboarding usually look like?",
  "Forwarding this to our growth lead — she owns this area.",
];

export function demoLinkedInConversations() {
  const items = CONTACTS.map(([first, last, company, title, category], i) => {
    const sender = SENDERS[i % SENDERS.length];
    // Every third conversation is outreach with no reply yet, so the "replied" filter has
    // something to actually separate.
    const replied = i % 3 !== 2;
    const messages = [
      {
        id: `d${i}-1`,
        body: OPENERS[i % OPENERS.length].replace("{first}", first).replace("{company}", company),
        createdAt: iso(9 + (i % 12), 9),
        isFromMe: true,
      },
      ...(replied
        ? [{ id: `d${i}-2`, body: REPLIES[i % REPLIES.length], createdAt: iso(6 + (i % 9), 14), isFromMe: false }]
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
        profileUrl: `https://www.linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}`,
      },
      lastMessageAt: messages[messages.length - 1].createdAt,
      lastMessageText: messages[messages.length - 1].body,
      messages,
    };
  });
  return { configured: true, linked: true, items, totalCount: items.length };
}

export const DEMO_LI_CAMPAIGNS = [
  { id: 910001, name: "LinkedIn — SaaS Founders (NA)", status: "ACTIVE", totalUsers: 1180, finished: 742, inProgress: 438, startedAt: iso(34, 9) },
  { id: 910002, name: "LinkedIn — Growth Leaders (EMEA)", status: "PAUSED", totalUsers: 690, finished: 690, inProgress: 0, startedAt: iso(61, 9) },
  { id: 910003, name: "LinkedIn — RevOps (D2C)", status: "ACTIVE", totalUsers: 520, finished: 198, inProgress: 322, startedAt: iso(12, 9) },
];

/** The campaign list, in the shape the platform returns it. */
export function demoLinkedInCampaignList() {
  return {
    configured: true,
    items: DEMO_LI_CAMPAIGNS.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      campaignAccountIds: SENDERS.map((_, i) => i + 1),
      progressStats: { totalUsers: c.totalUsers, totalUsersFinished: c.finished, totalUsersInProgress: c.inProgress },
      creationTime: c.startedAt,
    })),
    totalCount: DEMO_LI_CAMPAIGNS.length,
  };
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
      totalInmailStarted: a.totalInmailStarted + 3,
      totalInmailReplies: a.totalInmailReplies + (s.replies > 4 ? 1 : 0),
      autoTaggedInterested: a.autoTaggedInterested + (s.replies > 4 ? 1 : 0),
    }),
    { connectionsSent: 0, connectionsAccepted: 0, messagesSent: 0, totalMessageStarted: 0, totalMessageReplies: 0, totalInmailStarted: 0, totalInmailReplies: 0, autoTaggedInterested: 0 },
  );

  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);
  const replies = totals.totalMessageReplies + totals.totalInmailReplies;
  const share = [0.5, 0.28, 0.22];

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
    campaignIds: DEMO_LI_CAMPAIGNS.map((c) => c.id),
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
    campaignsCount: DEMO_LI_CAMPAIGNS.length,
    activeCampaigns: DEMO_LI_CAMPAIGNS.filter((c) => c.status === "ACTIVE").length,
    sendersCount: SENDERS.length,
    topCampaigns: DEMO_LI_CAMPAIGNS.map((c, i) => {
      const sent = Math.round(totals.connectionsSent * share[i]);
      const accepted = Math.round(totals.connectionsAccepted * share[i]);
      const rep = Math.round(replies * share[i]);
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        totalUsers: c.totalUsers,
        finished: c.finished,
        inProgress: c.inProgress,
        startedAt: c.startedAt,
        connectionsSent: sent,
        connectionsAccepted: accepted,
        replies: rep,
        interested: Math.max(1, Math.round(totals.autoTaggedInterested * share[i])),
        acceptanceRate: pct(accepted, sent),
        replyRate: pct(rep, accepted),
      };
    }),
  };
}

/**
 * Call history for the demo workspace.
 *
 * Here for the same reason as the LinkedIn answers: the dialer reads straight through to
 * the calling platform, so no row we could write would ever reach that screen. The demo
 * client has no seat there and never will, which is exactly why it needs one.
 */
const OUTCOMES = ["Connected", "No answer", "Voicemail", "Callback requested", "Wrong number", "Not interested"];
const REASONS = ["Follow-up", "Discovery", "Meeting confirmation", "Re-engagement"];

export function demoDialerCalls(pageSize = 25, page = 1) {
  const all = CONTACTS.flatMap(([first, last, company, title], i) =>
    Array.from({ length: 3 }, (_, k) => {
      const n = i * 3 + k;
      const outcome = OUTCOMES[n % OUTCOMES.length];
      const connected = outcome === "Connected" || outcome === "Callback requested";
      return {
        id: `demo-call-${n + 1}`,
        direction: n % 4 === 3 ? "inbound" : "outbound",
        from: SENDERS[n % SENDERS.length].name,
        to: `+1 415 555 ${String(1000 + n).slice(-4)}`,
        contactName: `${first} ${last}`,
        contactTitle: title,
        company,
        outcome,
        disposition: REASONS[n % REASONS.length],
        durationSec: connected ? 120 + ((n * 37) % 600) : 0,
        recordingUrl: connected ? `https://example.invalid/recordings/demo-${n + 1}.mp3` : "",
        startedAt: iso(1 + (n % 27), 10 + (n % 8)),
        agent: SENDERS[n % SENDERS.length].name,
      };
    }),
  ).sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const start = Math.max(0, (page - 1) * pageSize);
  return { configured: true, calls: all.slice(start, start + pageSize), count: all.length, page, pageSize };
}

export function demoDialerAnalytics() {
  const calls = demoDialerCalls(500, 1).calls;
  const connected = calls.filter((c) => c.durationSec > 0);
  const totalSec = connected.reduce((a, c) => a + c.durationSec, 0);
  const byOutcome = OUTCOMES.map((o) => ({ outcome: o, count: calls.filter((c) => c.outcome === o).length }));
  return {
    configured: true,
    totalCalls: calls.length,
    connectedCalls: connected.length,
    connectRate: Math.round((connected.length / Math.max(calls.length, 1)) * 1000) / 10,
    // Minutes, not seconds — the card labels it as minutes and a raw second count reads
    // as an implausibly busy team.
    totalTalkMinutes: Math.round(totalSec / 60),
    avgTalkMinutes: Math.round((totalSec / Math.max(connected.length, 1) / 60) * 10) / 10,
    byOutcome,
    byDay: Array.from({ length: 14 }, (_, d) => {
      const i = 13 - d;
      return { date: iso(i, 0).slice(0, 10), calls: 6 + ((i * 5) % 14), connected: 2 + ((i * 3) % 7) };
    }),
  };
}
