export interface ActorInput {
  batches?: string[];
  industries?: string[];
  tags?: string[];
  status?: 'all' | 'Active' | 'Public' | 'Acquired' | 'Inactive';
  hiringOnly?: boolean;
  topCompaniesOnly?: boolean;
  keywordFilter?: string;
  locationFilter?: string;
  minTeamSize?: number;
  maxTeamSize?: number;
  maxCompanies?: number;
  enrichWebsites?: boolean;
  maxConcurrency?: number;
  requestTimeoutMs?: number;
}

export interface NormalizedInput {
  batches: string[];
  industries: string[];
  tags: string[];
  status: 'all' | 'Active' | 'Public' | 'Acquired' | 'Inactive';
  hiringOnly: boolean;
  topCompaniesOnly: boolean;
  keywordFilter: string | null;
  locationFilter: string | null;
  minTeamSize: number | null;
  maxTeamSize: number | null;
  maxCompanies: number;
  enrichWebsites: boolean;
  maxConcurrency: number;
  requestTimeoutMs: number;
}

export interface RawYcCompany {
  id: number;
  name: string;
  slug: string;
  former_names?: string[];
  small_logo_thumb_url?: string | null;
  website?: string | null;
  all_locations?: string | null;
  long_description?: string | null;
  one_liner?: string | null;
  team_size?: number | null;
  industry?: string | null;
  subindustry?: string | null;
  launched_at?: number | null;
  tags?: string[];
  top_company?: boolean;
  isHiring?: boolean;
  nonprofit?: boolean;
  batch?: string | null;
  status?: string | null;
  regions?: string[];
  stage?: string | null;
  url?: string | null;
}

export interface WebsiteEnrichment {
  websiteStatus: 'ok' | 'fetch_error' | 'ssrf_blocked' | 'missing' | 'skipped';
  contactEmails: string[];
  primaryEmail: string | null;
  socialLinks: {
    linkedin: string[];
    twitter: string[];
    github: string[];
  };
  careersUrl: string | null;
  detectedAts: string | null;
}

export interface YcCompanyRecord {
  recordType: 'yc_company';
  ycId: number;
  name: string;
  slug: string;
  ycProfileUrl: string;
  batch: string | null;
  batchCode: string | null;
  status: string | null;
  stage: string | null;
  oneLiner: string | null;
  description: string | null;
  website: string | null;
  logoUrl: string | null;
  industry: string | null;
  subindustry: string | null;
  tags: string[];
  location: string | null;
  regions: string[];
  teamSize: number | null;
  isHiring: boolean;
  topCompany: boolean;
  nonprofit: boolean;
  launchedAt: string | null;
  websiteStatus: WebsiteEnrichment['websiteStatus'];
  primaryEmail: string | null;
  contactEmails: string[];
  socialLinks: WebsiteEnrichment['socialLinks'];
  careersUrl: string | null;
  detectedAts: string | null;
  scrapedAt: string;
}

export interface ChargeResult {
  eventChargeLimitReached: boolean;
  chargedCount: number;
}

export type ChargeFn = (params: {
  eventName: 'company-extracted';
  count: number;
}) => Promise<ChargeResult>;

export type PushDataFn = (data: YcCompanyRecord | YcCompanyRecord[]) => Promise<void>;

export type FetchFn = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type DnsLookupFn = (hostname: string) => Promise<string[]>;

export interface RunStats {
  catalogTotal: number;
  matchedCount: number;
  emittedCount: number;
  websitesEnriched: number;
  eventsCharged: number;
  chargeLimitReached: boolean;
}
