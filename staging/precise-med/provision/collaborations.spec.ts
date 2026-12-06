import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureAcceptedCollaboration } from './collaborations';
import type { ActingClient } from './httpActor';

function scriptedClient(script: Record<string, { status: number; ok: boolean; body: unknown }>): ActingClient {
  return {
    async as(_identity: string, method: string, path: string) {
      const key = `${method} ${path}`;
      const res = script[key];
      if (!res) throw new Error(`unscripted call ${key}`);
      return { ...res, raw: JSON.stringify(res.body) };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
}

// UT-STAGE-454 (review round 1 live-run finding) — `GET .../collaborations`
// returns `{active, incomingPending, outgoingPending}`
// (`organization-collaborations.service.ts:103-115`), never a bare array,
// and rows carry `requesterOrgId`/`addresseeOrgId`, never
// `organizationId`/`targetOrganizationId`.
test('ensureAcceptedCollaboration reuses an active collaboration found in the {active,...} envelope', async () => {
  const client = scriptedClient({
    'GET /api/v1/organizations/org-krk/collaborations': {
      status: 200,
      ok: true,
      body: { active: [{ id: 'collab-1', requesterOrgId: 'org-krk', addresseeOrgId: 'org-con', status: 'active' }], incomingPending: [], outgoingPending: [] },
    },
  });
  const result = await ensureAcceptedCollaboration(client, 'provisioner', 'org-krk', 'org-con');
  assert.deepEqual(result, { id: 'collab-1', from: 'org-krk', to: 'org-con', status: 'active' });
});

// UT-STAGE-455 — no existing collaboration: request then respond, both on
// the real route, and the final status is 'active' (there is no 'accepted'
// member in `OrganizationCollaborationStatusValue`).
test('ensureAcceptedCollaboration requests then accepts when none exists yet', async () => {
  const client = scriptedClient({
    'GET /api/v1/organizations/org-krk/collaborations': { status: 200, ok: true, body: { active: [], incomingPending: [], outgoingPending: [] } },
    'POST /api/v1/organizations/org-krk/collaborations': { status: 201, ok: true, body: { id: 'collab-new', requesterOrgId: 'org-krk', addresseeOrgId: 'org-con', status: 'pending' } },
    'POST /api/v1/organizations/org-con/collaborations/collab-new/respond': { status: 200, ok: true, body: undefined },
  });
  const result = await ensureAcceptedCollaboration(client, 'provisioner', 'org-krk', 'org-con');
  assert.deepEqual(result, { id: 'collab-new', from: 'org-krk', to: 'org-con', status: 'active' });
});

// UT-STAGE-456 — a pending collaboration found via `outgoingPending` is
// still responded to (not re-requested, which would 409).
test('ensureAcceptedCollaboration responds to an existing pending collaboration instead of re-requesting it', async () => {
  const client = scriptedClient({
    'GET /api/v1/organizations/org-krk/collaborations': {
      status: 200,
      ok: true,
      body: { active: [], incomingPending: [], outgoingPending: [{ id: 'collab-pending', requesterOrgId: 'org-krk', addresseeOrgId: 'org-con', status: 'pending' }] },
    },
    'POST /api/v1/organizations/org-con/collaborations/collab-pending/respond': { status: 200, ok: true, body: undefined },
  });
  const result = await ensureAcceptedCollaboration(client, 'provisioner', 'org-krk', 'org-con');
  assert.equal(result.id, 'collab-pending');
});
