import { assertSafePublicHost } from './ssrf.js';
import type {
  ActorInput,
  DnsLookupFn,
  FetchFn,
  NormalizedInput,
  RawYcCompany,
  WebsiteEnrichment,
  YcCompanyRecord,
} from './types.js';

export const YC_CATALOG_URL = 'https://yc-oss.github.io/api/companies/all.json';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const MAX_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;

const IGNORED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'sentry.io',
  'wixpress.com',
  'ycombinator.com',
  'schema.org',
  'w3.org',
]);

export function normalizeBatchCode(batch: string | null | undefined): string | null {
  if (!batch) return null;
  const trimmed = batch.trim();
  if (!trimmed) return null;
  const shortMatch = trimmed.match(/^([wsfx])(\d{2})$/i);
  if (shortMatch) {
    return `${shortMatch[1].toUpperCase()}${shortMatch[2]}`;
  }
  const fullMatch = trimmed.match(/^(winter|summer|fall|spring)\s+(\d{4})$/i);
  if (fullMatch) {
    const season = fullMatch[1].toLowerCase();
    const letter =
      season === 'winter'
        ? 'W'
        : season === 'summer'
          ? 'S'
          : season === 'fall'
            ? 'F'
            : 'X';
    return `${letter}${fullMatch[2].slice(-2)}`;
  }
  return trimmed.toUpperCase();
}

function dedupeList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    if (typeof item !== 'string') continue;
    const t = item.trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

export function normalizeActorInput(input: Partial<ActorInput> | null | undefined): NormalizedInput {
  const validStatuses = new Set(['all', 'Active', 'Public', 'Acquired', 'Inactive']);
  const status =
    typeof input?.status === 'string' && validStatuses.has(input.status)
      ? (input.status as NormalizedInput['status'])
      : 'Active';

  const minT =
    typeof input?.minTeamSize === 'number' && Number.isFinite(input.minTeamSize) && input.minTeamSize >= 0
      ? Math.floor(input.minTeamSize)
      : null;
  const maxT =
    typeof input?.maxTeamSize === 'number' && Number.isFinite(input.maxTeamSize) && input.maxTeamSize >= 0
      ? Math.floor(input.maxTeamSize)
      : null;

  return {
    batches: dedupeList(input?.batches),
    industries: dedupeList(input?.industries),
    tags: dedupeList(input?.tags),
    status,
    hiringOnly: Boolean(input?.hiringOnly),
    topCompaniesOnly: Boolean(input?.topCompaniesOnly),
    keywordFilter: typeof input?.keywordFilter === 'string' && input.keywordFilter.trim() ? input.keywordFilter.trim() : null,
    locationFilter: typeof input?.locationFilter === 'string' && input.locationFilter.trim() ? input.locationFilter.trim() : null,
    minTeamSize: minT,
    maxTeamSize: maxT,
    maxCompanies: clampInt(input?.maxCompanies, 100, 1, 5000),
    enrichWebsites: input?.enrichWebsites !== false,
    maxConcurrency: clampInt(input?.maxConcurrency, 8, 1, 20),
    requestTimeoutMs: clampInt(input?.requestTimeoutMs, 8000, 2000, 30000),
  };
}

export async function fetchYcCatalog(
  fetchFn: FetchFn = fetch,
  timeoutMs = 20000,
): Promise<RawYcCompany[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(YC_CATALOG_URL, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`YC catalog returned HTTP ${res.status}`);
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) throw new Error('YC catalog response is not an array');
    return data as RawYcCompany[];
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

