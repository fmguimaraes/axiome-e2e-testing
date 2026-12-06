import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datasetDeepLink, organizationDeepLink, workspaceDeepLink } from './deepLink';

// UT-STAGE-335
test('workspaceDeepLink strips a trailing slash from the app base URL', () => {
  assert.equal(workspaceDeepLink('http://localhost:5173/', 'ws-1'), 'http://localhost:5173/workspaces/ws-1');
});

// UT-STAGE-336
test('organizationDeepLink points at the system organizations page', () => {
  assert.equal(organizationDeepLink('http://localhost:5173', 'org-1'), 'http://localhost:5173/system/organizations/org-1');
});

// UT-STAGE-337
test('datasetDeepLink nests under the workspace', () => {
  assert.equal(datasetDeepLink('http://localhost:5173', 'ws-1', 'ds-1'), 'http://localhost:5173/workspaces/ws-1/datasets/ds-1');
});
