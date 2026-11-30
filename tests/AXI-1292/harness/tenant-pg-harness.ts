/**
 * AXI-1305 (epic AXI-1292, Wave 2) — live-DB cross-tenant harness, Part A.
 *
 * EXTENDS, rather than parallels, axiome-back's AXI-1156 live-DB harness:
 * same doctrine (a Prisma/app-layer fake cannot express a database
 * constraint — AXI-1156's own header), same explicit opt-in gate
 * (`RUN_TENANT_HARNESS=1`, never derived from a URL already on disk), same
 * "CI provisions the database, the harness just points at it" shape. It
 * lives in `axiome-e2e-testing` rather than `axiome-back` because its
 * boundary (per the epic's wave-2 dispatch) is the CROSS-TENANT credential
 * and count-parity proof, not a single service's Prisma-constraint proof —
 * and because the final, Part-B form of FR20 goes "through the real
 * gateway", which is this repo's job, not a unit-test harness's.
 *
 * Topology under test (§7.2/§9.1 of the Tenant Segregation feature doc): one
 * shared Postgres instance, one DATABASE per tenant, a least-privilege
 * `<tenant>_app` role per tenant (mirrors AXI-1301's `db-app` vs `db-owner`
 * split — `db-app` is the only role a runtime ever assumes; `db-owner` is for
 * migrations only). This harness creates that shape against an EPHEMERAL
 * Postgres the caller already started (CI service container, or
 * `scripts/tenant-harness-local-pg.sh` locally) and connects as an ordinary
 * admin user — it never touches a shared/demo database (NFR6 safety rule).
 *
 * What this harness does NOT do:
 *  - route a request through the real gateway/organization-service over a
 *    real RMQ transport — that is now AC2's "real stack" half,
 *    `AXI-1305-tenant-isolation-rpc.spec.ts` + `harness/rpc-stack-harness.ts`,
 *    once AXI-1302/AXI-1303 merged;
 *  - read a real control-plane `TenantRegistry` row — `TenantRegistryRow`
 *    below is a LOCAL simulation (no connection to a control-plane database),
 *    kept field-for-field aligned with the REAL Prisma model
 *    (`apps/control-plane/src/prisma/schema.prisma`, `model TenantRegistry`)
 *    so a reader comparing the two never has to reconcile a renamed/missing
 *    field — only `databaseRef`/`status` are exercised by Part A's own
 *    assertions; the rest are carried for shape fidelity.
 */
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';

export interface TenantFixture {
  /** Logical tenant id, e.g. `t-test-1305-ab12cd` — the registry/display id. */
  tenantId: string;
  /** Postgres-safe slug derived from tenantId (lowercase, underscores only). */
  slug: string;
  dbName: string;
  appRole: string;
  appPassword: string;
  ownerRole: string;
  ownerPassword: string;
}

/**
 * Field-for-field mirror of the real control-plane `TenantRegistry` Prisma
 * model (`apps/control-plane/src/prisma/schema.prisma`) — not a connection to
 * that database (see the file header). `TenantStatus` carries all four real
 * enum members even though this harness only ever produces `active`, so a
 * caller narrowing on status sees the same closed set the real column does.
 */
export type TenantStatus = 'provisioning' | 'active' | 'suspended' | 'offboarding';

