/** §10.3 — every manifest entity carries a `deepLink` into the running app. */
export function workspaceDeepLink(appBaseUrl: string, workspaceId: string): string {
  return `${appBaseUrl.replace(/\/+$/, '')}/workspaces/${workspaceId}`;
}

export function organizationDeepLink(appBaseUrl: string, organizationId: string): string {
  return `${appBaseUrl.replace(/\/+$/, '')}/system/organizations/${organizationId}`;
}

export function datasetDeepLink(appBaseUrl: string, workspaceId: string, datasetId: string): string {
  return `${appBaseUrl.replace(/\/+$/, '')}/workspaces/${workspaceId}/datasets/${datasetId}`;
}
