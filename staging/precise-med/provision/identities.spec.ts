import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureOrgMembership } from './identities';
import type { ActingClient } from './httpActor';

// UT-STAGE-459 (review round 1 live-run finding) — the real route is
// `POST /organizations/:id/department-users` with `{userId}`
// (`organizations.controller.ts:645-676`), not a workspace-member call.
test('ensureOrgMembership calls the real department-users route with {userId}', async () => {
  let seenPath = '';
  let seenBody: unknown;
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown) {
      seenPath = `${method} ${path}`;
      seenBody = body;
      return { status: 201, ok: true, body: { departmentId: 'org-1', userId: 'user-1' }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  await ensureOrgMembership(client, 'provisioner', 'org-1', 'user-1');
  assert.equal(seenPath, 'POST /api/v1/organizations/org-1/department-users');
  assert.deepEqual(seenBody, { userId: 'user-1' });
});
