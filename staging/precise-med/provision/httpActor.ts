import type { RestClient, RestResult } from '../../client/RestClient';
import type { IdentityKey } from '../../client/types';

/**
 * The narrow seam every orchestrator in this folder depends on, instead of
 * the full `RestClient` class (DIP) — a unit test supplies a hand-rolled
 * fake implementing just `as`/`login` (NFR8: "HTTP is mocked at the
 * boundary"), with no `fetch` and no allow-list construction involved.
 * `RestClient` already satisfies this structurally; nothing changes at the
 * call sites.
 */
export type ActingClient = Pick<RestClient, 'as' | 'login' | 'probe'>;

export type { IdentityKey, RestResult };

/**
 * Review round 1 (AXI-2903) — every `/api/v1/workspaces/:id/...` route is
 * workspace-scoped and `WorkspaceGuard` (`apps/gateway/src/guards/
 * workspace.guard.ts:72-89`) 400s a route carrying a `:workspaceId` param
 * with no `X-Workspace-Id` header, independently of `@RequireWorkspace()`.
 * Same helper shape as `staging/steps/projectProvisioning.ts:50`
 * (`projectHeaders`) — one call site per header, never inlined per call.
 */
export function workspaceHeaders(workspaceId: string): Record<string, string> {
  return { 'X-Workspace-Id': workspaceId };
}

export function requireOk<T>(res: RestResult<T>, what: string): T {
  if (!res.ok || res.body === undefined) {
    throw new Error(`${what} failed (status ${res.status})`);
  }
  return res.body;
}

/** For a call whose success is all the caller needs (a PATCH with no, or an
 *  uninteresting, response body) — never requires a body to be present. */
export function requireSuccess(res: RestResult<unknown>, what: string): void {
  if (!res.ok) throw new Error(`${what} failed (status ${res.status})`);
}

/**
 * EC11 — "A run longer than 15 minutes refreshes or re-logs in
 * transparently; a refresh failure stops with exit 3." Wraps `as()` to
 * re-login once on a 401 (the token has expired mid-run) and retry the
 * exact same call; a second 401 is a genuine refusal and is returned as-is
 * for the caller to classify. Login failures are left to bubble as a plain
 * `Error`, mapped to `StackRefused` (3) by `exitCodeFor`.
 */
export function withReauth(client: ActingClient, credentialsByIdentity: Map<IdentityKey, { email: string; password: string }>): ActingClient {
  return {
    login: (...args) => client.login(...args),
    probe: (...args) => client.probe(...args),
    as: async (identity, method, path, body, extraHeaders) => {
      const first = await client.as(identity, method, path, body, extraHeaders);
      if (first.status !== 401) return first;
      const credential = credentialsByIdentity.get(identity);
      if (!credential) return first;
      await client.login(identity, credential.email, credential.password);
      return client.as(identity, method, path, body, extraHeaders);
    },
  } as ActingClient;
}
