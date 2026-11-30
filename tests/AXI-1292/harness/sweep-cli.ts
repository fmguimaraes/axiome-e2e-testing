#!/usr/bin/env tsx
/**
 * AXI-1305 — manual sweep entry point: `npm run tenant-harness:sweep`.
 * Requires `TENANT_HARNESS_ADMIN_URL` pointed at the harness's own ephemeral
 * Postgres instance (never a shared/demo database — NFR6). Safe to run with
 * nothing to sweep; it only reports what it dropped, if anything.
 */
import { sweepLeftoverTenants } from './sweep';

async function main(): Promise<void> {
  const adminUrl = process.env.TENANT_HARNESS_ADMIN_URL;
  if (!adminUrl) {
    console.error('TENANT_HARNESS_ADMIN_URL is not set — refusing to sweep an unspecified instance.');
    process.exitCode = 1;
    return;
  }
  const storyKey = process.argv[2] ?? 'AXI-1305';
  const result = await sweepLeftoverTenants(adminUrl, storyKey);
  console.log(`swept ${result.droppedDatabases.length} database(s): ${result.droppedDatabases.join(', ') || '(none)'}`);
  console.log(`swept ${result.droppedRoles.length} role(s): ${result.droppedRoles.join(', ') || '(none)'}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
