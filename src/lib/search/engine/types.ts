export type IndexDoc = {
  oid: string;
  name: string;
  nameNorm: string;
  domain: string;
  linkedinUrl: string;
  industry: string;
  categories: string[];
  country: string;
  city: string;
  staffCountries: string[];
  employees: number;
  founded: number;
  revMin: number;
  revMax: number;
  type: string;
  tech: string[];
  keywords: string[];
  specialties: string;
  siteText: string;
  about: string;
  parentOid: string;
  parentName: string;
  familyOid: string;
  childCount: number;
  graphScore: number;
  profile: string;
  seenAt: number;
};

export type Filters = {
  countries?: string[];
  staffCountries?: string[];
  industries?: string[];
  empMin?: number | null;
  empMax?: number | null;
  revMin?: number | null;
  revMax?: number | null;
  foundedMin?: number | null;
  foundedMax?: number | null;
  techAll?: string[];
  techAny?: string[];
  excludeDomains?: string[];
  hideSubsidiaries?: boolean;
};

export type CompanyHit = {
  oid: string;
  name: string;
  domain: string;
  linkedinUrl: string;
  industry: string;
  country: string;
  city: string;
  employees: number | null;
  founded: number | null;
  tech: string[];
  keywords: string[];
  parentName: string;
  score: number;
  why: string[];
};

export type PersonHit = {
  key: string;
  name: string;
  title: string;
  seniority: string;
  domain: string;
  company: string;
  linkedin: string;
  hasEmail: boolean;
  hasPhone: boolean;
};

export type SearchRequest = {
  q?: string;
  text?: string[];
  semantic?: string;
  filters?: Filters;
  limit?: number;
  offset?: number;
  people?: { titles?: string[]; seniorities?: string[]; perCompany?: number } | null;
  parse?: boolean;
};

export type ShardCandidate = { id: number; shard: number; s: number };
