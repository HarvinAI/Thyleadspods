export type SdrMeetingSeed = {
  company: string;
  prospect: string;
  title: string;
  industry: string;
  ae: string;
  source: string;
  dayOffset: number;
  hour: number;
  state: "upcoming" | "confirmed" | "completed" | "cancelled";
  notes: string;
};

export const DEMO_MEETING_AES = [
  { name: "Rohit Malhotra", email: "rohit.malhotra@example.com", title: "Director of Sales" },
  { name: "Sneha Kapoor", email: "sneha.kapoor@example.com", title: "Account Executive" },
  { name: "Aditya Iyer", email: "aditya.iyer@example.com", title: "Account Executive" },
];

export const DEMO_MEETING_SEEDS: SdrMeetingSeed[] = [
  { company: "Razorpay", prospect: "Sneha Kapoor", title: "Product Manager", industry: "Fintech", ae: "Rohit Malhotra", source: "Outbound", dayOffset: 0, hour: 10, state: "confirmed", notes: "Discussed pricing and rollout timeline" },
  { company: "Zepto", prospect: "Arjun Mehta", title: "Head of Growth", industry: "E-commerce", ae: "Sneha Kapoor", source: "LinkedIn", dayOffset: 1, hour: 14.5, state: "upcoming", notes: "Product demo" },
  { company: "Pine Labs", prospect: "Karan Bedi", title: "CTO", industry: "Fintech", ae: "Aditya Iyer", source: "Referral", dayOffset: 2, hour: 11, state: "upcoming", notes: "Technical discussion" },
  { company: "Freshworks", prospect: "Meera Nair", title: "VP Customer Success", industry: "SaaS", ae: "Rohit Malhotra", source: "Outbound", dayOffset: 4, hour: 15, state: "upcoming", notes: "Intro call with CS leadership" },
  { company: "Myntra", prospect: "Neha Gupta", title: "Senior Manager", industry: "E-commerce", ae: "Rohit Malhotra", source: "Outbound", dayOffset: -2, hour: 16, state: "completed", notes: "Great conversation, wants a proposal" },
  { company: "Swiggy", prospect: "Vikram Sinha", title: "Director", industry: "Food Tech", ae: "Sneha Kapoor", source: "Outbound", dayOffset: -4, hour: 13.5, state: "completed", notes: "Needs follow-up" },
  { company: "Flipkart", prospect: "Ananya Rao", title: "Head of Product", industry: "E-commerce", ae: "Aditya Iyer", source: "Conference", dayOffset: -5, hour: 15, state: "cancelled", notes: "Prospect unavailable" },
  { company: "Ola Electric", prospect: "Rahul Verma", title: "VP Operations", industry: "Automotive", ae: "Rohit Malhotra", source: "Outbound", dayOffset: -6, hour: 11, state: "completed", notes: "Positive, next steps agreed" },
  { company: "Zomato", prospect: "Priya Nair", title: "Category Lead", industry: "Food Tech", ae: "Sneha Kapoor", source: "LinkedIn", dayOffset: -7, hour: 14, state: "cancelled", notes: "Asked to reschedule to next week" },
  { company: "CRED", prospect: "Rohan Desai", title: "Head of Marketing", industry: "Fintech", ae: "Aditya Iyer", source: "Inbound", dayOffset: -9, hour: 12, state: "completed", notes: "Shared case studies" },
  { company: "Meesho", prospect: "Isha Bansal", title: "Growth Lead", industry: "E-commerce", ae: "Rohit Malhotra", source: "Outbound", dayOffset: -11, hour: 10.5, state: "completed", notes: "Strong fit, looping in finance" },
  { company: "Urban Company", prospect: "Siddharth Rao", title: "COO", industry: "Consumer Services", ae: "Sneha Kapoor", source: "Cold Call", dayOffset: -13, hour: 16.5, state: "completed", notes: "Interested in pilot" },
];
