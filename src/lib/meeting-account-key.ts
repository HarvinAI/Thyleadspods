/**
 * The key a meeting row is looked up by, once its account has been resolved.
 *
 * Deliberately its own file with no imports: the browser needs it to read the resolved
 * map, and the resolver next door reaches for Mongoose models, which cannot be bundled
 * into a client component. Both sides derive the key from here so they cannot disagree
 * about what a row is called.
 */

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