export interface TenantRegistryRow {
  tenantId: string;
  organizationId: string;
  displayName: string;
  databaseRef: { host: string; dbName: string; secretRef: string; sslMode: 'disable' } | null;
  bucketRef: string | null;
  credentialRef: string | null;
  kmsKeyRef: string | null;
  residency: string;
  contractRef: string | null;
  status: TenantStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface TenantHarnessOptions {
  /** Superuser/admin connection string to the ephemeral Postgres instance. */
  adminUrl: string;
  storyKey?: string;
  tenantCount?: number;
}

export interface TenantHarness {
  tenants: TenantFixture[];
  registryRows: TenantRegistryRow[];
  /** Opens a client connecting AS the given tenant's app role to the given database. */
  connectAs(tenant: TenantFixture, targetDbName: string): Promise<Client>;
  /** Reads back the seeded row count for a tenant's own seed table. */
  seedRowCount(tenant: TenantFixture): Promise<number>;
  /** Drops every database/role this harness created, then disposes the admin client. */
  teardown(): Promise<void>;
}

const RANDOM_SUFFIX_BYTES = 4;

export function harnessIdPrefix(storyKey: string): string {
  return `t_test_${storyKey.toLowerCase().replace(/-/g, '_')}_`;
}

const SAFE_IDENTIFIER = /^[a-z][a-z0-9_]*$/;

/**
 * Every identifier this harness ever interpolates into DDL/GRANT (Postgres
 * gives no parameterized form for either) is internally generated from a
 * hex suffix — never caller- or user-supplied — but this assertion is the
 * one gate that makes that an enforced invariant rather than a comment.
 */
function assertSafeIdentifier(identifier: string): string {
  if (!SAFE_IDENTIFIER.test(identifier)) {
    throw new Error(`refusing to use unsafe SQL identifier: ${identifier}`);
  }
  return identifier;
}

function slugFor(storyKey: string): string {
  const suffix = randomBytes(RANDOM_SUFFIX_BYTES).toString('hex');
  return assertSafeIdentifier(`${harnessIdPrefix(storyKey)}${suffix}`);
}

function tenantIdFor(slug: string, storyKey: string): string {
  // Logical id keeps the owner-mandated hyphenated shape (`t-test-1305-<rand>`);
  // the Postgres identifier (`slug`) is the underscored, lowercase-only form.
  const random = slug.slice(harnessIdPrefix(storyKey).length);
  return `t-test-${storyKey.replace(/^AXI-/i, '')}-${random}`;
}

async function withAdminClient<T>(adminUrl: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function provisionTenant(admin: Client, storyKey: string): Promise<TenantFixture> {
  const slug = slugFor(storyKey);
  const tenantId = tenantIdFor(slug, storyKey);
  const dbName = slug;
  const ownerRole = `${slug}_owner`;
  const appRole = `${slug}_app`;
  const ownerPassword = randomBytes(16).toString('hex');
  const appPassword = randomBytes(16).toString('hex');

  // Least-privilege roles: owner can create objects (migration-time only in
  // the real system — AXI-1301's `db-owner`); app can only CONNECT + use the
  // seed table (AXI-1301's `db-app`, the only role a runtime ever assumes).
  await admin.query(`CREATE ROLE ${ownerRole} LOGIN PASSWORD '${ownerPassword}'`);
  await admin.query(`CREATE ROLE ${appRole} LOGIN PASSWORD '${appPassword}'`);
  await admin.query(`CREATE DATABASE ${dbName} OWNER ${ownerRole}`);
  // Nobody connects to a tenant's database by default — not even another
  // tenant's own app role, and not PUBLIC. Each grant below is explicit.
  await admin.query(`REVOKE ALL ON DATABASE ${dbName} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT ON DATABASE ${dbName} TO ${appRole}`);

  return { tenantId, slug, dbName, appRole, appPassword, ownerRole, ownerPassword };
}

async function seedTenantData(adminUrl: string, tenant: TenantFixture): Promise<void> {
  const tenantDbUrl = withDatabase(adminUrl, tenant.dbName);
  await withAdminClient(tenantDbUrl, async (client) => {
    await client.query(`CREATE TABLE seed_rows (id serial PRIMARY KEY, payload text NOT NULL)`);
    // Identifiers (table/role names) can never be parameterized in DDL/GRANT;
    // every one used here is internally generated (slugFor's hex suffix,
    // asserted safe below), never caller/user input. Row VALUES are.
    await client.query('INSERT INTO seed_rows (payload) VALUES ($1), ($2)', [
      `${tenant.tenantId}-row-1`,
      `${tenant.tenantId}-row-2`,
    ]);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${tenant.appRole}`);
    await client.query(`GRANT SELECT ON seed_rows TO ${tenant.appRole}`);
  });
}

function withDatabase(adminUrl: string, dbName: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

function withCredentials(adminUrl: string, user: string, password: string): string {
  const url = new URL(adminUrl);
  url.username = user;
  url.password = password;
  return url.toString();
}

async function dropTenant(admin: Client, tenant: TenantFixture): Promise<void> {
  // Terminate any lingering backends first — a connected app-role session
  // would otherwise block DROP DATABASE.
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [tenant.dbName],
  );
  await admin.query(`DROP DATABASE IF EXISTS ${tenant.dbName}`);
  await admin.query(`DROP ROLE IF EXISTS ${tenant.appRole}`);
  await admin.query(`DROP ROLE IF EXISTS ${tenant.ownerRole}`);
}

/**
 * Spins up `tenantCount` (default 2) tenant databases + least-privilege
 * roles + seed data against an already-running ephemeral Postgres instance,
 * and returns a handle carrying its own `teardown()` — the owner's
 * try/finally rule (every test tenant destroyed, pass or fail) is on the
 * CALLER: always `await harness.teardown()` in a `finally`/`afterAll`.
 */
export async function createTenantHarness(options: TenantHarnessOptions): Promise<TenantHarness> {
  const storyKey = options.storyKey ?? 'AXI-1305';
  const tenantCount = options.tenantCount ?? 2;
  const admin = new Client({ connectionString: options.adminUrl });
  await admin.connect();

  const tenants: TenantFixture[] = [];
  for (let i = 0; i < tenantCount; i += 1) {
    const tenant = await provisionTenant(admin, storyKey);
    await seedTenantData(options.adminUrl, tenant);
    tenants.push(tenant);
  }

  const registryRows: TenantRegistryRow[] = tenants.map((tenant) => {
    const now = new Date();
    return {
      tenantId: tenant.tenantId,
      // This harness never creates a control-plane organization row — the
      // owner organization id is simulated 1:1 with the tenant id, exactly
      // like `create-local-tenant.sh`'s own `ORGANIZATION_ID`/`TENANT_ID`
      // pair in the local-dev flow this mirrors.
      organizationId: tenant.tenantId,
      displayName: tenant.tenantId,
      databaseRef: { host: '127.0.0.1', dbName: tenant.dbName, secretRef: `env:TENANT_${tenant.slug.toUpperCase()}_DB`, sslMode: 'disable' },
      bucketRef: null,
      credentialRef: null,
      kmsKeyRef: null,
      residency: 'local',
      contractRef: null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
  });

  const connectAs = async (tenant: TenantFixture, targetDbName: string): Promise<Client> => {
    const connUrl = withCredentials(withDatabase(options.adminUrl, targetDbName), tenant.appRole, tenant.appPassword);
    const client = new Client({ connectionString: connUrl, connectionTimeoutMillis: 3000 });
    await client.connect();
    return client;
  };

  return {
    tenants,
    registryRows,
    connectAs,
    async seedRowCount(tenant) {
      const client = await connectAs(tenant, tenant.dbName);
      try {
        const result = await client.query('SELECT count(*)::int AS count FROM seed_rows');
        return result.rows[0].count as number;
      } finally {
        await client.end();
      }
    },
    async teardown() {
      try {
        for (const tenant of tenants) {
          await dropTenant(admin, tenant);
        }
      } finally {
        await admin.end();
      }
    },
  };
}
