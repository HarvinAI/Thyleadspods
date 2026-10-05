export type DemoWlAccount = {
  domain: string; company: string; industry: string; country: string; city: string;
  employees: number; leads: number; fit: number; inProgress: boolean; addedDaysAgo: number; signals: string[];
};

export const DEMO_WL_PROJECT = "demo";

export const DEMO_WL_ACCOUNTS: DemoWlAccount[] = [
  { domain: "stripe.com", company: "Stripe", industry: "Fintech", country: "United States", city: "San Francisco", employees: 8000, leads: 12, fit: 96, inProgress: true, addedDaysAgo: 24, signals: ["Hiring", "Tech stack"] },
  { domain: "figma.com", company: "Figma", industry: "SaaS", country: "United States", city: "New York", employees: 1200, leads: 8, fit: 92, inProgress: false, addedDaysAgo: 25, signals: ["Funding", "Hiring"] },
  { domain: "revolut.com", company: "Revolut", industry: "Fintech", country: "United Kingdom", city: "London", employees: 10000, leads: 15, fit: 89, inProgress: false, addedDaysAgo: 26, signals: ["Tech stack", "Expansion"] },
  { domain: "klaviyo.com", company: "Klaviyo", industry: "SaaS", country: "United States", city: "Boston", employees: 1000, leads: 6, fit: 87, inProgress: true, addedDaysAgo: 27, signals: ["Hiring", "News"] },
  { domain: "databricks.com", company: "Databricks", industry: "Data & AI", country: "United States", city: "San Francisco", employees: 7000, leads: 11, fit: 85, inProgress: false, addedDaysAgo: 28, signals: ["Funding", "Hiring"] },
  { domain: "checkout.com", company: "Checkout.com", industry: "Fintech", country: "United Kingdom", city: "London", employees: 2000, leads: 9, fit: 82, inProgress: true, addedDaysAgo: 30, signals: ["Tech stack", "Expansion"] },
  { domain: "canva.com", company: "Canva", industry: "SaaS", country: "Australia", city: "Sydney", employees: 4000, leads: 10, fit: 78, inProgress: false, addedDaysAgo: 31, signals: ["Funding", "News"] },
  { domain: "snowflake.com", company: "Snowflake", industry: "Data & AI", country: "United States", city: "Bozeman", employees: 6500, leads: 7, fit: 76, inProgress: false, addedDaysAgo: 32, signals: ["Hiring", "Expansion"] },
  { domain: "plaid.com", company: "Plaid", industry: "Fintech", country: "United States", city: "San Francisco", employees: 1100, leads: 9, fit: 74, inProgress: true, addedDaysAgo: 33, signals: ["Funding", "Hiring"] },
  { domain: "notion.so", company: "Notion", industry: "SaaS", country: "United States", city: "San Francisco", employees: 500, leads: 6, fit: 72, inProgress: false, addedDaysAgo: 34, signals: ["Tech stack"] },
  { domain: "brex.com", company: "Brex", industry: "Fintech", country: "United States", city: "San Francisco", employees: 1100, leads: 7, fit: 71, inProgress: false, addedDaysAgo: 35, signals: ["Hiring"] },
  { domain: "monzo.com", company: "Monzo", industry: "Fintech", country: "United Kingdom", city: "London", employees: 3000, leads: 8, fit: 69, inProgress: false, addedDaysAgo: 36, signals: ["Expansion"] },
  { domain: "airtable.com", company: "Airtable", industry: "SaaS", country: "United States", city: "San Francisco", employees: 900, leads: 5, fit: 67, inProgress: true, addedDaysAgo: 37, signals: ["News"] },
  { domain: "adyen.com", company: "Adyen", industry: "Fintech", country: "Netherlands", city: "Amsterdam", employees: 4000, leads: 9, fit: 66, inProgress: false, addedDaysAgo: 38, signals: ["Funding"] },
  { domain: "wise.com", company: "Wise", industry: "Fintech", country: "United Kingdom", city: "London", employees: 5000, leads: 10, fit: 64, inProgress: false, addedDaysAgo: 39, signals: ["Hiring", "Expansion"] },
  { domain: "hubspot.com", company: "HubSpot", industry: "SaaS", country: "United States", city: "Cambridge", employees: 7400, leads: 12, fit: 62, inProgress: false, addedDaysAgo: 40, signals: ["News"] },
  { domain: "datadoghq.com", company: "Datadog", industry: "Data & AI", country: "United States", city: "New York", employees: 5200, leads: 8, fit: 60, inProgress: false, addedDaysAgo: 41, signals: ["Tech stack"] },
  { domain: "siemens.com", company: "Siemens", industry: "Manufacturing", country: "Germany", city: "Munich", employees: 300000, leads: 14, fit: 88, inProgress: true, addedDaysAgo: 22, signals: ["Expansion"] },
  { domain: "bosch.com", company: "Bosch", industry: "Manufacturing", country: "Germany", city: "Stuttgart", employees: 420000, leads: 11, fit: 84, inProgress: false, addedDaysAgo: 23, signals: ["Hiring"] },
  { domain: "abb.com", company: "ABB", industry: "Manufacturing", country: "Switzerland", city: "Zurich", employees: 105000, leads: 9, fit: 79, inProgress: false, addedDaysAgo: 29, signals: ["News"] },
  { domain: "schneider-electric.com", company: "Schneider Electric", industry: "Manufacturing", country: "France", city: "Paris", employees: 150000, leads: 10, fit: 77, inProgress: true, addedDaysAgo: 30, signals: ["Expansion"] },
  { domain: "nvidia.com", company: "NVIDIA", industry: "AI Infrastructure", country: "United States", city: "Santa Clara", employees: 29000, leads: 13, fit: 94, inProgress: true, addedDaysAgo: 28, signals: ["Hiring", "Expansion"] },
  { domain: "coreweave.com", company: "CoreWeave", industry: "AI Infrastructure", country: "United States", city: "Roseland", employees: 900, leads: 6, fit: 90, inProgress: false, addedDaysAgo: 29, signals: ["Funding"] },
  { domain: "anthropic.com", company: "Anthropic", industry: "AI", country: "United States", city: "San Francisco", employees: 1000, leads: 7, fit: 88, inProgress: false, addedDaysAgo: 30, signals: ["Funding", "Hiring"] },
  { domain: "epic.com", company: "Epic Systems", industry: "Healthcare IT", country: "United States", city: "Verona", employees: 13000, leads: 8, fit: 81, inProgress: false, addedDaysAgo: 39, signals: ["News"] },
  { domain: "practo.com", company: "Practo", industry: "Healthcare IT", country: "India", city: "Bengaluru", employees: 2000, leads: 9, fit: 80, inProgress: true, addedDaysAgo: 40, signals: ["Hiring"] },
  { domain: "razorpay.com", company: "Razorpay", industry: "Fintech", country: "India", city: "Bengaluru", employees: 3000, leads: 12, fit: 91, inProgress: true, addedDaysAgo: 46, signals: ["Funding", "Expansion"] },
  { domain: "freshworks.com", company: "Freshworks", industry: "SaaS", country: "India", city: "Chennai", employees: 5000, leads: 10, fit: 86, inProgress: false, addedDaysAgo: 46, signals: ["Hiring"] },
  { domain: "zoho.com", company: "Zoho", industry: "SaaS", country: "India", city: "Chennai", employees: 15000, leads: 11, fit: 83, inProgress: false, addedDaysAgo: 47, signals: ["News"] },
  { domain: "swiggy.com", company: "Swiggy", industry: "Consumer Internet", country: "India", city: "Bengaluru", employees: 6000, leads: 9, fit: 75, inProgress: false, addedDaysAgo: 47, signals: ["Expansion"] },
];

