import { expect, test, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-3195 (epic AXI-2913 — A27, FR132-FR135, FR66, EC31, EC32, AC22; SI-017 rules, SI-016
 * binding, SI-072 result page). Scenarios: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-
 * Completion.md` §A27, rows A27-1..A27-4 (A27-5 is manual, pinned by unit tests).
 *
 * A27-1 needs only completed runs on a stack serving the AXI-3195 back:
 *   AXI3195_CORRELATION_RUN_ID — a guided `stats.correlation` run of two columns;
 *   AXI3195_FISHER_RUN_ID / AXI3195_COX_RUN_ID / AXI3195_PAIRED_AUC_RUN_ID — optional, same check.
 * A27-2..A27-4 also need owner acts (a published replication rule on an approved signal, a
 * project-default alpha). They are `test.fixme` with a BLOCKED line until those exist — never a
 * skip to turn a check green (NFR18). This spec never publishes a rule or approves a signal.
 *
 *   API_BASE_URL=... AXI3195_WORKSPACE_ID=... AXI3195_PROJECT_ID=... \
 *   AXI3195_CORRELATION_RUN_ID=... npx playwright test tests/AXI-2913/AXI-3195-*
 *
 * Credentials only from env (NFR6).
 */

const WS = process.env.AXI3195_WORKSPACE_ID;
const PROJECT = process.env.AXI3195_PROJECT_ID;
const EMAIL = process.env.E2E_TEST_EMAIL;
const PASSWORD = process.env.E2E_TEST_PASSWORD;

/** Each run the A27-1 check reads: its env var, and the comparison kind its operation declares. */
const RUNS = [
  { env: 'AXI3195_CORRELATION_RUN_ID', kind: 'correlation', columns: 2 },
  { env: 'AXI3195_FISHER_RUN_ID', kind: 'association', columns: 1 },
  { env: 'AXI3195_COX_RUN_ID', kind: 'hazard', columns: 1 },
  { env: 'AXI3195_PAIRED_AUC_RUN_ID', kind: 'discrimination', columns: 2 },
] as const;

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

let api: APIRequestContext;

async function login(email: string, password: string): Promise<APIRequestContext> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login: ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await anon.dispose();
  return apiRequest.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': WS as string },
  });
}

async function resultPage(runId: string): Promise<any> {
  const res = await api.get(apiUrl(`/api/v1/projects/${PROJECT}/runs/${runId}/result-page`));
  expect(res.ok(), `result-page: ${res.status()}`).toBeTruthy();
  return res.json();
}

test.beforeAll(async () => {
  test.skip(
    !EMAIL || !PASSWORD || !WS || !PROJECT || !process.env.AXI3195_CORRELATION_RUN_ID,
    'AXI-3195 env (credentials, workspace, project, correlation run) not set',
  );
  api = await login(EMAIL as string, PASSWORD as string);
});

test.afterAll(async () => {
  await api?.dispose();
});

test.describe('AXI-3195 Replication facts beyond two groups @SI-017 @SI-016 @SI-072', () => {
  for (const run of RUNS) {
    test(`AXI-3195 A27-1 (FR132, FR134, AC22) — a ${run.kind} run carries its measurement columns and comparison kind`, async () => {
      const runId = process.env[run.env];
      test.skip(!runId, `${run.env} not set (optional for this kind)`);
      const body = await resultPage(runId as string);
      const offer = (body.replication ?? []).find((o: any) => o.comparisonKind === run.kind);
      expect(offer, `the ${run.kind} result is offered for replication`).toBeTruthy();
      expect(offer.measurementColumns.length).toBeGreaterThanOrEqual(run.columns);
    });
  }

  test('AXI-3195 A27-2 (FR134, AC22) — a correlation finding on a bound column runs Consistent or Contradicts', async () => {
    test.fixme(
      true,
      'BLOCKED on owner: publish a correlation replication rule (variable pair curated to signal keys) and approve its signals; declare a project-default alpha',
    );
  });

  test('AXI-3195 A27-3 (EC31) — a log-rank or 3x2 chi-square run refuses its rule naming stat_result_direction', async () => {
    test.fixme(true, 'BLOCKED on owner: publish a hazard or association replication rule on an approved signal');
  });

  test('AXI-3195 A27-4 (EC32) — a Cox run reads the row of the finding covariate, or refuses naming it', async () => {
    test.fixme(true, 'BLOCKED on owner: publish a hazard replication rule on an approved covariate signal');
  });
});
