import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureWorkspace, ensureWorkspaceMember } from './workspaces';
import type { ActingClient } from './httpActor';

function capturingClient(handlers: Record<string, unknown>): { client: ActingClient; bodies: unknown[] } {
  const bodies: unknown[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown) {
      bodies.push(body);
      const key = `${method} ${path}`;
      const match = Object.entries(handlers).find(([k]) => k.startsWith(method) && path.startsWith(k.split(' ')[1]));
      const found = handlers[key] ?? (match ? match[1] : { status: 404, ok: false, body: undefined });
      return { ...(found as { status: number; ok: boolean; body: unknown }), raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  return { client, bodies };
}

// UT-STAGE-440 (review round 1, finding 2) — `WorkspaceType` is
// `internal | client | consortium` (`workspace.patterns.ts:35-39`); the
// pre-fix body sent `type: 'standard'`, a member of no such enum.
test('ensureWorkspace creates with a real WorkspaceType member, never "standard"', async () => {
  const { client, bodies } = capturingClient({
    'GET /api/v1/workspaces?search=PRECISE-MED%20Krakow&ownerOrganizationId=org-krk': { status: 200, ok: true, body: { data: [] } },
    'POST /api/v1/workspaces': { status: 201, ok: true, body: { id: 'ws-new' } },
  });
  const result = await ensureWorkspace(client, 'provisioner', 'PRECISE-MED Krakow', 'org-krk', 'internal');
  assert.deepEqual(result, { id: 'ws-new', action: 'created' });
  const createBody = bodies.find((b) => (b as { ownerOrganizationId?: string })?.ownerOrganizationId === 'org-krk') as { type: string };
  assert.equal(createBody.type, 'internal');
  assert.notEqual(createBody.type, 'standard');
});

// UT-STAGE-441 — the consortium workspace is created with type 'consortium'.
test('ensureWorkspace creates the consortium workspace with type "consortium"', async () => {
  const { client, bodies } = capturingClient({
    'GET /api/v1/workspaces?search=PRECISE-MED%20Consortium&ownerOrganizationId=org-con': { status: 200, ok: true, body: { data: [] } },
    'POST /api/v1/workspaces': { status: 201, ok: true, body: { id: 'ws-con' } },
  });
  await ensureWorkspace(client, 'provisioner', 'PRECISE-MED Consortium', 'org-con', 'consortium');
  const createBody = bodies.find((b) => (b as { ownerOrganizationId?: string })?.ownerOrganizationId === 'org-con') as { type: string };
  assert.equal(createBody.type, 'consortium');
});

// UT-STAGE-460 (review round 1 live-run finding) — a WORKSPACE-scoped
// custom role ("Investigator") is granted through this call's `roleId`,
// never `role` (there is no such `WorkspaceRole` enum member) and never
// `POST /users/:id/roles` (a different module's 400).
test('ensureWorkspaceMember sends roleId (not role) for a custom workspace role', async () => {
  let seenBody: unknown;
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown) {
      if (method === 'GET') return { status: 200, ok: true, body: { members: [] }, raw: '' };
      seenBody = body;
      return { status: 201, ok: true, body: undefined, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  await ensureWorkspaceMember(client, 'provisioner', 'ws-1', 'user-1', 'org-1', { roleId: 'role-investigator' });
  assert.deepEqual(seenBody, { userId: 'user-1', organizationId: 'org-1', roleId: 'role-investigator' });
});

// UT-STAGE-461 — the base `role` enum path still works unchanged.
test('ensureWorkspaceMember sends role for a base WorkspaceRole', async () => {
  let seenBody: unknown;
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown) {
      if (method === 'GET') return { status: 200, ok: true, body: { members: [] }, raw: '' };
      seenBody = body;
      return { status: 201, ok: true, body: undefined, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  await ensureWorkspaceMember(client, 'provisioner', 'ws-1', 'user-1', 'org-1', { role: 'admin' });
  assert.deepEqual(seenBody, { userId: 'user-1', organizationId: 'org-1', role: 'admin' });
});