export type DemoWatchlist = { id: string; name: string; description: string; daysAgo: number; createdBy: string; domains: string[] };

const D = (...xs: string[]) => xs;

export const DEMO_WATCHLISTS: DemoWatchlist[] = [
  { id: "demo-saas-fintech", name: "SaaS & Fintech Watch", description: "High growth SaaS and fintech companies in US & Europe", daysAgo: 20, createdBy: "Akash Singh",
    domains: D("stripe.com", "figma.com", "revolut.com", "klaviyo.com", "databricks.com", "checkout.com", "canva.com", "snowflake.com", "plaid.com", "notion.so", "brex.com", "monzo.com", "airtable.com", "adyen.com", "wise.com", "hubspot.com", "datadoghq.com") },
  { id: "demo-enterprise-mfg", name: "Enterprise Manufacturing", description: "Global manufacturing companies (>$500M revenue)", daysAgo: 22, createdBy: "Akash Singh",
    domains: D("siemens.com", "bosch.com", "abb.com", "schneider-electric.com", "nvidia.com", "snowflake.com", "databricks.com", "hubspot.com", "datadoghq.com") },
  { id: "demo-q3-emea", name: "Q3 EMEA Shortlist", description: "Priority accounts for Q3 outreach - EMEA", daysAgo: 26, createdBy: "Akash Singh",
    domains: D("revolut.com", "checkout.com", "monzo.com", "adyen.com", "wise.com", "siemens.com", "bosch.com", "abb.com", "schneider-electric.com") },
  { id: "demo-ai-infra", name: "AI Infrastructure", description: "Cloud, data and AI infrastructure providers", daysAgo: 28, createdBy: "Akash Singh",
    domains: D("nvidia.com", "coreweave.com", "anthropic.com", "databricks.com", "snowflake.com", "datadoghq.com") },
  { id: "demo-healthcare", name: "Healthcare Tech", description: "Digital health and healthcare IT companies", daysAgo: 38, createdBy: "Akash Singh",
    domains: D("epic.com", "practo.com", "notion.so", "airtable.com") },
  { id: "demo-india", name: "India Expansion", description: "India-based companies for regional expansion", daysAgo: 46, createdBy: "Akash Singh",
    domains: D("razorpay.com", "freshworks.com", "zoho.com", "swiggy.com", "practo.com") },
];

