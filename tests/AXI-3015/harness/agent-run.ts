import { expect, request, type APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inside, type Person } from '../../AXI-3009/harness/agents-local';
import { API } from '../../AXI-3013/harness/reports';

export const HAS_RUN_TOKENS = Boolean(process.env.BACK_SRC && process.env.RABBITMQ_URL);
export const NO_RUN_TOKENS = 'set BACK_SRC and RABBITMQ_URL to ask the stack for the token of an agent run';

/** The API as an agent run calls it that works for this person. */
export async function agentOf(person: Person, runId: string): Promise<{ api: APIRequestContext; userId: string }> {
  const { id: userId } = (await (await person.api.get(`${API}/auth/me`)).json()) as { id: string };
  const { organizationId, workspaceId, projectId } = person.place;
  const script = join(dirname(fileURLToPath(import.meta.url)), 'run-token.cjs');
  const token = execFileSync('node', [script, userId, organizationId, projectId, runId]).toString();
  const headers = { Authorization: `Bearer ${token}`, ...inside(organizationId, workspaceId) };
  const api = await request.newContext({ baseURL: process.env.API_BASE_URL, extraHTTPHeaders: headers });
  const read = await api.get(`${API}/projects/${projectId}/report-spaces`);
  expect(read.status(), `the token itself is good: ${await read.text()}`).toBe(200);
  return { api, userId };
}
