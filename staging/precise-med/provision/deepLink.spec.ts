import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datasetDeepLink, organizationDeepLink, workspaceDeepLink } from './deepLink';

// UT-STAGE-335
test('workspaceDeepLink strips a trailing slash from the app base URL', () => {
  assert.equal(workspaceDeepLink('http://localhost:5173/', 'ws-1'), 'http://localhost:5173/workspaces/ws-1');
});

// UT-STAGE-502 (AXI-2908, supersedes UT-STAGE-336) — `/organizations/:id` is
// the front route (`axiome-front/src/App.tsx:457`); `/system/organizations/:id` is not one.
test('organizationDeepLink points at the /organizations/:id front route', () => {
  // Arrange
  const app = 'http://localhost:5173';
  // Act
  const link = organizationDeepLink(app, 'org-1');
  // Assert
  assert.equal(link, 'http://localhost:5173/organizations/org-1');
});

// UT-STAGE-503 (AXI-2908, supersedes UT-STAGE-337) — `/datasets/:datasetId` is
// the front route (`App.tsx:491`); `/workspaces/:ws/datasets/:id` is not one.
test('datasetDeepLink points at the /datasets/:datasetId front route', () => {
  // Arrange
  const app = 'http://localhost:5173/';
  // Act
  const link = datasetDeepLink(app, 'ds-1');
  // Assert
  assert.equal(link, 'http://localhost:5173/datasets/ds-1');
});
