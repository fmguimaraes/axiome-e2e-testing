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
