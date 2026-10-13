import type { AccountStage, ActivityKind, LeadStatus, SdrAccountRow, SdrLeadRow } from "@/lib/enterprise/sdr-book";

const H = 3_600_000;
const D = 24 * H;

function ago(ms: number | null): string | null {
  return ms == null ? null : new Date(Date.now() - ms).toISOString();
}

type Seed = [string, string, string, string, string, string, string, number, AccountStage, ActivityKind, string, number | null, number, boolean];

const SEEDS: Seed[] = [
  ["Acme Corp", "acme.com", "SaaS", "Bengaluru, India", "500–1,000", "$50M – $100M", "HubSpot, AWS", 94, "Not Started", "", "", null, 5, true],
  ["Globex", "globex.ai", "Fintech", "Mumbai, India", "200–500", "$20M – $50M", "Salesforce, GCP", 88, "In Sequence", "email", "Email sent", 2 * D, 3, true],
  ["Stark Industries", "starkind.com", "Manufacturing", "Pune, India", "1,000–5,000", "$100M – $500M", "SAP, Azure", 86, "In Campaign", "linkedin", "LinkedIn message sent", 1 * D, 5, false],
  ["Thyleads", "thyleads.in", "Martech", "Bengaluru, India", "200–500", "$20M – $50M", "HubSpot, Segment", 82, "Engaged", "reply", "Replied to email", 5 * H, 5, true],
  ["Zomato", "zomato.com", "Consumer Tech", "Gurugram, India", "5,000–10,000", "$1B+", "AWS, Snowflake", 78, "Meeting Booked", "meeting", "Meeting on Oct 9", 2 * D, 4, false],
  ["Razorpay", "razorpay.com", "Fintech", "Bengaluru, India", "1,000–5,000", "$100M – $500M", "AWS, Kafka", 76, "Not Started", "", "", null, 5, false],
  ["Swiggy", "swiggy.com", "Consumer Tech", "Bengaluru, India", "5,000–10,000", "$1B+", "GCP, Salesforce", 74, "Not Started", "", "", null, 3, false],
  ["Flipkart", "flipkart.com", "eCommerce", "Bengaluru, India", "10,000+", "$1B+", "GCP, SAP", 71, "In Sequence", "call", "Called prospect", 1 * D, 3, false],
  ["PhonePe", "phonepe.com", "Fintech", "Bengaluru, India", "1,000–5,000", "$100M – $500M", "AWS, Salesforce", 68, "In Campaign", "opened", "Email opened", 2 * D, 5, true],
  ["Ola", "ola.com", "Mobility", "Bengaluru, India", "5,000–10,000", "$1B+", "AWS", 66, "Not Started", "", "", null, 4, false],
  ["Freshworks", "freshworks.com", "SaaS", "Chennai, India", "5,000–10,000", "$500M – $1B", "AWS, Freshdesk", 91, "Engaged", "reply", "Replied to email", 9 * H, 6, true],
  ["Zoho", "zoho.com", "SaaS", "Chennai, India", "10,000+", "$1B+", "Zoho One", 89, "In Sequence", "email", "Email sent", 3 * D, 4, false],
  ["CRED", "cred.club", "Fintech", "Bengaluru, India", "500–1,000", "$100M – $500M", "AWS, Segment", 84, "Meeting Booked", "meeting", "Meeting on Oct 14", 1 * D, 3, true],
  ["Meesho", "meesho.com", "eCommerce", "Bengaluru, India", "1,000–5,000", "$500M – $1B", "GCP, BigQuery", 80, "In Campaign", "campaign", "Added to campaign", 4 * D, 2, false],
  ["Postman", "postman.com", "Developer Tools", "San Francisco, United States", "500–1,000", "$100M – $500M", "AWS, HubSpot", 87, "Engaged", "reply", "Replied to email", 1 * D, 4, false],
  ["BrowserStack", "browserstack.com", "Developer Tools", "Mumbai, India", "500–1,000", "$100M – $500M", "AWS, Salesforce", 83, "In Sequence", "linkedin", "LinkedIn message sent", 6 * H, 3, false],
  ["Nykaa", "nykaa.com", "eCommerce", "Mumbai, India", "1,000–5,000", "$500M – $1B", "AWS", 72, "Not Started", "", "", null, 2, false],
  ["Delhivery", "delhivery.com", "Logistics", "Gurugram, India", "10,000+", "$500M – $1B", "AWS, SAP", 70, "In Campaign", "email", "Email sent", 5 * D, 4, false],
  ["Urban Company", "urbancompany.com", "Consumer Tech", "Gurugram, India", "1,000–5,000", "$100M – $500M", "GCP", 69, "Not Started", "", "", null, 2, false],
  ["Chargebee", "chargebee.com", "SaaS", "Chennai, India", "500–1,000", "$100M – $500M", "AWS, HubSpot", 85, "In Sequence", "email", "Email sent", 1 * D, 3, true],
  ["Darwinbox", "darwinbox.com", "HR Tech", "Hyderabad, India", "500–1,000", "$50M – $100M", "Azure", 79, "Engaged", "reply", "Replied to email", 2 * D, 3, false],
  ["Groww", "groww.in", "Fintech", "Bengaluru, India", "1,000–5,000", "$100M – $500M", "AWS, Kafka", 77, "Not Started", "", "", null, 2, false],
  ["Shiprocket", "shiprocket.in", "Logistics", "New Delhi, India", "1,000–5,000", "$50M – $100M", "AWS", 64, "In Campaign", "campaign", "Added to campaign", 6 * D, 2, false],
  ["Lenskart", "lenskart.com", "Retail", "New Delhi, India", "5,000–10,000", "$500M – $1B", "GCP, SAP", 62, "Not Started", "", "", null, 1, false],
  ["Innovaccer", "innovaccer.com", "Healthtech", "San Francisco, United States", "1,000–5,000", "$100M – $500M", "Azure, Snowflake", 81, "Meeting Booked", "meeting", "Meeting on Oct 21", 3 * D, 4, false],
];

