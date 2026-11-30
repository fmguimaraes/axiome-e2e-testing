/**
 * AXI-1305 — sweep helper (owner teardown rule 2026-11-30: "kill testing new
 * tenant once finished"; a sweep removes leftovers with the prefix from YOUR
 * OWN containers only, never shared ones).
 *
 * `createTenantHarness(...).teardown()` is the primary, synchronous cleanup
 * path and should leave nothing behind on its own. This sweep is the SAFETY
 * NET for a run that crashed before its `finally`/`afterAll` ran (a killed
 * process, a CI job cancellation) — it connects ONLY to the admin URL it is
 * given (the harness's own ephemeral Postgres instance; never a shared/demo
 * one — NFR6) and drops every database/role whose name carries this story's
 * harness prefix.
 */
import { Client } from 'pg';
import { harnessIdPrefix } from './tenant-pg-harness';

export interface SweepResult {
  droppedDatabases: string[];
  droppedRoles: string[];
}

export async function sweepLeftoverTenants(adminUrl: string, storyKey = 'AXI-1305'): Promise<SweepResult> {
  const prefix = harnessIdPrefix(storyKey);
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const databases = await client.query<{ datname: string }>(
      `SELECT datname FROM pg_database WHERE datname LIKE $1`,
      [`${prefix}%`],
    );
    const droppedDatabases: string[] = [];
    for (const row of databases.rows) {
      await client.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [row.datname],
      );
      await client.query(`DROP DATABASE IF EXISTS "${row.datname}"`);
      droppedDatabases.push(row.datname);
    }

    const roles = await client.query<{ rolname: string }>(
      `SELECT rolname FROM pg_roles WHERE rolname LIKE $1`,
      [`${prefix}%`],
    );
    const droppedRoles: string[] = [];
    for (const row of roles.rows) {
      await client.query(`DROP ROLE IF EXISTS "${row.rolname}"`);
      droppedRoles.push(row.rolname);
    }

    return { droppedDatabases, droppedRoles };
  } finally {
    await client.end();
  }
}