export function filterAndSortYcCompanies(
  catalog: RawYcCompany[],
  input: NormalizedInput,
): RawYcCompany[] {
  const targetBatches = new Set(
    input.batches.map((b) => normalizeBatchCode(b) ?? b.toUpperCase()),
  );
  const industriesLower = input.industries.map((i) => i.toLowerCase());
  const tagsLower = input.tags.map((t) => t.toLowerCase());
  const kwLower = input.keywordFilter?.toLowerCase() ?? null;
  const locLower = input.locationFilter?.toLowerCase() ?? null;

  const matched = catalog.filter((c) => {
    if (!c || typeof c.name !== 'string') return false;

    if (input.status !== 'all') {
      if ((c.status ?? '').toLowerCase() !== input.status.toLowerCase()) return false;
    }
    if (input.hiringOnly && !c.isHiring) return false;
    if (input.topCompaniesOnly && !c.top_company) return false;

    if (targetBatches.size > 0) {
      const code = normalizeBatchCode(c.batch);
      const rawUpper = (c.batch ?? '').trim().toUpperCase();
      if (!targetBatches.has(code ?? '') && !targetBatches.has(rawUpper)) return false;
    }

    if (industriesLower.length > 0) {
      const indText = `${c.industry ?? ''} ${c.subindustry ?? ''}`.toLowerCase();
      if (!industriesLower.some((ind) => indText.includes(ind))) return false;
    }

    if (tagsLower.length > 0) {
      const companyTags = (c.tags ?? []).map((t) => t.toLowerCase());
      if (!tagsLower.some((t) => companyTags.some((ct) => ct.includes(t)))) return false;
    }

    if (locLower) {
      const locText = `${c.all_locations ?? ''} ${(c.regions ?? []).join(' ')}`.toLowerCase();
      if (!locText.includes(locLower)) return false;
    }

    if (input.minTeamSize != null) {
      if (typeof c.team_size !== 'number' || c.team_size < input.minTeamSize) return false;
    }
    if (input.maxTeamSize != null) {
      if (typeof c.team_size !== 'number' || c.team_size > input.maxTeamSize) return false;
    }

    if (kwLower) {
      const haystack = `${c.name} ${c.one_liner ?? ''} ${c.long_description ?? ''} ${c.industry ?? ''} ${(c.tags ?? []).join(' ')}`.toLowerCase();
      if (!haystack.includes(kwLower)) return false;
    }

    return true;
  });

  // Sort newest launched first
  matched.sort((a, b) => (b.launched_at ?? 0) - (a.launched_at ?? 0));
  return matched;
}

export function extractEnrichmentFromHtml(html: string, siteOrigin: string): WebsiteEnrichment {
  const emailRegex = /\b([a-z0-9._%+-]{1,64})@([a-z0-9.-]+\.[a-z]{2,15})\b/gi;
  const emailSet = new Set<string>();
  let em: RegExpExecArray | null;
  while ((em = emailRegex.exec(html)) !== null) {
    const local = em[1].toLowerCase();
    const domain = em[2].toLowerCase().replace(/\.$/, '');
    if (/\.(?:png|jpe?g|gif|webp|svg|css|js|woff2?)$/i.test(domain)) continue;
    if (IGNORED_EMAIL_DOMAINS.has(domain)) continue;
    if (/^(?:noreply|no-reply|donotreply)/i.test(local)) continue;
    emailSet.add(`${local}@${domain}`);
  }
  const contactEmails = Array.from(emailSet).slice(0, 10);

  const linkedin = new Set<string>();
  const twitter = new Set<string>();
  const github = new Set<string>();
  let careersUrl: string | null = null;
  let detectedAts: string | null = null;

  const urlRegex = /https?:\/\/[^\s"'<>()]+/gi;
  let um: RegExpExecArray | null;
  while ((um = urlRegex.exec(html)) !== null) {
    const cleaned = um[0].replace(/[.,;:!?)\]]+$/, '');
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      continue;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');

    if (host === 'linkedin.com' && /^\/(?:company|in)\//i.test(path)) {
      linkedin.add(`${parsed.protocol}//linkedin.com${path}`);
    } else if ((host === 'twitter.com' || host === 'x.com') && path.length > 1 && !/^\/(?:intent|share|home|search)/i.test(path)) {
      twitter.add(`${parsed.protocol}//${host}${path}`);
    } else if (host === 'github.com' && path.length > 1 && !/^\/(?:features|pricing|about|enterprise|login|signup)/i.test(path)) {
      github.add(`${parsed.protocol}//github.com${path.split('/').slice(0, 2).join('/')}`);
    }

    if (!detectedAts) {
      if (host.includes('greenhouse.io')) {
        detectedAts = 'greenhouse';
        careersUrl = cleaned;
      } else if (host.includes('lever.co')) {
        detectedAts = 'lever';
        careersUrl = cleaned;
      } else if (host.includes('ashbyhq.com')) {
        detectedAts = 'ashby';
        careersUrl = cleaned;
      } else if (host.includes('workable.com')) {
        detectedAts = 'workable';
        careersUrl = cleaned;
      } else if (host.includes('wellfound.com') || host.includes('angel.co')) {
        detectedAts = 'wellfound';
        careersUrl = cleaned;
      }
    }
  }

  if (!careersUrl) {
    const relCareers = html.match(/href=["'](\/(?:careers|jobs)(?:\/[^"']*)?)["']/i);
    if (relCareers) {
      careersUrl = `${siteOrigin}${relCareers[1]}`;
    }
  }

  return {
    websiteStatus: 'ok',
    contactEmails,
    primaryEmail: contactEmails[0] ?? null,
    socialLinks: {
      linkedin: Array.from(linkedin).slice(0, 3),
      twitter: Array.from(twitter).slice(0, 3),
      github: Array.from(github).slice(0, 3),
    },
    careersUrl,
    detectedAts,
  };
}

