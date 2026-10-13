import type { AeMeeting } from "@/lib/enterprise/ae-meetings";

export type { AeMeeting };

export type Interaction = {
  id: string;
  kind: "email" | "call" | "linkedin" | "note" | "meeting";
  who: "sdr" | "you";
  at: number;
  title: string;
  subtitle: string;
  body: string;
  byName: string;
  durationSec: number;
  recording: string;
  notes: string;
  link: string;
};

export type Prospect = {
  name: string; title: string; email: string; phone: string; linkedin: string; location: string;
  seniority: string; department: string; headline: string; summary: string;
  attributes: Array<{ label: string; value: string }>;
  tags: string[];
};

export type AccountInfo = {
  company: string; domain: string; website: string; industry: string; size: string; location: string;
  revenue: string; description: string; departments: string; score: number | null; signalScore: number | null;
  leadCount: number; inCampaign: boolean; dnc: boolean; verified: boolean; tags: string[];
};

export type NewsRow = { title: string; url: string; source: string; publishedAt: string; category: string; snippet: string };
export type SignalRow = { key: string; label: string; evidence: string; recencyDays: number | null; strength: number };
export type TechRow = { name: string; category: string; icon: string };
export type DocRow = { id: string; name: string; category: string; size: number; mimeType: string };
export type Person = { name: string; email: string; title: string };

export type BriefAi = { brief?: string; whyNow?: string; painPoints?: string[]; accountReasons?: string[]; accountSignals?: string[]; generatedAt?: number };
export type TalkingAi = { talkingPoints?: string[]; objections?: string[]; messaging?: string[]; questions?: string[]; valuePoints?: string[]; generatedAt?: number };
export type SummaryAi = {
  summary?: string; discussionPoints?: string[]; outcomeLabel?: string; confidence?: number; quote?: string;
  nextSteps?: Array<{ title: string; dueInDays?: number }>; actionItems?: Array<{ title: string; owner?: string }>;
  risks?: string[]; riskLevel?: string; followUp?: string;
  sentiment?: { overall?: number; interest?: number; buyingIntent?: number };
  generatedAt?: number;
};
export type PersonAi = { about?: string; angles?: string[]; generatedAt?: number };
export type InteractionAi = { keyPoints?: string[]; sentiment?: string; sentimentNote?: string; nextSteps?: string[]; generatedAt?: number };

export type DetailData = {
  meeting: AeMeeting;
  me: { email: string; name: string; title: string };
  sdr: Person | null;
  prospect: Prospect;
  account: AccountInfo | null;
  news: NewsRow[];
  signals: SignalRow[];
  tech: TechRow[];
  techUpdatedAt: number;
  interactions: Interaction[];
  previousMeetings: AeMeeting[];
  documents: DocRow[];
  ai: { brief?: BriefAi; talking?: TalkingAi; summary?: SummaryAi; person?: PersonAi; interactions?: Record<string, InteractionAi> };
  aiLive: boolean;
};

export type AiKind = "brief" | "talking" | "summary" | "person" | "interaction";

export type Task = {
  id: string; title: string; description: string; type: string; priority: string; status: string;
  dueAt: string | null; relatedDomain: string; relatedCompany: string; relatedContact: string;
};

export type OppLite = { id: string; name: string; company: string; stage: string; amount: number; closeDate: string };
