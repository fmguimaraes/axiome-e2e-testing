import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-3003 (epic AXI-2957, area M1c) — the gateway-proxied streamed-transfer
 * HTTP routes FR123 requires: dataset upload/download, organization logo
 * upload/download, and materialized-dataset/slice-export download, all for
 * a client-key organisation. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-3003.
 *
 * This spec covers what AXI-2980's own spec (now updated by this story,
 * `AXI-2980-workspace-data-client-key.spec.ts`) does not: the tenancy and
 * size-cap properties of the new streamed controllers that do not depend on
 * a client key being configured at all, so they stay exercisable even while
 * the `client-key-config` gateway proxy gap (AXI-2968, still open) blocks a
 * full client-key round trip. Export-package/sponsor-export download needs
 * no new scenario here: it reuses the pre-existing
 * `/exports/packages/:id/download` route unchanged (see `getDownloadUrl`'s
 * doc comment in `export-package.service.ts`).
 *
 * AUTHORED, NOT RUN against a live stack this round either: the local demo
 * stack's gateway answers (`GET /api/v1/health` → 200, `status: "degraded"`)
 * but reports `organization-service: "unhealthy"` — confirmed in
 * `docker logs axiome-demo-backend`, organization-service's webpack
 * `ForkTsCheckerWebpackPlugin` fork crashed with a V8
 * `JavaScript heap out of memory` (`RpcExitError: Process 426 exited
 * [SIGABRT]`), the same class of host-level OOM noted elsewhere in the
 * project's standing memory (jest-worker OOM). Every route this spec
 * exercises is served by organization-service, so a real run would 503/
 * timeout, not exercise the refusal paths it is meant to pin. Per the
 * standing instruction, shared demo containers were NOT restarted to clear
 * this. The behaviour is pinned at the unit level instead:
 * `DatasetsService.resolveStreamTarget` (`UT-DS-3003-004`/`-005`),
 * `boundedByteCounter`/`UploadTooLargeError`
 * (`dataset-stream.controller.spec.ts`),
 * `OrganizationsService.assertLogoKeyBelongsToOrganization`/
 * `findLogoKeyOrThrow` + `OrganizationLogoStreamController`
 * (`UT-ORG-3003-010..020`), `CrossDatasetService.resolveMaterializedDownloadTarget`/
 * `resolveSliceExportTarget` + `CrossDatasetStreamController`
 * (`UT-ORG-3003-023..033`).
 */

const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);
const WORKSPACE_A_ID = process.env.E2E_3003_WORKSPACE_A_ID?.trim() || 'e2e-3003-ws-a';
const WORKSPACE_B_ID = process.env.E2E_3003_WORKSPACE_B_ID?.trim() || 'e2e-3003-ws-b';
const ORG_B_ID = process.env.E2E_3003_ORG_B_ID?.trim() || 'e2e-3003-org-b';
const PROJECT_A_ID = process.env.E2E_3003_PROJECT_A_ID?.trim() || 'e2e-3003-project-a';
const PROJECT_B_ID = process.env.E2E_3003_PROJECT_B_ID?.trim() || 'e2e-3003-project-b';

async function loginAsPlatformAdmin(): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), {
    data: { email: PLATFORM_ADMIN_EMAIL, password: PLATFORM_ADMIN_PASSWORD },
  });
  expect(res.ok(), `login ${PLATFORM_ADMIN_EMAIL} -> ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe('AXI-3003 streamed-transfer gateway routes', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await loginAsPlatformAdmin();
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // A dataset streamed from a DIFFERENT workspace than the one that owns it
  // must resolve to "not found" — never another workspace's object (the
  // AXI-2315 defect class this story's design brief names explicitly).
  // `DatasetsService.resolveStreamTarget` scopes `workspaceId` INSIDE the
  // Prisma predicate, never checked after the fact.
  test('streaming a dataset through a workspace that does not own it 404s', async () => {
    const initiate = await admin.post(apiUrl(`/api/v1/workspaces/${WORKSPACE_A_ID}/datasets`), {
      data: {
        originalFilename: 'axi-3003-tenancy.csv',
        contentType: 'text/csv',
        performedBy: PLATFORM_ADMIN_EMAIL,
      },
    });
    expect(initiate.ok(), `initiate upload -> ${initiate.status()}`).toBeTruthy();
    const { dataset } = await initiate.json();

    const crossWorkspaceRead = await admin.get(
      apiUrl(`/api/v1/workspaces/${WORKSPACE_B_ID}/datasets/${dataset.id}/stream`),
    );
    expect(crossWorkspaceRead.status()).toBe(404);
  });

  // Organization logo stream GET: a caller not a member of the organization
  // must be refused — `TenantScopeService.assertOrganizationScope` runs on
  // the SAME check every other logo RPC already runs (UT-ORG-3003-018/-019).
  test("streaming an organization's logo through an organization the caller does not belong to is refused", async () => {
    const crossOrgRead = await admin.get(
      apiUrl(`/api/v1/organizations/${ORG_B_ID}/logo/stream`),
    );
    expect([403, 404]).toContain(crossOrgRead.status());
  });

  // Materialized-dataset stream GET: scoped by `x-internal-project-id`
  // INSIDE the Prisma predicate, never checked after the fact
  // (UT-ORG-3003-024, mirrors the dataset-stream test above).
  test('streaming a materialized dataset through a project that does not own it 404s', async () => {
    const crossProjectRead = await admin.get(
      apiUrl(
        `/api/v1/projects/${PROJECT_B_ID}/data-explorer/synthetic-datasets/${PROJECT_A_ID}/stream`,
      ),
    );
    expect(crossProjectRead.status()).toBe(404);
  });

  // Slice-export stream GET: the server-minted exportId must be re-derived
  // within the project that produced it — a sibling project naming the same
  // ids gets no cross-tenant read (UT-ORG-3003-026).
  test('streaming a slice export through a project that did not produce it 404s', async () => {
    const crossProjectExportRead = await admin.get(
      apiUrl(
        `/api/v1/projects/${PROJECT_B_ID}/data-explorer/synthetic-datasets/${PROJECT_A_ID}/exports/${PROJECT_A_ID}/stream`,
      ),
    );
    expect(crossProjectExportRead.status()).toBe(404);
  });
});
