import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2289 (epic AXI-2280, owner-ruled add-on 2026-10-26) — backend runtime
 * major migration: NestJS 11 + Express 5 + Node 22 + puppeteer 25.
 *
 * Scenarios: `axiome-docs/manual-e2e/AXI-2280-CI-Robustness.md` § AXI-2289.
 *
 * Black-box runtime smoke of the behaviours the migration could silently
 * regress and that only the RUNNING image can prove (each is also pinned by a
 * unit test, named per scenario):
 *  - puppeteer 25 renders a chart into a PDF (export package, `skipCache` so a
 *    cached PNG from an older runtime can never satisfy it) — UT-PDFR-2289-*;
 *  - the audit-report bundle's `report.pdf` is a complete multi-page document
 *    (the other PdfRenderService instance — provenance — in the same process);
 *  - Express 5's default `simple` query parser is replaced by the `extended`
 *    one (`applyExpress4Compat`) — UT-COMMON-2289-001..005;
 *  - a bodyless POST still reaches the ValidationPipe as `{}` (Express 5 leaves
 *    `req.body` undefined) — UT-COMMON-2289-006/007.
 *
 * API-only and READ-mostly: the only writes are export-package rows for an
 * existing ENT059 snapshot. Run it against an ISOLATED stack serving the
 * image under test (API_BASE_URL), never the shared demo stack.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const MAG4_WS = '8946e06a-4fe6-45ee-8d9a-58f7142e803a';
// ENT059 strip/boxplot snapshot (same fixture as AXI-2243/AXI-2248/AXI-2262).
const ENT059_SNAPSHOT = '12f0abee-6f68-4153-808f-775853c7d4a3';
// C700 audit-report evidence (same fixture as AXI-2257/AXI-2263).
const C700 = { id: 'c700a6bd-e4e6-419d-b506-34190cc7fb0e', version: 1 };

