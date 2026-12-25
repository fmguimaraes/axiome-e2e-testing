import { adminApi } from '../../tests/AXI-1400/harness/api';
import { ensureTenant } from '../../tests/AXI-1400/harness/seed';
import { throwawayStackRefusal } from '../../tests/AXI-2913/harness/fixture-governance';

/**
 * AXI-3194 (epic AXI-2913 — FR130; @SI-042). The acceptance stack's seed, run once by
 * e2e-entrypoint.sh before Playwright starts: the shared tenant, created ONCE so that parallel
 * workers never race "find, else create" on an empty database. Over the product API only; no SQL,
 * no governance act. It refuses to write unless all three throwaway proofs hold, so it can never
 * seed the shared demo.
 */
const refusal = await throwawayStackRefusal();
if (refusal) {
  console.error(`[seed] REFUSING to write: ${refusal}`);
  process.exit(64);
}
const api = await adminApi();
const tenant = await ensureTenant(api);
if (!tenant.orgId || !tenant.workspaceId || !tenant.projectId) {
  throw new Error(`[seed] incomplete tenant ${JSON.stringify(tenant)}`);
}
console.log(`[seed] tenant ready: workspace ${tenant.workspaceId}, project ${tenant.projectId}`);
await api.ctx.dispose();
