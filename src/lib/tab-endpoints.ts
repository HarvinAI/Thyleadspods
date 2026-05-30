export function accountsKey(projectId: string, actorEmail: string): string {
  return `/api/accounts/list?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`;
}

export function leadsKey(projectId: string, actorEmail: string): string {
  return `/api/leads/list?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`;
}

export function intelligenceKey(projectId: string, actorEmail: string): string {
  return `/api/accounts/intelligence?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`;
}

export function templatesKey(projectId: string, actorEmail: string): string {
  return `/api/templates?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}`;
}

export function meetingsKey(projectId: string): string {
  return `/api/portal/meetings?projectId=${encodeURIComponent(projectId)}`;
}

export function documentsKey(projectId: string): string {
  return `/api/portal/documents?projectId=${encodeURIComponent(projectId)}`;
}

export function tabPrefetchKeys(projectId: string, actorEmail: string): string[] {
  if (!projectId) return [];
  const keys = [meetingsKey(projectId), documentsKey(projectId)];
  if (actorEmail) {
    keys.push(
      leadsKey(projectId, actorEmail),
      intelligenceKey(projectId, actorEmail),
      templatesKey(projectId, actorEmail),
    );
  }
  return keys;
}
