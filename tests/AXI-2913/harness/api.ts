import { APIRequestContext, request as apiRequest } from '@playwright/test';
import { apiUrl } from '../../../config/env';
import { ensureAuthTokens } from '../../../config/auth';
import { ROLES } from '../../../config/roles';

/**
 * AXI-2945 (epic AXI-2913 — FR116, SI-042). Thin authenticated gateway client
 * for the acceptance suite, modelled on `tests/AXI-1400/harness/api.ts` (the
 * same recipe: role lookup → `ensureAuthTokens` → Bearer). Kept local to
 * `tests/AXI-2913/` rather than importing the AXI-1400 module directly, since
 * that harness belongs to a different epic's ownership boundary.
 */

let cachedToken: Promise<string> | undefined;

export async function adminToken(): Promise<string> {
  if (!cachedToken) {
    cachedToken = (async () => {
      const bootstrap = await apiRequest.newContext();
      const role = ROLES.find((r) => r.name === 'admin');
      if (!role) throw new Error('admin role missing from ROLES registry');
      const tokens = await ensureAuthTokens(bootstrap, role);
      await bootstrap.dispose();
      return tokens.accessToken;
    })().catch((err) => {
      cachedToken = undefined;
      throw err;
    });
  }
  return cachedToken;
}

/** Gateway routes under `/api/v1/projects/*` and `/api/v1/guided-analysis/*` read tenant scope from a header. */
export function workspaceHeader(workspaceId: string): Record<string, string> {
  return { 'X-Workspace-Id': workspaceId };
}

export interface Api {
  get<T = any>(path: string, headers?: Record<string, string>): Promise<{ status: number; body: T }>;
  post<T = any>(path: string, body: unknown, headers?: Record<string, string>): Promise<{ status: number; body: T }>;
  ctx: APIRequestContext;
}

/** Build an admin-authenticated API context. Dispose it in an `afterAll`. */
export async function adminApi(): Promise<Api> {
  const token = await adminToken();
  const ctx = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const parse = async (res: import('@playwright/test').APIResponse) => {
    const text = await res.text();
    let body: unknown;
    try {
      body = text.length ? JSON.parse(text) : undefined;
    } catch {
      body = { _raw: text };
    }
    return { status: res.status(), body: body as any };
  };
  return {
    ctx,
    async get(path, headers) {
      return parse(await ctx.get(apiUrl(path), { headers }));
    },
    async post(path, body, headers) {
      return parse(await ctx.post(apiUrl(path), { data: body as any, headers }));
    },
  };
}

/** Normalise a list response: some gateway routes return a bare array, others wrap rows in `{ data: [...] }`. */
export function asList<T = any>(body: any): T[] {
  if (Array.isArray(body)) return body;
  return body?.data ?? body?._list ?? [];
}
