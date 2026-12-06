/**
 * §10.3 — every manifest entity carries a `deepLink` into the running app.
 *
 * AXI-2908 (live-run finding, AC13 "every deep link opens"): the links must be
 * real front routes (`axiome-front/src/App.tsx`). `/system/organizations/:id`
 * and `/workspaces/:ws/datasets/:id` are not routes there; the organisation
 * page is `/organizations/:id` (App.tsx:457) and the dataset page is
 * `/datasets/:datasetId` (App.tsx:491), read in the app's CURRENT workspace —
 * the runbook says which workspace to select first.
 */
const base = (appBaseUrl: string): string => appBaseUrl.replace(/\/+$/, '');

export function workspaceDeepLink(appBaseUrl: string, workspaceId: string): string {
  return `${base(appBaseUrl)}/workspaces/${workspaceId}`;
}

export function organizationDeepLink(appBaseUrl: string, organizationId: string): string {
  return `${base(appBaseUrl)}/organizations/${organizationId}`;
}

export function datasetDeepLink(appBaseUrl: string, datasetId: string): string {
  return `${base(appBaseUrl)}/datasets/${datasetId}`;
}
