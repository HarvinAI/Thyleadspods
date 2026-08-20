/**
 * Restrict a project query to the agency's own clients.
 *
 * A project carrying a `companyId` belongs to an enterprise workspace, not to us. Staging
 * shares this database with production, so a company seeded for testing there (ABC
 * Technologies and its SDRs) shows up in production queries unless they say otherwise —
 * which is exactly how another tenant's team appeared in the agency dashboard.
 *
 * Agency rows predate the field entirely, so this matches on absent/empty rather than on a
 * value: filtering by `{ companyId: "" }` alone would hide every client we have.
 */
export const AGENCY_PROJECTS: Record<string, unknown> = {
  $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }],
};

/** Merge the agency scope into an existing query without clobbering an `$or` it already has. */
export function agencyScoped<T extends Record<string, unknown>>(query: T): Record<string, unknown> {
  if (!query || Object.keys(query).length === 0) return { ...AGENCY_PROJECTS };
  if ("$or" in query || "$and" in query) return { $and: [query, AGENCY_PROJECTS] };
  return { ...query, ...AGENCY_PROJECTS };
}
