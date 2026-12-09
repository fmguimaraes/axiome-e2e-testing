import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';

/**
 * AXI-2965 (epic AXI-2957, Area E) — local/on-prem `external-exec` compose
 * profile: registry token service + Axiome OCI registry + RabbitMQ
 * `ext.jobs.cpu`/`ext.jobs.gpu` topology. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` §AXI-2965,
 * scenarios 1-4 and 6 (scenario 5 and 7 are `manual` there, with a reason).
 *
 * API level against the `external-exec` profile started by
 * `axiome-infra/scripts/wt-up.sh --external-exec` (see that repo's
 * `docker-compose.external-exec.yml`). Every origin and credential below is
 * env-overridable; the defaults match that compose file's published ports
 * and local-dev caller map.
 */

const fromEnv = (name: string, fallback: string): string => {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value.trim() : fallback;
};

const TOKEN_SERVICE_URL = fromEnv('E2E_2965_TOKEN_SERVICE_URL', 'http://localhost:8090');
const REGISTRY_URL = fromEnv('E2E_2965_REGISTRY_URL', 'http://localhost:5500');
const RABBITMQ_MGMT_URL = fromEnv('E2E_2965_RABBITMQ_MGMT_URL', 'http://localhost:15672');
const RABBITMQ_USER = fromEnv('E2E_2965_RABBITMQ_USER', 'axiome');
const RABBITMQ_PASSWORD = fromEnv('E2E_2965_RABBITMQ_PASSWORD', 'axiome_local_dev');
const RABBITMQ_VHOST = fromEnv('E2E_2965_RABBITMQ_VHOST', '/');

const ORG_A_CALLER = fromEnv('E2E_2965_ORG_A_CALLER', 'dev-org-a-caller');
const WORKER_CALLER = fromEnv('E2E_2965_WORKER_CALLER', 'dev-worker-caller');

async function basicAuthContext(username: string, password: string): Promise<APIRequestContext> {
  const credentials = Buffer.from(`${username}:${password}`).toString('base64');
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Basic ${credentials}` } });
}

async function requestToken(ctx: APIRequestContext, scope: string) {
  return ctx.get(`${TOKEN_SERVICE_URL}/token`, { params: { scope } });
}

test.describe('AXI-2965 — registry token service + registry (external-exec profile)', () => {
  test('AC36 EC47 — a push token issued for org A is refused on org B\'s repository @SI-043', async () => {
    const orgA = await basicAuthContext(ORG_A_CALLER, ORG_A_CALLER);
    const res = await requestToken(orgA, 'repository:client/org-b/foo:push,pull');
    expect(res.ok(), `token request → ${res.status()}`).toBeTruthy();
    const { token } = await res.json();
    const [, payload] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    expect(claims.access, 'org A must get no access to org B\'s repository').toEqual([]);
    await orgA.dispose();
  });

  test('AC36 — the registry refuses anonymous push and pull @SI-041 @SI-043', async () => {
    const anon = await apiRequest.newContext();
    const res = await anon.get(`${REGISTRY_URL}/v2/client/org-a/foo/tags/list`);
    expect(res.status()).toBe(401);
    await anon.dispose();
  });

  test('AC36 — a worker caller\'s token can pull but never push @SI-043', async () => {
    const worker = await basicAuthContext(WORKER_CALLER, WORKER_CALLER);
    const res = await requestToken(worker, 'repository:client/org-a/foo:push,pull');
    expect(res.ok()).toBeTruthy();
    const { token } = await res.json();
    const [, payload] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const [grant] = claims.access;
    expect(grant.actions, 'a worker must never be granted push').toEqual(['pull']);
    await worker.dispose();
  });

  test('AC33 NFR26 — the token service and registry report healthy with no cloud account @SI-041 @SI-043', async () => {
    const ctx = await apiRequest.newContext();
    const health = await ctx.get(`${TOKEN_SERVICE_URL}/healthz`);
    expect(health.ok()).toBeTruthy();
    expect(await health.json()).toEqual({ status: 'ok' });
    const registryRoot = await ctx.get(`${REGISTRY_URL}/v2/`);
    // distribution answers 401 (token realm) to an unauthenticated root probe —
    // that IS "healthy": it means the service is up and auth is enforced, not down.
    expect([200, 401]).toContain(registryRoot.status());
    await ctx.dispose();
  });

  test('AC13 FR41 — ext.jobs.cpu and ext.jobs.gpu exist with their dead-letter queues @SI-041', async () => {
    const auth = Buffer.from(`${RABBITMQ_USER}:${RABBITMQ_PASSWORD}`).toString('base64');
    const ctx = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Basic ${auth}` } });
    const vhost = encodeURIComponent(RABBITMQ_VHOST);
    for (const pool of ['cpu', 'gpu']) {
      const queue = await ctx.get(`${RABBITMQ_MGMT_URL}/api/queues/${vhost}/ext.jobs.${pool}`);
      expect(queue.ok(), `ext.jobs.${pool} must be declared`).toBeTruthy();
      const body = await queue.json();
      expect(body.durable).toBe(true);
      expect(body.arguments?.['x-dead-letter-exchange']).toBe(`ext.jobs.${pool}.dlx`);
      const dlq = await ctx.get(`${RABBITMQ_MGMT_URL}/api/queues/${vhost}/ext.jobs.${pool}.dlq`);
      expect(dlq.ok(), `ext.jobs.${pool}.dlq must be declared`).toBeTruthy();
    }
    await ctx.dispose();
  });
});
