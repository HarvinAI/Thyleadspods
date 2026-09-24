
export type MeetingKey = { email?: string; companyName?: string };

export const normMeetingDomain = (d: string): string =>
  (d || "").toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

export const normMeetingCompany = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const meetingDomainOf = (email: string): string =>
  normMeetingDomain((email || "").split("@")[1] || "");

export function meetingAccountKey(row: MeetingKey): string {
  return `${(row.email || "").toLowerCase().trim()}|${normMeetingCompany(row.companyName || "")}`;
}
