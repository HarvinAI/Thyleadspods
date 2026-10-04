const norm = (s: string): string => (s || "").toLowerCase().replace(/\s+/g, " ").trim();

const PLACEHOLDER = /^untitled(\s+campaign)?$/i;

export function defaultCampaignName(clientName: string, when: Date = new Date()): string {
  const date = [
    when.getFullYear(),
    String(when.getMonth() + 1).padStart(2, "0"),
    String(when.getDate()).padStart(2, "0"),
  ].join("-");
  const client = (clientName || "").trim();
  return client ? `${client}_${date}` : `Campaign_${date}`;
}

export function enforceCampaignName(clientName: string, desired: string): string {
  const client = (clientName || "").trim();
  let rest = (desired || "").trim().replace(/\s+/g, " ");
  if (PLACEHOLDER.test(rest)) rest = "";
  if (!client) return rest || defaultCampaignName(client);
  if (!rest) return defaultCampaignName(client);

  if (norm(rest) === norm(client)) return rest;
  if (norm(rest).startsWith(`${norm(client)} `)) return rest;

  const stripped = rest.replace(new RegExp(`^${client.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\s*[-–—:·|]\\s*`, "i"), "").trim();
  if (norm(stripped) !== norm(rest)) return `${client} ${stripped}`;

  return `${client} ${rest}`;
}

export function hasClientPrefix(clientName: string, name: string): boolean {
  const c = norm(clientName), n = norm(name);
  return !!c && (n === c || n.startsWith(`${c} `));
}