async function readBoundedHtml(response: Response): Promise<string> {
  if (!response.body) {
    const txt = await response.text();
    return txt.length > MAX_HTML_BYTES ? txt.slice(0, MAX_HTML_BYTES) : txt;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let total = 0;
  let out = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      total += value.byteLength;
      if (total > MAX_HTML_BYTES) {
        out += decoder.decode(value.subarray(0, Math.max(0, value.byteLength - (total - MAX_HTML_BYTES))), { stream: false });
        await reader.cancel();
        break;
      }
      out += decoder.decode(value, { stream: true });
    }
    if (total <= MAX_HTML_BYTES) out += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return out;
}

export async function enrichCompanyWebsite(
  rawWebsite: string | null | undefined,
  options: { fetchFn?: FetchFn; dnsLookupFn?: DnsLookupFn; timeoutMs?: number } = {},
): Promise<WebsiteEnrichment> {
  const empty = (websiteStatus: WebsiteEnrichment['websiteStatus']): WebsiteEnrichment => ({
    websiteStatus,
    contactEmails: [],
    primaryEmail: null,
    socialLinks: { linkedin: [], twitter: [], github: [] },
    careersUrl: null,
    detectedAts: null,
  });

  if (!rawWebsite || !rawWebsite.trim()) return empty('missing');

  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  let currentUrl = /^https?:\/\//i.test(rawWebsite.trim())
    ? rawWebsite.trim()
    : `https://${rawWebsite.trim()}`;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return empty('fetch_error');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return empty('ssrf_blocked');
    }

    const safety = await assertSafePublicHost(parsed.hostname, options.dnsLookupFn);
    if (!safety.safe) return empty('ssrf_blocked');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(currentUrl, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' },
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return empty('fetch_error');
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      if (!res.ok) return empty('fetch_error');

      const html = await readBoundedHtml(res);
      return extractEnrichmentFromHtml(html, parsed.origin);
    } catch {
      clearTimeout(timer);
      return empty('fetch_error');
    }
  }

  return empty('fetch_error');
}

export function buildYcCompanyRecord(
  raw: RawYcCompany,
  enrichment: WebsiteEnrichment,
  scrapedAt: string,
): YcCompanyRecord {
  const launchedAt =
    typeof raw.launched_at === 'number' && raw.launched_at > 0
      ? new Date(raw.launched_at * 1000).toISOString()
      : null;

  return {
    recordType: 'yc_company',
    ycId: raw.id,
    name: raw.name,
    slug: raw.slug,
    ycProfileUrl: raw.url || `https://www.ycombinator.com/companies/${encodeURIComponent(raw.slug)}`,
    batch: raw.batch?.trim() || null,
    batchCode: normalizeBatchCode(raw.batch),
    status: raw.status?.trim() || null,
    stage: raw.stage?.trim() || null,
    oneLiner: raw.one_liner?.trim() || null,
    description: raw.long_description?.trim() || null,
    website: raw.website?.trim() || null,
    logoUrl: raw.small_logo_thumb_url?.trim() || null,
    industry: raw.industry?.trim() || null,
    subindustry: raw.subindustry?.trim() || null,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    location: raw.all_locations?.trim() || null,
    regions: Array.isArray(raw.regions) ? raw.regions : [],
    teamSize: typeof raw.team_size === 'number' ? raw.team_size : null,
    isHiring: Boolean(raw.isHiring),
    topCompany: Boolean(raw.top_company),
    nonprofit: Boolean(raw.nonprofit),
    launchedAt,
    websiteStatus: enrichment.websiteStatus,
    primaryEmail: enrichment.primaryEmail,
    contactEmails: enrichment.contactEmails,
    socialLinks: enrichment.socialLinks,
    careersUrl: enrichment.careersUrl,
    detectedAts: enrichment.detectedAts,
    scrapedAt,
  };
}
