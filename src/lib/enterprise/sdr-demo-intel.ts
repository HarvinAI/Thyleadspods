export type DemoIntelItem = { title: string; category: string; hoursAgo: number; source: string; url: string };
export type DemoIntelAccount = { domain: string; company: string; industry: string; location: string; employees: string; items: DemoIntelItem[] };

const N = (title: string, category: string, hoursAgo: number, source: string, url: string): DemoIntelItem => ({ title, category, hoursAgo, source, url });

export const DEMO_INTEL_ACCOUNTS: DemoIntelAccount[] = [
  { domain: "stripe.com", company: "Stripe", industry: "Fintech", location: "San Francisco, US", employees: "5,001 - 10,000", items: [
    N("Stripe raised $6.6B at a $157B valuation", "funding", 2, "TechCrunch", "https://techcrunch.com/tag/stripe/"),
    N("Stripe is hiring 300+ engineers across Dublin and Bengaluru", "hiring", 30, "LinkedIn", "https://stripe.com/jobs"),
    N("Stripe expands Treasury product to 12 new markets", "scaling", 72, "Reuters", "https://www.reuters.com/technology/"),
    N("Stripe launches new billing analytics suite", "product", 140, "Stripe Blog", "https://stripe.com/blog"),
  ] },
  { domain: "openai.com", company: "OpenAI", industry: "AI", location: "San Francisco, US", employees: "1,001 - 5,000", items: [
    N("OpenAI raises $6.6B in new funding round", "funding", 2, "Bloomberg", "https://www.bloomberg.com/technology"),
    N("OpenAI opens new office in Singapore", "scaling", 120, "Reuters", "https://www.reuters.com/technology/"),
  ] },
  { domain: "databricks.com", company: "Databricks", industry: "Data & AI", location: "San Francisco, US", employees: "5,001 - 10,000", items: [
    N("Hiring 200+ engineers in US and India", "hiring", 5, "LinkedIn", "https://www.databricks.com/company/careers"),
    N("Databricks opens new R&D centre in Bengaluru", "scaling", 50, "Economic Times", "https://economictimes.indiatimes.com/tech"),
    N("Databricks expands lakehouse platform to the public sector", "scaling", 96, "Forbes", "https://www.forbes.com/technology/"),
    N("Databricks posts 60% YoY revenue growth", "other", 200, "CNBC", "https://www.cnbc.com/technology/"),
    N("Databricks hiring regional sales leaders in EMEA", "hiring", 260, "LinkedIn", "https://www.databricks.com/company/careers"),
  ] },
  { domain: "aws.amazon.com", company: "Amazon Web Services", industry: "Cloud", location: "Seattle, US", employees: "10,001+", items: [
    N("AWS announces new AI infrastructure region in India", "scaling", 5, "AWS News", "https://aws.amazon.com/new/"),
  ] },
  { domain: "salesforce.com", company: "Salesforce", industry: "SaaS", location: "San Francisco, US", employees: "10,001+", items: [
    N("Salesforce to acquire Own Company for $1.9B", "acquisition", 24, "Salesforce News", "https://www.salesforce.com/news/"),
    N("Salesforce trims 700 roles in restructuring", "layoff", 300, "Bloomberg", "https://www.bloomberg.com/technology"),
  ] },
  { domain: "nvidia.com", company: "NVIDIA", industry: "Semiconductors", location: "Santa Clara, US", employees: "10,001+", items: [
    N("NVIDIA hiring 500+ engineers in Bangalore", "hiring", 26, "Economic Times", "https://economictimes.indiatimes.com/tech"),
    N("NVIDIA expands Taipei design centre", "scaling", 180, "Reuters", "https://www.reuters.com/technology/"),
  ] },
  { domain: "microsoft.com", company: "Microsoft", industry: "Software", location: "Redmond, US", employees: "10,001+", items: [
    N("Microsoft launches new product for SMB segment", "product", 48, "The Verge", "https://www.theverge.com/microsoft"),
    N("Microsoft cuts 650 roles in gaming unit", "layoff", 400, "CNBC", "https://www.cnbc.com/technology/"),
  ] },
  { domain: "canva.com", company: "Canva", industry: "SaaS", location: "Sydney, Australia", employees: "1,001 - 5,000", items: [
    N("Announced $250M funding round", "funding", 26, "Australian Financial Review", "https://www.afr.com/technology"),
    N("Canva expands enterprise sales team in the US", "scaling", 90, "TechCrunch", "https://techcrunch.com/tag/canva/"),
    N("Canva scaling its AI design suite to 190 countries", "scaling", 150, "Canva Newsroom", "https://www.canva.com/newsroom/"),
    N("Canva hiring for 120 roles in Manila", "hiring", 210, "LinkedIn", "https://www.canva.com/careers/"),
  ] },
  { domain: "notion.so", company: "Notion", industry: "SaaS", location: "San Francisco, US", employees: "1,001 - 5,000", items: [
    N("Launched Notion Mail for enterprise", "product", 28, "Notion Blog", "https://www.notion.so/blog"),
    N("Notion expands to Japan with local team", "scaling", 110, "Nikkei", "https://asia.nikkei.com/Business/Technology"),
    N("Notion acquires Skiff team", "acquisition", 330, "TechCrunch", "https://techcrunch.com/tag/notion/"),
  ] },
  { domain: "anthropic.com", company: "Anthropic", industry: "AI", location: "San Francisco, US", employees: "501 - 1,000", items: [
    N("Appointed new Chief Revenue Officer", "other", 50, "Anthropic News", "https://www.anthropic.com/news"),
    N("Anthropic restructures sales operations team", "layoff", 160, "The Information", "https://www.theinformation.com/"),
  ] },
  { domain: "figma.com", company: "Figma", industry: "SaaS", location: "New York, US", employees: "1,001 - 5,000", items: [
    N("Figma hiring product designers across Europe", "hiring", 70, "LinkedIn", "https://www.figma.com/careers/"),
  ] },
  { domain: "revolut.com", company: "Revolut", industry: "Fintech", location: "London, UK", employees: "5,001 - 10,000", items: [
    N("Revolut secures UK banking licence, plans expansion", "scaling", 60, "Financial Times", "https://www.ft.com/technology"),
    N("Revolut raises secondary round at $45B valuation", "funding", 230, "Bloomberg", "https://www.bloomberg.com/technology"),
  ] },
  { domain: "klaviyo.com", company: "Klaviyo", industry: "SaaS", location: "Boston, US", employees: "1,001 - 5,000", items: [
    N("Klaviyo acquires Napkin.io", "acquisition", 85, "Klaviyo Blog", "https://www.klaviyo.com/blog"),
  ] },
  { domain: "plaid.com", company: "Plaid", industry: "Fintech", location: "San Francisco, US", employees: "1,001 - 5,000", items: [
    N("Plaid lays off 20% of staff", "layoff", 100, "TechCrunch", "https://techcrunch.com/tag/plaid/"),
  ] },
  { domain: "snowflake.com", company: "Snowflake", industry: "Data & AI", location: "Bozeman, US", employees: "5,001 - 10,000", items: [
    N("Snowflake hiring 150 engineers in Pune", "hiring", 130, "Economic Times", "https://economictimes.indiatimes.com/tech"),
  ] },
  { domain: "checkout.com", company: "Checkout.com", industry: "Fintech", location: "London, UK", employees: "1,001 - 5,000", items: [
    N("Checkout.com cuts 100 roles amid restructuring", "layoff", 190, "Sifted", "https://sifted.eu/"),
  ] },
  { domain: "razorpay.com", company: "Razorpay", industry: "Fintech", location: "Bengaluru, India", employees: "1,001 - 5,000", items: [
    N("Razorpay expands to Malaysia", "scaling", 240, "Mint", "https://www.livemint.com/technology"),
  ] },
  { domain: "freshworks.com", company: "Freshworks", industry: "SaaS", location: "Chennai, India", employees: "5,001 - 10,000", items: [
    N("Freshworks acquires Device42", "acquisition", 600, "Freshworks Newsroom", "https://www.freshworks.com/press-releases/"),
  ] },
  { domain: "airtable.com", company: "Airtable", industry: "SaaS", location: "San Francisco, US", employees: "501 - 1,000", items: [] },
  { domain: "brex.com", company: "Brex", industry: "Fintech", location: "San Francisco, US", employees: "1,001 - 5,000", items: [] },
  { domain: "monzo.com", company: "Monzo", industry: "Fintech", location: "London, UK", employees: "1,001 - 5,000", items: [] },
  { domain: "zoho.com", company: "Zoho", industry: "SaaS", location: "Chennai, India", employees: "10,001+", items: [] },
];

export const DEMO_INTEL_PROJECT = "demo";
