export const AGENCY_PROJECTS: Record<string, unknown> = {
  $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }],
};

export function agencyScoped<T extends Record<string, unknown>>(query: T): Record<string, unknown> {
  if (!query || Object.keys(query).length === 0) return { ...AGENCY_PROJECTS };
  if ("$or" in query || "$and" in query) return { $and: [query, AGENCY_PROJECTS] };
  return { ...query, ...AGENCY_PROJECTS };
}
