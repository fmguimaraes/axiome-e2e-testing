import { test, expect, type APIResponse } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiUrl } from '../../config/env';
import { Actor, PrivateProjectsWorld } from '../AXI-2265/private-projects-fixtures';

/**
 * AXI-2495 (epic AXI-2733, area S5; BUG-11, BUG-83; SI-019 glossary, SI-010 gateway) — SECURITY:
 * a SYSTEM-scope glossary term is written (create, edit, delete, restore) only by a holder of
 * `glossary:manage_system` or a platform admin. Before the story any workspace editor could edit
 * or delete one (the service never read the target term's scope). On `main` before the fix
 * AXI-2495.1 and .2 fail: the editor's PATCH/DELETE answer 200.
 *
 * API level, throwaway fixture workspace; the platform admin (`admin` role of `config/roles`)
 * creates the SYSTEM term, the *editor* is a fresh user holding the workspace Editor role.
 * Manual-E2E: axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md § AXI-2495.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const TAGS = { tag: ['@SI-019', '@SI-010'] };
const SETUP_TIMEOUT_MS = 2 * 60_000;

interface Term {
  id: string;
  label: string;
  version: number;
  scope: string;
}

let world: PrivateProjectsWorld;
let editor: Actor;
let categoryId: string;
let systemTerm: Term;
let orgTerm: Term;

const inWs = (path: string) => apiUrl(`/api/v1/workspaces/${world.workspaceId}/glossary${path}`);
const headers = () => ({ 'X-Workspace-Id': world.workspaceId });
const column = (label: string) => `axi2495_${label}_${randomUUID().slice(0, 8)}`;

async function ok(res: APIResponse, what: string): Promise<any> {
  expect(res.ok(), `${what} -> ${res.status()}: ${await res.text()}`).toBe(true);
  return res.json();
}

async function readTerm(id: string): Promise<Term> {
  return ok(await world.admin.get(inWs(`/terms/${id}`), { headers: headers() }), 'read term');
}

async function expectRefusedNamingPermission(res: APIResponse): Promise<void> {
  const text = await res.text();
  expect(res.status(), text).toBe(403);
  expect(text).toContain('glossary:manage_system');
}

test.describe('AXI-2495 — SYSTEM-scope glossary terms need glossary:manage_system', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    test.setTimeout(SETUP_TIMEOUT_MS);
    world = await PrivateProjectsWorld.create();
    editor = await world.actor('glossary-editor');
    await world.addMember(editor, 'editor');
    const category = await ok(
      await world.admin.post(inWs('/categories'), {
        data: { name: `AXI-2495 category ${randomUUID().slice(0, 8)}` },
        headers: headers(),
      }),
      'create category',
    );
    categoryId = category.id;
    systemTerm = await ok(
      await world.admin.post(inWs('/terms'), {
        data: { categoryId, label: 'AXI-2495 system term', columnName: column('sys'), scope: 'SYSTEM' },
        headers: headers(),
      }),
      'platform admin creates a SYSTEM term',
    );
    orgTerm = await ok(
      await world.admin.post(inWs('/terms'), {
        data: { categoryId, label: 'AXI-2495 org term', columnName: column('org') },
        headers: headers(),
      }),
      'create an ORGANIZATION term',
    );
  });

  test.afterAll(async () => {
    for (const term of [systemTerm, orgTerm]) {
      if (term) await world.admin.delete(inWs(`/terms/${term.id}`), { headers: headers() }).catch(() => undefined);
    }
    await world?.dispose();
  });

  test('FR16 BUG-11 (AXI-2495.1): an editor without the permission cannot edit a SYSTEM term (403, unchanged)', TAGS, async () => {
    // Arrange
    const before = await readTerm(systemTerm.id);

    // Act
    const res = await editor.api.patch(inWs(`/terms/${systemTerm.id}`), {
      data: { label: `edited-by-editor-${randomUUID().slice(0, 8)}` },
      headers: headers(),
    });

    // Assert
    await expectRefusedNamingPermission(res);
    const after = await readTerm(systemTerm.id);
    expect(after.label).toBe(before.label);
    expect(after.version).toBe(before.version);
  });

  test('FR16 BUG-11 (AXI-2495.2): an editor without the permission cannot delete a SYSTEM term (403, still there)', TAGS, async () => {
    // Act
    const res = await editor.api.delete(inWs(`/terms/${systemTerm.id}`), { headers: headers() });

    // Assert
    await expectRefusedNamingPermission(res);
    expect((await readTerm(systemTerm.id)).id).toBe(systemTerm.id);
  });

  test('FR16 BUG-83 (AXI-2495.3): an editor without the permission cannot create a SYSTEM term (403)', TAGS, async () => {
    // Act
    const res = await editor.api.post(inWs('/terms'), {
      data: { categoryId, label: 'AXI-2495 forged system term', columnName: column('forged'), scope: 'SYSTEM' },
      headers: headers(),
    });

    // Assert
    await expectRefusedNamingPermission(res);
  });

  test('FR3 (AXI-2495.4): the same editor still edits an ORGANIZATION term (no widening)', TAGS, async () => {
    // Arrange
    const before = await readTerm(orgTerm.id);
    const label = `AXI-2495 org edit ${randomUUID().slice(0, 8)}`;

    // Act
    const updated = await ok(
      await editor.api.patch(inWs(`/terms/${orgTerm.id}`), { data: { label }, headers: headers() }),
      'editor edits an ORGANIZATION term',
    );

    // Assert
    expect(updated.label).toBe(label);
    expect(updated.version).toBe(before.version + 1);
  });

  test('FR16 (AXI-2495.5): the platform admin edits the SYSTEM term (regression)', TAGS, async () => {
    // Arrange
    const before = await readTerm(systemTerm.id);
    const label = `AXI-2495 admin edit ${randomUUID().slice(0, 8)}`;

    // Act
    const updated = await ok(
      await world.admin.patch(inWs(`/terms/${systemTerm.id}`), { data: { label }, headers: headers() }),
      'platform admin edits the SYSTEM term',
    );

    // Assert
    expect(updated.label).toBe(label);
    expect(updated.version).toBe(before.version + 1);
  });
});