let token = '';

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${token}`, 'X-Workspace-Id': MAG4_WS, ...extra };
}

function pdfInfo(path: string): Record<string, string> {
  const out = execFileSync('pdfinfo', [path]).toString('utf8');
  return Object.fromEntries(
    out
      .split('\n')
      .map((l) => l.match(/^([^:]+):\s*(.*)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => [m[1].trim(), m[2].trim()]),
  );
}

/** Embedded raster images of a PDF (`pdfimages -list`), smasks excluded. */
function pdfImages(path: string): { width: number; height: number }[] {
  const lines = execFileSync('pdfimages', ['-list', path]).toString('utf8').split('\n').slice(2);
  return lines
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => c.length > 4 && c[2] === 'image')
    .map((c) => ({ width: Number(c[3]), height: Number(c[4]) }));
}

function writeTemp(prefix: string, name: string, body: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const path = join(dir, name);
  writeFileSync(path, body);
  return path;
}

test.describe('AXI-2289 - NestJS 11 / Express 5 / puppeteer 25 runtime', { tag: ['@SI-001', '@SI-018'] }, () => {
  test.describe.configure({ timeout: 240_000 });

  test.beforeAll(async () => {
    const res = await fetch(apiUrl('/api/v1/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.E2E_ADMIN_EMAIL?.trim() || 'admin@cro-one.com',
        password: process.env.E2E_ADMIN_PASSWORD?.trim() || 'admin',
      }),
    });
    expect(res.status, 'admin login').toBeLessThan(300);
    token = ((await res.json()) as { accessToken: string }).accessToken;
  });

  test('AC-2289-1 @SI-018: a fresh (skipCache) pdf_only export renders the chart into a complete PDF via puppeteer 25', async () => {
    // A chart spec that belongs to the snapshot (render-charts lists them).
    const list = await fetch(apiUrl('/api/v1/exports/render-charts'), {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ snapshotId: ENT059_SNAPSHOT, page: 1, limit: 1 }),
    });
    expect(list.status, 'render-charts list').toBeLessThan(300);
    const specId = ((await list.json()) as { charts: { specId: string }[] }).charts[0]?.specId;
    expect(specId, 'the ENT059 snapshot has at least one chart spec').toBeTruthy();

    const created = await fetch(apiUrl('/api/v1/exports/packages'), {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ snapshotId: ENT059_SNAPSHOT, packageType: 'pdf_only', selectedSpecIds: [specId], skipCache: true }),
    });
    expect(created.status, `create package: ${created.status}`).toBeLessThan(300);
    const pkgId = ((await created.json()) as { id: string }).id;

    let pdf = Buffer.alloc(0);
    await expect
      .poll(
        async () => {
          const res = await fetch(apiUrl(`/api/v1/exports/packages/${pkgId}/download`), { headers: headers() });
          if (res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('pdf')) return false;
          pdf = Buffer.from(await res.arrayBuffer());
          return true;
        },
        { timeout: 180_000, intervals: [3_000] },
      )
      .toBe(true);

    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const path = writeTemp('axi-2289-pkg-', 'package.pdf', pdf);
    const info = pdfInfo(path);
    expect(info.Creator, 'rendered by headless Chrome (puppeteer), not a fallback').toMatch(/HeadlessChrome/);
    expect(Number(info.Pages)).toBeGreaterThanOrEqual(1);
    // The chart itself is embedded as a raster: a blank/partial render (the
    // networkidle0 removal, or a browser that never launched) has none.
    const charts = pdfImages(path).filter((img) => img.width >= 1000 && img.height >= 600);
    expect(charts.length, `chart raster embedded in the PDF: ${JSON.stringify(pdfImages(path))}`).toBeGreaterThanOrEqual(1);
  });

  test('AC-2289-2 @SI-018: the audit-report bundle ships a complete multi-page report.pdf', async () => {
    const res = await fetch(
      apiUrl(`/api/v1/view-analyses/evidences/${C700.id}/versions/${C700.version}/audit-report`),
      { headers: headers() },
    );
    expect(res.status, 'audit-report download').toBe(200);
    const zip = writeTemp('axi-2289-bundle-', 'bundle.zip', Buffer.from(await res.arrayBuffer()));
    const out = join(zip, '..', 'x');
    execFileSync('unzip', ['-q', zip, '-d', out]);
    const pdfPath = join(out, 'report.pdf');
    const pdf = readFileSync(pdfPath);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const info = pdfInfo(pdfPath);
    expect(info.Creator).toMatch(/HeadlessChrome/);
    expect(Number(info.Pages), 'report.pdf is multi-page (not truncated at page 1)').toBeGreaterThanOrEqual(2);
    // The LAST section of report.md is present in the PDF text: a render cut
    // short by an early `load`-only settle would lose the tail first.
    const text = execFileSync('pdftotext', [pdfPath, '-']).toString('utf8');
    const md = readFileSync(join(out, 'report.md'), 'utf8');
    expect(md).toContain('Appendix');
    expect(text).toContain('Appendix');
  });

  test('AC-2289-3 @SI-001: a bracketed list-filter param (`search[]=`) is parsed by the EXTENDED query parser', async () => {
    // Express 5's default `simple` parser keeps `search[]` as a literal key,
    // which the whitelisting ValidationPipe rejects as an unknown property;
    // the restored `extended` parser turns it into `search: ['x']`, which the
    // DTO rejects as not-a-string. The message tells the two parsers apart.
    const bracketed = await fetch(apiUrl('/api/v1/organizations?search%5B%5D=x'), { headers: headers() });
    expect(bracketed.status).toBe(400);
    const message = JSON.stringify(((await bracketed.json()) as { message: unknown }).message);
    expect(message).toContain('search must be a string');
    expect(message).not.toContain('should not exist');

    const plain = await fetch(apiUrl('/api/v1/organizations?search=x'), { headers: headers() });
    expect(plain.status, 'the same list filter with a plain param').toBe(200);
  });

  test('AC-2289-4 @SI-001: a POST with NO body reaches validation as {} (400 naming the fields, never a 500)', async () => {
    for (const path of ['/api/v1/auth/login', '/api/v1/exports/packages']) {
      const res = await fetch(apiUrl(path), { method: 'POST', headers: path.includes('auth') ? {} : headers() });
      expect(res.status, `${path} bodyless POST`).toBe(400);
      const body = (await res.json()) as { message: string[] };
      expect(Array.isArray(body.message), `${path}: field-level validation messages`).toBe(true);
      expect(body.message.length).toBeGreaterThan(0);
    }
  });
});
