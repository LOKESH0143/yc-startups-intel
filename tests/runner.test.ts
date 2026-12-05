import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { runYcStartupsIntel } from '../src/runner.js';
import type { FetchFn, YcCompanyRecord } from '../src/types.js';
import {
  extractEnrichmentFromHtml,
  filterAndSortYcCompanies,
  normalizeActorInput,
  normalizeBatchCode,
} from '../src/yc-client.js';

const publicDns = async () => ['93.184.216.34'];

function assertMatchesDatasetSchema(records: YcCompanyRecord[]): void {
  const schemaPath = new URL('../../.actor/dataset_schema.json', import.meta.url);
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as {
    fields: {
      required?: string[];
      properties: Record<string, { type: string | string[]; enum?: unknown[] }>;
    };
  };
  const props = schema.fields.properties;
  const required = schema.fields.required ?? [];

  for (const record of records) {
    const obj = record as unknown as Record<string, unknown>;
    for (const req of required) {
      assert.ok(req in obj && obj[req] !== undefined, `Missing required field ${req}`);
    }
    for (const [key, val] of Object.entries(obj)) {
      const def = props[key];
      if (!def || val === undefined) continue;
      const allowed = Array.isArray(def.type) ? def.type : [def.type];
      const matches = allowed.some((t) => {
        if (t === 'null') return val === null;
        if (t === 'string') return typeof val === 'string';
        if (t === 'boolean') return typeof val === 'boolean';
        if (t === 'number') return typeof val === 'number' && Number.isFinite(val);
        if (t === 'integer') return typeof val === 'number' && Number.isInteger(val);
        if (t === 'array') return Array.isArray(val);
        if (t === 'object') return typeof val === 'object' && val !== null && !Array.isArray(val);
        return false;
      });
      assert.ok(matches, `Field "${key}"=${JSON.stringify(val)} fails type ${JSON.stringify(def.type)}`);
    }
  }
}

describe('YC batch normalization, filters, HTML enrichment & runner', () => {
  it('normalizes short and full batch codes and filters accurately', () => {
    assert.equal(normalizeBatchCode('Winter 2026'), 'W26');
    assert.equal(normalizeBatchCode('Fall 2026'), 'F26');
    assert.equal(normalizeBatchCode('Summer 2025'), 'S25');
    assert.equal(normalizeBatchCode('Spring 2025'), 'X25');
    assert.equal(normalizeBatchCode('w26'), 'W26');

    const catalog = [
      {
        id: 1,
        name: 'Alpha AI',
        slug: 'alpha-ai',
        batch: 'Winter 2026',
        status: 'Active',
        industry: 'B2B',
        tags: ['AI', 'SaaS'],
        team_size: 12,
        isHiring: true,
        launched_at: 1790000000,
      },
      {
        id: 2,
        name: 'Old Co',
        slug: 'old-co',
        batch: 'Summer 2019',
        status: 'Acquired',
        industry: 'Consumer',
        tags: ['Marketplace'],
        team_size: 80,
        isHiring: false,
        launched_at: 1560000000,
      },
    ];

    const matched = filterAndSortYcCompanies(
      catalog,
      normalizeActorInput({ batches: ['W26'], tags: ['ai'], hiringOnly: true, minTeamSize: 5 }),
    );
    assert.equal(matched.length, 1);
    assert.equal(matched[0].slug, 'alpha-ai');
  });

  it('extracts emails, socials, and ATS boards from homepage HTML', () => {
    const html = `
      <a href="mailto:founders@alpha.ai">Email</a>
      <a href="https://www.linkedin.com/company/alpha-ai">LI</a>
      <a href="https://x.com/alphaai">X</a>
      <a href="https://jobs.ashbyhq.com/alpha-ai">Careers</a>
    `;
    const enriched = extractEnrichmentFromHtml(html, 'https://alpha.ai');
    assert.equal(enriched.primaryEmail, 'founders@alpha.ai');
    assert.equal(enriched.detectedAts, 'ashby');
    assert.equal(enriched.careersUrl, 'https://jobs.ashbyhq.com/alpha-ai');
    assert.deepEqual(enriched.socialLinks.linkedin, ['https://linkedin.com/company/alpha-ai']);
  });

  it('runs end-to-end with SSRF blocking, PPE billing, and Draft-07 schema compliance', async () => {
    const mockCatalog = [
      {
        id: 10,
        name: 'Safe Startup',
        slug: 'safe-startup',
        batch: 'Fall 2026',
        status: 'Active',
        industry: 'B2B',
        tags: ['AI'],
        website: 'https://safestartup.example.com',
        team_size: 8,
        isHiring: true,
        launched_at: 1795000000,
      },
      {
        id: 11,
        name: 'SSRF Startup',
        slug: 'ssrf-startup',
        batch: 'Fall 2026',
        status: 'Active',
        industry: 'B2B',
        tags: ['AI'],
        website: 'http://169.254.169.254/latest',
        team_size: 3,
        isHiring: true,
        launched_at: 1794000000,
      },
    ];

    const fetchFn: FetchFn = async (input) => {
      const url = String(input);
      if (url.includes('yc-oss.github.io')) {
        return new Response(JSON.stringify(mockCatalog), { status: 200 });
      }
      return new Response(
        '<html><a href="mailto:hi@safestartup.io">Hi</a><a href="https://boards.greenhouse.io/safestartup">Jobs</a></html>',
        { status: 200 },
      );
    };

    const pushed: YcCompanyRecord[] = [];
    const stats = await runYcStartupsIntel(
      { batches: ['F26'], enrichWebsites: true, maxConcurrency: 1 },
      {
        fetchFn,
        dnsLookupFn: publicDns,
        chargeFn: async ({ count }) => ({ chargedCount: count, eventChargeLimitReached: false }),
        pushDataFn: async (data) => {
          if (Array.isArray(data)) pushed.push(...data);
          else pushed.push(data);
        },
      },
    );

    assert.equal(stats.emittedCount, 2);
    assert.equal(stats.websitesEnriched, 1);
    assert.equal(stats.eventsCharged, 2);
    assert.equal(pushed[0].primaryEmail, 'hi@safestartup.io');
    assert.equal(pushed[0].detectedAts, 'greenhouse');
    assert.equal(pushed[1].websiteStatus, 'ssrf_blocked');
    assertMatchesDatasetSchema(pushed);
  });
});
