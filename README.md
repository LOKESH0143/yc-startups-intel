# Y Combinator Startups, Hiring & Contact Enricher (`yc-startups-intel`)

Filter **`6,400+` Y Combinator startups** by batch (`W26`, `F26`, `S25`, `W27`, etc.), industry, AI/SaaS tags, hiring status, location, and team size — with optional **live website enrichment** (contact emails, LinkedIn/X/GitHub links, careers URL, and detected ATS like Greenhouse/Lever/Ashby) in one fast, **browserless API call**.

Runs in **`256 MB` RAM** (`minMemoryMbytes: 256`) with DNS-validated SSRF protection — built for VCs, B2B sales/SDR teams, recruiters, **n8n** workflows, and AI agents via **Apify MCP (`mcp.apify.com`)**.

---

## Transparent Pay-Per-Event (PPE) Pricing

| PPE Event | Free / Base | Bronze (10% off) | Silver (20% off) | Gold (30% off) | Description |
|---|---|---|---|---|---|
| `company-extracted` *(Primary)* | **`$0.005`** (`$5.00 / 1k`) | `$0.0045` (`$4.50 / 1k`) | `$0.0040` (`$4.00 / 1k`) | `$0.0035` (`$3.50 / 1k`) | Charged once per matched & emitted YC company record |
| `apify-actor-start` | `$0.0001` / run | `$0.0001` / run | `$0.0001` / run | `$0.0001` / run | Standard Actor run startup fee |

- **Filters Apply Before Billing:** You only pay for matched startups emitted up to `maxCompanies`.
- **Hard Budget Enforcement:** Halts immediately when Apify’s `maxTotalChargeUsd` cap (`eventChargeLimitReached: true`) is reached.

---

## Key Capabilities

1. **Full 6,400+ YC Startup Directory Filtering**
   - Supports short batch codes (`W26`, `S25`, `F26`, `W27`) and full batch names (`Winter 2026`, `Fall 2026`).
   - Filter by `industries`, `tags`, `status` (`Active`, `Public`, `Acquired`, `Inactive`, `all`), `hiringOnly`, `topCompaniesOnly`, `keywordFilter`, `locationFilter`, `minTeamSize`, and `maxTeamSize`.

2. **Live Website Contact & ATS Enrichment (`enrichWebsites: true`)**
   - Visits each matched startup’s homepage (bounded `1.5 MB` read, SSRF-hardened) to extract `primaryEmail`, `contactEmails`, `socialLinks` (`linkedin`, `twitter`, `github`), `careersUrl`, and `detectedAts` (`greenhouse`, `lever`, `ashby`, `workable`, `wellfound`).

---

## Input Example

```json
{
  "batches": ["F26", "W26"],
  "tags": ["AI", "B2B"],
  "status": "Active",
  "hiringOnly": true,
  "maxCompanies": 50,
  "enrichWebsites": true
}
```

### Input Parameters

| Field | Type | Default | Description |
|---|---|---|---|
| `batches` | `string[]` | `["F26", "W26"]` | Short codes (`W26`, `S25`) or full batch names (`Winter 2026`). Empty = all batches. |
| `industries` | `string[]` | `[]` | Substring filter on `industry` / `subindustry`. |
| `tags` | `string[]` | `[]` | Substring filter on YC tags (`AI`, `SaaS`, `Fintech`, etc.). |
| `status` | `string` | `"Active"` | `Active` \| `all` \| `Public` \| `Acquired` \| `Inactive`. |
| `hiringOnly` | `boolean` | `false` | Return only YC companies actively marked as hiring. |
| `topCompaniesOnly` | `boolean` | `false` | Return only YC Top Companies. |
| `keywordFilter` | `string` | `null` | Case-insensitive match across name, one-liner, description, industry, and tags. |
| `locationFilter` | `string` | `null` | Substring match across locations and regions. |
| `minTeamSize` / `maxTeamSize` | `integer` | `null` | Optional team size range filters. |
| `maxCompanies` | `integer` | `50` | Max matched companies (`1..5000`), sorted newest launched first. |
| `enrichWebsites` | `boolean` | `true` | Extract live emails, socials, careers URL, and ATS from each homepage. |

---

## Output Example (`recordType: "yc_company"`)

```json
{
  "recordType": "yc_company",
  "ycId": 45321,
  "name": "Infinilearn",
  "slug": "infinilearn",
  "ycProfileUrl": "https://www.ycombinator.com/companies/infinilearn",
  "batch": "Winter 2027",
  "batchCode": "W27",
  "status": "Active",
  "stage": "Early",
  "oneLiner": "Infinilearn is a math RPG for 3rd–9th graders.",
  "website": "http://infinilearn.com",
  "industry": "Education",
  "tags": ["Education", "Gaming"],
  "teamSize": 4,
  "isHiring": true,
  "topCompany": false,
  "websiteStatus": "ok",
  "primaryEmail": "founders@infinilearn.com",
  "contactEmails": ["founders@infinilearn.com"],
  "socialLinks": {
    "linkedin": ["https://linkedin.com/company/infinilearn"],
    "twitter": ["https://x.com/infinilearn"],
    "github": []
  },
  "careersUrl": "https://jobs.ashbyhq.com/infinilearn",
  "detectedAts": "ashby",
  "scrapedAt": "2026-12-05T16:45:00.000Z"
}
```

---

## Use with AI Agents via Apify MCP (`mcp.apify.com`)

```json
{
  "mcpServers": {
    "apify": {
      "url": "https://mcp.apify.com?actors=lokesh_chikkula/yc-startups-intel",
      "headers": {
        "Authorization": "Bearer YOUR_APIFY_API_TOKEN"
      }
    }
  }
}
```

---

## Use with n8n (`New YC Batch Hiring Leads → Google Sheets`)

Import [`n8n-yc-startups-leads.json`](https://github.com/LOKESH0143/yc-startups-intel/blob/main/templates/n8n-yc-startups-leads.json) to pull newly launched YC startups with verified contact emails & detected ATS boards into Google Sheets.

---

## FAQ

- **Can I run it without visiting company websites for ultra-fast filtering?** Yes — set `enrichWebsites: false` to filter and export hundreds of YC startups in ~2 seconds.
- **How do short batch codes like `W26` work?** Both `"W26"` and `"Winter 2026"` (and `"F26"` / `"Fall 2026"`, `"S25"` / `"Summer 2025"`, `"X25"` / `"Spring 2025"`) normalize and match automatically.