export const DEMO_SDR_ACCOUNTS: SdrAccountRow[] = SEEDS.map((s, i) => {
  const [name, domain, industry, location, employees, revenue, tech, fit, stage, kind, text, at, leads, priority] = s;
  const n = Number(employees.replace(/,/g, "").match(/\d+/)?.[0] || 0);
  return {
    projectId: "",
    clientName: "Demo",
    domain,
    name,
    industry,
    location,
    country: location.split(",").pop()?.trim() || "",
    employees,
    employeeCount: n,
    revenue,
    sizeBucket: n >= 10000 ? "10,000+" : n >= 5000 ? "5,001–10,000" : n >= 1000 ? "1,001–5,000" : n >= 500 ? "501–1,000" : n >= 200 ? "201–500" : "51–200",
    tech: tech.split(",").map((t) => t.trim()),
    fit,
    stage,
    activity: { kind, text, at: ago(at) },
    leads,
    priority,
    verified: i % 3 !== 0,
    addedAt: ago((i + 1) * 2 * D),
    engagedAt: stage === "Engaged" || stage === "Meeting Booked" ? ago(at) : null,
  };
});

type LeadSeed = [string, string, string, string, LeadStatus, string];

const LEAD_SEEDS: LeadSeed[] = [
  ["Divya Patel", "Head of Growth", "acme.com", "+91 98765 43210", "Engaged", "Import"],
  ["Rahul Khanna", "VP Sales", "globex.ai", "+91 98123 45678", "Interested", "Import"],
  ["Sneha Menon", "Procurement Head", "starkind.com", "+91 99012 34567", "Not Interested", "Google Sheet"],
  ["Aarav Gupta", "Senior Manager - Ops", "zomato.com", "+91 98111 22334", "Meeting Booked", "Import"],
  ["Priya Tandon", "Growth Marketing Lead", "razorpay.com", "+91 98222 33445", "Engaged", "Live Signals"],
  ["Vikram Sethi", "Director - Sales", "swiggy.com", "+91 98333 44556", "Interested", "Import"],
  ["Neha Trivedi", "Category Manager", "flipkart.com", "+91 98444 55667", "Engaged", "Google Sheet"],
  ["Aditya Rao", "Partnerships Lead", "phonepe.com", "+91 98555 66778", "Not Interested", "Import"],
  ["Isha Sharma", "Head of Procurement", "ola.com", "+91 98666 77889", "Interested", "Import"],
  ["Karan Jain", "AVP - Operations", "delhivery.com", "+91 98777 88990", "Engaged", "Live Signals"],
  ["Meera Iyer", "CMO", "freshworks.com", "+91 98888 11223", "Meeting Booked", "Import"],
  ["Rohit Verma", "VP Engineering", "zoho.com", "+91 97777 22334", "Contacted", "Google Sheet"],
  ["Ananya Bose", "Head of Marketing", "cred.club", "+91 96666 33445", "Meeting Booked", "Import"],
  ["Siddharth Nair", "Director - Growth", "meesho.com", "+91 95555 44556", "Contacted", "Import"],
  ["Kavya Reddy", "Head of Sales", "postman.com", "+1 415 555 0142", "Interested", "Live Signals"],
  ["Arjun Kapoor", "RevOps Lead", "browserstack.com", "+91 94444 55667", "Engaged", "Import"],
  ["Pooja Desai", "Brand Manager", "nykaa.com", "+91 93333 66778", "New", "Import"],
  ["Nikhil Joshi", "Head of Partnerships", "urbancompany.com", "+91 92222 77889", "New", "Google Sheet"],
  ["Tanvi Shah", "VP Finance", "chargebee.com", "+91 91111 88990", "Contacted", "Import"],
  ["Rhea Malhotra", "CHRO", "darwinbox.com", "+91 90000 99001", "Engaged", "Import"],
  ["Varun Mehta", "Product Lead", "groww.in", "+91 98989 12121", "New", "Live Signals"],
  ["Sanya Arora", "Ops Manager", "shiprocket.in", "+91 97979 23232", "Not Interested", "Import"],
  ["Manish Gupta", "Head of Retail", "lenskart.com", "+91 96969 34343", "New", "Import"],
  ["Ishaan Bhatt", "VP Product", "innovaccer.com", "+1 650 555 0199", "Meeting Booked", "Import"],
];

export const DEMO_SDR_LEADS: SdrLeadRow[] = LEAD_SEEDS.map((s, i) => {
  const [name, title, domain, phone, status, source] = s;
  const acct = DEMO_SDR_ACCOUNTS.find((a) => a.domain === domain);
  const handle = name.toLowerCase().replace(/[^a-z]+/g, "-");
  const first = name.split(" ")[0].toLowerCase();
  return {
    id: `demo:${i + 1}`,
    projectId: "",
    name,
    email: `${first}@${domain}`,
    title,
    accountName: acct?.name || domain,
    accountDomain: domain,
    industry: acct?.industry || "",
    location: acct?.location || "",
    country: acct?.country || "",
    linkedin: `https://www.linkedin.com/in/${handle}`,
    phone,
    status,
    statusAt: status === "New" ? null : ago(((i % 9) + 1) * D),
    owner: "",
    ownerIsMe: true,
    source,
    addedAt: ago(((i % 12) + 1) * 3 * D),
    inCampaign: status !== "New",
  };
});