export function isDemoWatchlistId(id: string): boolean {
  return String(id || "").startsWith("demo-");
}

const FIRST = ["Sarah", "Michael", "Priya", "Daniel", "Elena", "James", "Aisha", "Ravi", "Laura", "Julien", "Nina", "Omar", "Grace", "Hiro", "Lucas", "Meera", "Tom", "Sofia", "Arjun", "Chloe"];
const LAST = ["Chen", "Torres", "Kapoor", "Kim", "Rossi", "Walker", "Khan", "Menon", "Thompson", "Bernard", "Patel", "Haddad", "Lee", "Tanaka", "Silva", "Iyer", "Brooks", "Garcia", "Rao", "Martin"];
const TITLES = [
  "CTO", "VP Engineering", "Head of Engineering", "Director of Engineering", "Head of Infrastructure", "VP Product",
  "Engineering Manager", "Head of Platform", "DevOps Lead", "Chief Technology Officer", "Head of Data", "CFO",
  "VP Finance", "Head of Procurement", "VP Sales", "Head of Marketing", "CEO", "Co-Founder", "Head of HR", "Head of Product",
  "Plant Head", "Head of Quality", "CIO", "Head of IT",
];

export type DemoContact = { leadId: string; name: string; title: string; email: string; linkedin: string; domain: string; company: string; location: string };

export function demoContactsFor(domains: string[]): DemoContact[] {
  const out: DemoContact[] = [];
  domains.forEach((d, ai) => {
    const a = DEMO_WL_ACCOUNTS.find((x) => x.domain === d);
    if (!a) return;
    const n = Math.max(6, a.leads);
    for (let i = 0; i < n; i++) {
      const f = FIRST[(ai * 7 + i * 3) % FIRST.length];
      const l = LAST[(ai * 5 + i * 11) % LAST.length];
      out.push({
        leadId: `${d}-${i}`,
        name: `${f} ${l}`,
        title: TITLES[(ai * 3 + i * 5) % TITLES.length],
        email: `${f}.${l}@${d}`.toLowerCase(),
        linkedin: `https://www.linkedin.com/in/${f}-${l}-${ai}${i}`.toLowerCase(),
        domain: d,
        company: a.company,
        location: `${a.city}, ${a.country === "United States" ? "US" : a.country === "United Kingdom" ? "UK" : a.country}`,
      });
    }
  });
  return out;
}
