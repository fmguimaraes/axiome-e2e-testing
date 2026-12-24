import { expect, request, type Page } from '@playwright/test';
import { API_BASE_URL } from '../../../config/env';
import { PASSWORD, type Person } from '../../AXI-3009/harness/agents-local';

/** AXI-3084 (FR22): the live stream of a run, as a browser holds it, without the application around it. */
interface Message { name: string; body: Record<string, unknown> }
interface Watching { messages: Message[]; open: boolean }
type Holder = Window & { followed: Record<string, Watching> };

async function tokenOf(who: string): Promise<string> {
  const door = await request.newContext({ baseURL: API_BASE_URL });
  const answer = await door.post('/api/v1/auth/login', { data: { email: `${who}@agents.local`, password: PASSWORD } });
  expect(answer.ok(), `sign-in of ${who}: ${answer.status()}`).toBe(true);
  const { accessToken } = (await answer.json()) as { accessToken: string };
  await door.dispose();
  return accessToken;
}

/** Runs in the page. Speaks as much of the socket protocol as one subscription needs. */
function follow({ name, token, runId, workspaceId }: { name: string; token: string; runId: string; workspaceId: string }): void {
  const held: Watching = { messages: [], open: true };
  const all = ((window as unknown as Holder).followed ??= {});
  all[name] = held;
  const socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`);
  const received = ([event, body]: [string, Record<string, unknown>]) => {
    held.messages.push({ name: event, body });
    if (event === 'connected') socket.send(`42/events,${JSON.stringify(['agent-run:subscribe', { runId, workspaceId, afterSeq: 0 }])}`);
  };
  socket.onclose = () => { held.open = false; };
  socket.onmessage = ({ data }) => {
    const packet = String(data);
    if (packet.startsWith('0')) socket.send(`40/events,${JSON.stringify({ token })}`);
    else if (packet === '2') socket.send('3');
    else if (packet.startsWith('42/events,')) received(JSON.parse(packet.slice('42/events,'.length)));
  };
}

/** Follows this run in the page, under a name of the test's own. */
export async function followAs(page: Page, name: string, who: string, { place }: Person, runId: string): Promise<void> {
  if (!page.url().startsWith('http')) await page.goto('/login');
  await page.evaluate(follow, { name, token: await tokenOf(who), runId, workspaceId: place.workspaceId });
}

const heardBy = (page: Page, name: string): Promise<Message[]> =>
  page.evaluate((key) => (window as unknown as Holder).followed[key].messages, name);

/** Why the stream is over, or nothing while it is open. */
export async function closingOf(page: Page, name: string): Promise<unknown> {
  const { messages, open } = await page.evaluate((key) => (window as unknown as Holder).followed[key], name);
  return messages.find((each) => each.name === 'agent-run:closed')?.body.reason ?? (open ? null : 'disconnected');
}

export async function eventsHeardBy(page: Page, name: string): Promise<number[]> {
  const pages = (await heardBy(page, name)).filter((each) => each.name === 'agent-run:events');
  return pages.flatMap(({ body }) => (body.events as Array<{ seq: number }>).map(({ seq }) => seq));
}
