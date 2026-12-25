import { test, expect } from '@playwright/test';
import { adminApi, asList, type Api } from '../AXI-1400/harness/api';
import { systemRuleCatalogue, type CatalogueRow } from '../AXI-1762/seeded-rule-approval';

/**
 * AXI-3194 (epic AXI-2913 — FR129, FR68, AC21; @SI-042 @SI-017 @SI-048). Manual-e2e A13-1
 * (`axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A13): after a boot on this
 * build, the rule library lists the spec rules (AXI-2934) under codes `STAT-INT-nn`, `MIC-INT-nn`,
 * `STAT-SUM-nn`, `IMM-STR-nn` and `IMM-FEA-nn`, each `checked` or `draft` (never published),
 * authored by Claude, with its acquisition record(s) on the rule page.
 *
 * Read-only: nothing is approved, published or written. The library is read through the same
 * paged system-catalogue reader every carrier lookup uses (never "the first page").
 */

const TAGS = { tag: ['@SI-042', '@SI-017', '@SI-048'] };
const SPEC_SEED_TAG = 'spec-seed:';
const SPEC_CODE = /^(STAT-INT|MIC-INT|STAT-SUM|IMM-STR|IMM-FEA)-\d{2}$/;
/** FR68: the 23 spec rules AXI-2934 seeds (17 interpret, 2 summary, 1 stratify, 3 feature). */
const SPEC_RULE_COUNT = 23;
/**
 * FR68 writes "one rule_acquisition row per cited basis". The two FR69 rank-test verdict rules are
 * platform doctrine with no cited basis (`acquisitions: []` in AXI-2934's spec-seed-interpret-rules),
 * so they carry none — checked on the isolated run, 2026-12-24. Every other spec rule cites one or more.
 */
const NO_CITED_BASIS = new Set(['spec-seed:stat-int-mann-whitney-verdict', 'spec-seed:stat-int-kruskal-wallis-verdict']);
const citesNoBasis = (row: CatalogueRow) => (row.tags ?? []).some((tag) => NO_CITED_BASIS.has(tag));

let api: Api;
let specRules: CatalogueRow[];

const isSpecSeed = (row: CatalogueRow) => (row.tags ?? []).some((tag) => tag.startsWith(SPEC_SEED_TAG));

test.describe.serial('AXI-3194 A13-1 — the spec rules are in the library, unpublished', () => {
  test.beforeAll(async () => {
    api = await adminApi();
    const catalogue = await systemRuleCatalogue(async (path: string) => {
      const res = await api.get(path);
      if (res.status >= 300) throw new Error(`${path} → ${res.status}: ${JSON.stringify(res.body)}`);
      return res.body;
    });
    specRules = catalogue.filter(isSpecSeed);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-3194 A13-1 FR68 — every spec rule is listed under its prefix code, checked or draft, never published', TAGS, async () => {
    expect(specRules.map((r) => r.code).sort(), 'the 23 spec seeds').toHaveLength(SPEC_RULE_COUNT);
    for (const rule of specRules) {
      expect(rule.code, `${rule.code} uses a spec prefix`).toMatch(SPEC_CODE);
      expect(['checked', 'draft'], `${rule.code} status`).toContain(rule.status);
      const detail = (await api.get(`/api/v1/rules/${rule.id}`)).body;
      expect(detail.servedVersion ?? null, `${rule.code} is not served`).toBeNull();
      expect(detail.authorKind, `${rule.code} is authored by Claude`).toBe('claude');
    }
    // Every prefix the spec names is present.
    for (const prefix of ['STAT-INT', 'MIC-INT', 'STAT-SUM', 'IMM-STR', 'IMM-FEA']) {
      expect(specRules.some((r) => r.code.startsWith(`${prefix}-`)), `${prefix}-nn present`).toBe(true);
    }
  });

  test('AXI-3194 A13-1 FR68 — one acquisition record per cited basis, shown on the rule page', TAGS, async ({ page }) => {
    const missing: string[] = [];
    for (const rule of specRules) {
      const records = asList((await api.get(`/api/v1/rules/${rule.id}/acquisitions`)).body);
      if (citesNoBasis(rule)) expect(records, `${rule.code} cites no basis (FR69)`).toEqual([]);
      else if (records.length === 0) missing.push(rule.code);
    }
    expect(missing, 'spec rules with a cited basis but no acquisition record').toEqual([]);
    const cited = specRules.filter((r) => !citesNoBasis(r)).sort((a, b) => a.code.localeCompare(b.code))[0];
    await page.goto(`/rules/${cited.id}`);
    await expect(page.getByText(cited.code).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/acquisition/i).first()).toBeVisible({ timeout: 30_000 });
  });
});
