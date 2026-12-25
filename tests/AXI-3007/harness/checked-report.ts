import { expect } from '@playwright/test';
import { Person } from '../../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../../AXI-3006/harness/runs';

interface Item { id: string }
interface Check extends Item { status: string }

/** The first space that holds a report and tables: other tests leave spaces without them. */
export async function spaceWithReport({ api, place }: Person): Promise<{ id: string; documentId: string; deliveryId: string }> {
  const root = `${API}/projects/${place.projectId}/report-spaces`;
  for (const { id } of listOf(await read<Item[]>(api.get(root)))) {
    const [document] = listOf(await read<Item[]>(api.get(`${root}/${id}/documents`)));
    const [delivery] = listOf(await read<Item[]>(api.get(`${root}/${id}/deliveries`)));
    if (document && delivery) return { id, documentId: document.id, deliveryId: delivery.id };
  }
  throw new Error('no report space of the project holds a report and tables');
}

/**
 * The finished check of the seeded report. A fresh stack has the report and has not checked it: that is left to whoever
 * tries it, and no test may count on another one having done it before.
 */
export async function checkedReport(person: Person): Promise<Check> {
  const { api, place } = person;
  const { id: spaceId, documentId, deliveryId } = await spaceWithReport(person);
  const at = `${API}/projects/${place.projectId}/report-spaces/${spaceId}`;
  const list = async <T extends Item>(what: string) => listOf(await read<T[]>(api.get(`${at}/${what}`)));
  const done = (await list<Check>('verification-runs')).find(({ status }) => status === 'completed');
  if (done) return done;
  const { id } = await read<Item>(api.post(`${at}/verification-runs`, { data: { documentId, deliveryId } }));
  const now = () => read<Check>(api.get(`${at}/verification-runs/${id}`));
  await expect.poll(async () => (await now()).status, { timeout: 120_000, message: 'the check of the seeded report' }).toBe('completed');
  return now();
}

/** For tests of a person who may not start a check. */
export async function reportIsChecked(): Promise<void> {
  const scientist = await Person.scientist();
  await checkedReport(scientist);
  await scientist.api.dispose();
}
