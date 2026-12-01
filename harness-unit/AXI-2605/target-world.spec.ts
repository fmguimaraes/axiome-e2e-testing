import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armTargetTripwire, type TargetWorld } from '../../tests/AXI-2598/harness/target-world';
import type { HandoverClient } from '../../tests/AXI-2598/harness/http';

/**
 * UT-TARGETWORLD-2605-001 .. UT-TARGETWORLD-2605-003 (epic AXI-2598 — AXI-2605/AXI-2606, FR8,
 * EC14). Pure coverage of `armTargetTripwire`'s forbid-list computation. No network. Run via
 * `npm run harness:unit`. See `UT.md`.
 */

function recordingClient(): HandoverClient & { forbidden: string[] } {
  const forbidden: string[] = [];
  return {
    label: 'fake', forbidden,
    get: async () => ({ status: 200, body: {} }),
    post: async () => ({ status: 200, body: {} }),
    put: async () => ({ status: 200, body: {} }),
    patch: async () => ({ status: 200, body: {} }),
    delete: async () => ({ status: 200, body: {} }),
    download: async () => ({ status: 200, contentType: '', filename: null, bytes: Buffer.alloc(0), headers: {} }),
    forbid: (ids) => forbidden.push(...ids),
  };
}

test('UT-TARGETWORLD-2605-001 — armTargetTripwire forbids every OTHER project when the target already exists', () => {
  const investigator = recordingClient();
  const world: TargetWorld = {
    investigator, provisioner: null, organizationId: 'org1', workspaceId: 'ws1',
    existingProjects: [{ id: 'target', name: 'target' }, { id: 'other-1', name: 'other' }, { id: 'other-2', name: 'other2' }],
  };
  armTargetTripwire(world, 'target');
  assert.deepEqual(investigator.forbidden, ['other-1', 'other-2']);
});

test('UT-TARGETWORLD-2605-002 — armTargetTripwire forbids EVERY existing project when the target does not exist yet', () => {
  const investigator = recordingClient();
  const world: TargetWorld = {
    investigator, provisioner: null, organizationId: 'org1', workspaceId: 'ws1',
    existingProjects: [{ id: 'p1', name: 'a' }, { id: 'p2', name: 'b' }],
  };
  armTargetTripwire(world, null);
  assert.deepEqual(investigator.forbidden, ['p1', 'p2']);
});

test('UT-TARGETWORLD-2605-003 — armTargetTripwire arms the provisioner identity too, when configured', () => {
  const investigator = recordingClient();
  const provisioner = recordingClient();
  const world: TargetWorld = { investigator, provisioner, organizationId: 'org1', workspaceId: 'ws1', existingProjects: [{ id: 'p1', name: 'a' }] };
  armTargetTripwire(world, null);
  assert.deepEqual(provisioner.forbidden, ['p1']);
});
