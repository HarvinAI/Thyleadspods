/**
 * Every campaign name is prefixed with its client, so a campaign is identifiable from the
 * name alone — in Harvin, in the provider's dashboard, and in any export. The operator
 * supplies the descriptive half ("Fintech PPA August"); the client half is not optional.
 *
 * Enforced server-side on create and rename so it cannot be bypassed by calling the API
 * directly, and mirrored in the wizard so the prefix is visible while typing.
 */
const norm = (s: string): string => (s || "").toLowerCase().replace(/\s+/g, " ").trim();

/** The UI's own placeholder — treated as "no name typed yet", not as a description. */
const PLACEHOLDER = /^untitled(\s+campaign)?$/i;

export function enforceCampaignName(clientName: string, desired: string): string {
  const client = (clientName || "").trim();
  let rest = (desired || "").trim().replace(/\s+/g, " ");
  if (PLACEHOLDER.test(rest)) rest = "";
  if (!client) return rest || "Untitled Campaign";
  if (!rest) return client;

  // Already correctly prefixed — leave it exactly as typed.
  if (norm(rest) === norm(client)) return rest;
  if (norm(rest).startsWith(`${norm(client)} `)) return rest;

  // Tolerate a separator the user typed themselves ("Thyleads II - Fintech").
  const stripped = rest.replace(new RegExp(`^${client.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\s*[-–—:·|]\\s*`, "i"), "").trim();
  if (norm(stripped) !== norm(rest)) return `${client} ${stripped}`;

  return `${client} ${rest}`;
}

/** True when the name already carries its client prefix. */
export function hasClientPrefix(clientName: string, name: string): boolean {
  const c = norm(clientName), n = norm(name);
  return !!c && (n === c || n.startsWith(`${c} `));
}
