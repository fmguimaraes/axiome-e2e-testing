import type { Page } from '@playwright/test';

interface Sent { event?: string; name?: string }

const listOf = (body: string): Sent[] => {
  const read = JSON.parse(body) as Sent | Sent[] | { events: Sent[] };
  if (Array.isArray(read)) return read;
  return 'events' in read ? read.events : [read];
};

/** What the page sends as behaviour events, by name. Call it before the page opens. The web app needs `VITE_ANALYTICS_ENABLED=true`. */
export async function eventsOf(page: Page) {
  const bodies: string[] = [];
  await page.addInitScript(() => { Object.defineProperty(navigator, 'sendBeacon', { value: undefined }); });
  page.on('request', (request) => { if (request.url().endsWith('/api/v1/events')) bodies.push(request.postData() ?? ''); });
  return (name: string) => bodies.flatMap(listOf).filter((each) => (each.event ?? each.name) === name);
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MOMENT = /^\d{4}-\d\d-\d\dT[\d:.]+Z$/;
const BUILD = /^[0-9a-f]{7,40}$/i;

/** Digits that come up by chance: a random id, the moment of sending, the hash of the build. */
const isByChance = (key: string, value: unknown) =>
  typeof value === 'string' &&
  ((/(^|_)id$/.test(key) && UUID.test(value)) || (key === 'ts_client' && MOMENT.test(value)) || (key === 'app_version' && BUILD.test(value)));

/** All that events say, as text to search for what must not be in them. A field is left out only when its value has the form of an id, a time or a build. */
export const saidIn = (events: unknown): string => JSON.stringify(events, (key, value: unknown) => (isByChance(key, value) ? undefined : value));
