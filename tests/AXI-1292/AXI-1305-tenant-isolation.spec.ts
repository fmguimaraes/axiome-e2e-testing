import { test, expect } from '@playwright/test';
import { createTenantHarness, type TenantHarness } from './harness/tenant-pg-harness';
import { sweepLeftoverTenants } from './harness/sweep';

/**
 * AXI-1305 (epic AXI-1292, Wave 2) — Part A of the live-DB cross-tenant
 * harness (FR20, NFR3 — @SI-042). manual-e2e/AXI-1292-Tenant-Segregation-Phase-2.md.
 *
 * Opt-in, exactly like AXI-1156 (axiome-back/jest.livedb.config.ts): skips
 * unless `RUN_TENANT_HARNESS=1` is explicitly set, never derived from the
 * presence of `TENANT_HARNESS_ADMIN_URL` alone (the same import-time-dotenv
 * trap AXI-1156's header warns about). `TENANT_HARNESS_ADMIN_URL` must point
 * at an EPHEMERAL Postgres instance this run owns — a CI service container,
 * or `scripts/tenant-harness-local-pg.sh start` locally — never the shared
 * demo Postgres.
 *
 * Scope: credential-crossing checks that need NO routing code (AXI-1302 has
 * not merged) — DB-level proof that a tenant's own least-privilege app role
 * cannot reach another tenant's database. The "through the real gateway"
 * half of FR20/AC2 is Part B.
 */

const RUN = process.env.RUN_TENANT_HARNESS === '1';
test.skip(!RUN, 'opt-in: set RUN_TENANT_HARNESS=1 and TENANT_HARNESS_ADMIN_URL (see scripts/tenant-harness-local-pg.sh)');

test.describe.configure({ mode: 'serial', timeout: 60_000 });

let harness: TenantHarness;

test.beforeAll(async () => {
  const adminUrl = process.env.TENANT_HARNESS_ADMIN_URL;
  if (!adminUrl) {
    throw new Error('RUN_TENANT_HARNESS=1 requires TENANT_HARNESS_ADMIN_URL to be set');
  }
  harness = await createTenantHarness({ adminUrl, storyKey: 'AXI-1305', tenantCount: 2 });
});

test.afterAll(async () => {
  // Owner teardown rule: every test tenant destroyed when the run ends, pass
  // or fail. harness.teardown() is the primary path; the sweep below is the
  // belt-and-suspenders proof that nothing of THIS story's prefix survives
  // even if an individual drop above silently no-ops.
  await harness?.teardown();
  const adminUrl = process.env.TENANT_HARNESS_ADMIN_URL;
  if (adminUrl) {
    const swept = await sweepLeftoverTenants(adminUrl, 'AXI-1305');
    expect(swept.droppedDatabases, 'teardown should have left nothing for the sweep to find').toEqual([]);
    expect(swept.droppedRoles, 'teardown should have left nothing for the sweep to find').toEqual([]);
  }
});

test('FR20 (AXI-1305.A1) — the harness seeds ≥2 distinct tenant databases with their own data', async () => {
  expect(harness.tenants.length).toBeGreaterThanOrEqual(2);
  const [tenantA, tenantB] = harness.tenants;
  expect(tenantA.dbName).not.toBe(tenantB.dbName);

  const countA = await harness.seedRowCount(tenantA);
  const countB = await harness.seedRowCount(tenantB);
  expect(countA).toBe(2);
  expect(countB).toBe(2);
});

test('FR20 NFR3 (AXI-1305.A2) — tenant A app role cannot CONNECT to tenant B database', async () => {
  const [tenantA, tenantB] = harness.tenants;
  await expect(harness.connectAs(tenantA, tenantB.dbName)).rejects.toThrow();
});

test('FR20 NFR3 (AXI-1305.A3) — tenant B app role cannot CONNECT to tenant A database (symmetric)', async () => {
  const [tenantA, tenantB] = harness.tenants;
  await expect(harness.connectAs(tenantB, tenantA.dbName)).rejects.toThrow();
});

test('FR20 (AXI-1305.A4) — each tenant app role CAN connect to and read its own database (sanity: isolation, not a broken role)', async () => {
  const [tenantA, tenantB] = harness.tenants;
  const client = await harness.connectAs(tenantA, tenantA.dbName);
  try {
    const result = await client.query('SELECT count(*)::int AS count FROM seed_rows');
    expect(result.rows[0].count).toBe(2);
  } finally {
    await client.end();
  }
  const clientB = await harness.connectAs(tenantB, tenantB.dbName);
  try {
    const result = await clientB.query('SELECT count(*)::int AS count FROM seed_rows');
    expect(result.rows[0].count).toBe(2);
  } finally {
    await clientB.end();
  }
});

test('AC10 (AXI-1305.A5) — registry rows resolved for both tenants carry distinct databaseRef.dbName (simulated local registry)', async () => {
  expect(harness.registryRows.length).toBe(harness.tenants.length);
  const names = harness.registryRows.map((row) => {
    expect(row.databaseRef, `${row.tenantId} should carry a databaseRef — an active tenant always does`).not.toBeNull();
    return row.databaseRef!.dbName;
  });
  expect(new Set(names).size).toBe(names.length);
});
