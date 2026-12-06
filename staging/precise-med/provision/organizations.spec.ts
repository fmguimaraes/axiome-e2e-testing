import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureOrganization, organizationTypeMatches } from './organizations';
import { ProvisionError } from './types';
import type { ActingClient } from './httpActor';

function fakeClient(responses: Record<string, { status: number; ok: boolean; body: unknown }>): ActingClient {
  return {
    async as(_identity: string, method: string, path: string) {
      const key = `${method} ${path}`;
      const found = Object.entries(responses).find(([k]) => path.startsWith(k.split(' ')[1]) && k.startsWith(method));
      const res = responses[key] ?? (found ? found[1] : { status: 404, ok: false, body: undefined });
      return { ...res, raw: JSON.stringify(res.body) };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
}

// UT-STAGE-342
test('ensureOrganization creates when no organization matches the exact name', async () => {
  const client = fakeClient({
    'GET /api/v1/organizations?search=PRECISE-MED%20Krakow%20Centre%20(synthetic)': { status: 200, ok: true, body: { data: [] } },
    'POST /api/v1/organizations': { status: 201, ok: true, body: { id: 'org-new' } },
  });
  const result = await ensureOrganization(client, 'admin', 'PRECISE-MED Krakow Centre (synthetic)', 'krakow');
  assert.deepEqual(result, { id: 'org-new', action: 'created' });
});

// UT-STAGE-343
test('ensureOrganization refuses an inaccessible name collision rather than suffixing (EC15)', async () => {
  const client = fakeClient({
    'GET /api/v1/organizations?search=PRECISE-MED%20Krakow%20Centre%20(synthetic)': {
      status: 200,
      ok: true,
      body: { data: [{ id: 'org-foreign', name: 'PRECISE-MED Krakow Centre (synthetic)' }] },
    },
    'GET /api/v1/organizations/org-foreign': { status: 403, ok: false, body: undefined },
  });
  await assert.rejects(() => ensureOrganization(client, 'admin', 'PRECISE-MED Krakow Centre (synthetic)', 'krakow'), ProvisionError);
});

// UT-STAGE-344
test('organizationTypeMatches is vacuously true for a non-consortium tenant', () => {
  assert.equal(organizationTypeMatches('krakow', undefined), true);
});

// UT-STAGE-345
test('organizationTypeMatches checks the served type for the consortium tenant', () => {
  assert.equal(organizationTypeMatches('consortium', 'consortium'), true);
  assert.equal(organizationTypeMatches('consortium', undefined), false);
});

// UT-STAGE-453 (review round 1 live-run finding) — `OrganizationType`
// (`organization.patterns.ts:55-62`) has no `consortium` member AND `type`
// is required: the pre-fix body sent `undefined` for Kraków/Málaga (400,
// missing required field) and `'consortium'` for the consortium org (400,
// not an enum member). Every tenant now gets a real, always-present member.
test('ensureOrganization sends a real OrganizationType member for every tenant, never undefined or "consortium"', async () => {
  const seenBodies: unknown[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown) {
      if (method === 'GET') return { status: 200, ok: true, body: { data: [] }, raw: '{}' };
      seenBodies.push(body);
      return { status: 201, ok: true, body: { id: 'org-new' }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  await ensureOrganization(client, 'admin', 'PRECISE-MED Consortium (synthetic)', 'consortium');
  const body = seenBodies[0] as { type?: string };
  assert.ok(body.type, 'type must always be present');
  assert.notEqual(body.type, 'consortium');
});
