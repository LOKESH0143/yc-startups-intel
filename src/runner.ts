import {
  buildYcCompanyRecord,
  enrichCompanyWebsite,
  fetchYcCatalog,
  filterAndSortYcCompanies,
  normalizeActorInput,
} from './yc-client.js';
import type {
  ActorInput,
  ChargeFn,
  DnsLookupFn,
  FetchFn,
  PushDataFn,
  RunStats,
  WebsiteEnrichment,
} from './types.js';

export interface RunnerDeps {
  fetchFn?: FetchFn;
  dnsLookupFn?: DnsLookupFn;
  chargeFn: ChargeFn;
  pushDataFn: PushDataFn;
  nowFn?: () => number;
  log?: {
    info: (msg: string) => void;
    warning: (msg: string) => void;
  };
}

function resolveAllowedCount(
  requested: number,
  result: { eventChargeLimitReached: boolean; chargedCount: number },
): number {
  if (!result.eventChargeLimitReached && result.chargedCount === 0) {
    return requested;
  }
  return Math.max(0, Math.min(requested, result.chargedCount));
}

export async function runYcStartupsIntel(
  rawInput: Partial<ActorInput> | null | undefined,
  deps: RunnerDeps,
): Promise<RunStats> {
  const input = normalizeActorInput(rawInput);
  const nowFn = deps.nowFn ?? Date.now;
  const stats: RunStats = {
    catalogTotal: 0,
    matchedCount: 0,
    emittedCount: 0,
    websitesEnriched: 0,
    eventsCharged: 0,
    chargeLimitReached: false,
  };

  const catalog = await fetchYcCatalog(deps.fetchFn, Math.max(input.requestTimeoutMs, 15000));
  stats.catalogTotal = catalog.length;

  const matched = filterAndSortYcCompanies(catalog, input);
  stats.matchedCount = matched.length;

  const targetSlice = matched.slice(0, input.maxCompanies);
  if (targetSlice.length === 0) return stats;

  let chargeLimitReached = false;
  let chargeChain: Promise<void> = Promise.resolve();

  const runSerializedCharge = async <T>(fn: () => Promise<T>): Promise<T> => {
    let result!: T;
    const next = chargeChain.then(async () => {
      result = await fn();
    });
    chargeChain = next.catch(() => {});
    await next;
    return result;
  };

  let cursor = 0;
  const skippedEnrichment: WebsiteEnrichment = {
    websiteStatus: 'skipped',
    contactEmails: [],
    primaryEmail: null,
    socialLinks: { linkedin: [], twitter: [], github: [] },
    careersUrl: null,
    detectedAts: null,
  };

  const worker = async (): Promise<void> => {
    while (true) {
      if (chargeLimitReached) return;
      const idx = cursor++;
      if (idx >= targetSlice.length) return;

      const raw = targetSlice[idx];
      const scrapedAt = new Date(nowFn()).toISOString();

      const enrichment = input.enrichWebsites
        ? await enrichCompanyWebsite(raw.website, {
            fetchFn: deps.fetchFn,
            dnsLookupFn: deps.dnsLookupFn,
            timeoutMs: input.requestTimeoutMs,
          })
        : skippedEnrichment;

      if (enrichment.websiteStatus === 'ok') {
        stats.websitesEnriched++;
      }

      const record = buildYcCompanyRecord(raw, enrichment, scrapedAt);

      const allowed = await runSerializedCharge(async () => {
        if (chargeLimitReached) return false;
        const res = await deps.chargeFn({ eventName: 'company-extracted', count: 1 });
        stats.eventsCharged += res.chargedCount;
        if (res.eventChargeLimitReached) {
          chargeLimitReached = true;
          stats.chargeLimitReached = true;
        }
        return resolveAllowedCount(1, res) > 0;
      });

      if (!allowed) return;

      await deps.pushDataFn(record);
      stats.emittedCount++;
    }
  };

  const workerCount = Math.min(input.maxConcurrency, targetSlice.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return stats;
}
