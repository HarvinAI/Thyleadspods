export const DEMO_SDR_NUMBERS = [
  { number: "+91 80 4718 2290", label: "Primary outbound", location: "Bengaluru", type: "Local", status: "Active", calls: 412 },
  { number: "+91 22 6930 1184", label: "Mumbai accounts", location: "Mumbai", type: "Local", status: "Active", calls: 186 },
  { number: "+1 415 555 0142", label: "US prospects", location: "San Francisco", type: "International", status: "Idle", calls: 23 },
];

export const DEMO_SDR_LINKEDIN = [
  { name: "Primary profile", headline: "Sales Development Representative", status: "Connected", invitesPerDay: 25, activeCampaigns: 2, acceptance: 34 },
  { name: "Secondary profile", headline: "Business Development", status: "Needs attention", invitesPerDay: 15, activeCampaigns: 1, acceptance: 27 },
];

export const DEMO_SDR_AES = [
  { name: "Rohit Malhotra", email: "rohit.malhotra@example.com", jobTitle: "Account Executive", team: "Pod A", status: "active", calendarConnected: true, meetingsThisWeek: 6 },
  { name: "Sneha Kapoor", email: "sneha.kapoor@example.com", jobTitle: "Account Executive", team: "Pod A", status: "active", calendarConnected: true, meetingsThisWeek: 4 },
  { name: "Aditya Iyer", email: "aditya.iyer@example.com", jobTitle: "Account Executive", team: "Pod B", status: "active", calendarConnected: true, meetingsThisWeek: 7 },
  { name: "Neha Prasad", email: "neha.prasad@example.com", jobTitle: "Account Executive", team: "Pod B", status: "pending", calendarConnected: false, meetingsThisWeek: 0 },
] as const;

export const TIMEZONE_OPTIONS = [
  "(GMT+05:30) India Standard Time",
  "(GMT+00:00) Greenwich Mean Time",
  "(GMT+01:00) Central European Time",
  "(GMT+04:00) Gulf Standard Time",
  "(GMT+08:00) Singapore Time",
  "(GMT+10:00) Australian Eastern Time",
  "(GMT-05:00) Eastern Time (US & Canada)",
  "(GMT-06:00) Central Time (US & Canada)",
  "(GMT-08:00) Pacific Time (US & Canada)",
];

export const LANGUAGE_OPTIONS = ["English (US)", "English (UK)", "English (India)", "Hindi"];

export const DATE_FORMAT_OPTIONS = [
  { key: "DD MMM YYYY", label: "DD MMM YYYY (e.g. 01 Jan 2026)" },
  { key: "MMM DD, YYYY", label: "MMM DD, YYYY (e.g. Jan 01, 2026)" },
  { key: "DD/MM/YYYY", label: "DD/MM/YYYY (e.g. 01/01/2026)" },
  { key: "MM/DD/YYYY", label: "MM/DD/YYYY (e.g. 01/01/2026)" },
  { key: "YYYY-MM-DD", label: "YYYY-MM-DD (e.g. 2026-01-01)" },
];

export const COUNTRY_CODES = [
  { code: "+91", flag: "🇮🇳", name: "India" },
  { code: "+1", flag: "🇺🇸", name: "United States" },
  { code: "+44", flag: "🇬🇧", name: "United Kingdom" },
  { code: "+971", flag: "🇦🇪", name: "UAE" },
  { code: "+65", flag: "🇸🇬", name: "Singapore" },
  { code: "+61", flag: "🇦🇺", name: "Australia" },
  { code: "+49", flag: "🇩🇪", name: "Germany" },
];
