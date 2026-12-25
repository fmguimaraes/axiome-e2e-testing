import { expect, request } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_BASE_URL } from '../../../config/env';
import { inside, PASSWORD, type Person } from '../../AXI-3009/harness/agents-local';
import { API, type Named, read } from '../../AXI-3013/harness/reports';

type Headers = Record<string, string>;
const RUN_TOKEN = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'AXI-3015', 'harness', 'run-token.cjs');

async function tokenOf(who: string): Promise<string> {
  const door = await request.newContext({ baseURL: API_BASE_URL });
  const answer = await door.post(`${API}/auth/login`, { data: { email: `${who}@agents.local`, password: PASSWORD } });
  expect(answer.ok(), `sign-in of ${who}: ${answer.status()}`).toBe(true);
  const { accessToken } = (await answer.json()) as { accessToken: string };
  await door.dispose();
  return accessToken;
}

/** The three who can ask for something: the scientist, a run of an agent that works for them, and somebody who is not signed in. */
export async function threeCallers(person: Person): Promise<Record<'person' | 'agentRun' | 'nobody', Headers>> {
  const { organizationId, workspaceId, projectId } = person.place;
  const { id } = await read<Named>(person.api.get(`${API}/auth/me`));
  const ofRun = execFileSync('node', [RUN_TOKEN, id, organizationId, projectId, randomUUID()]).toString();
  const as = (token: string): Headers => ({ Authorization: `Bearer ${token}`, ...inside(organizationId, workspaceId) });
  return { person: as(await tokenOf('scientist')), agentRun: as(ofRun), nobody: {} };
}
