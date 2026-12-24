import { expect } from '@playwright/test';
import { Person } from '../../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../../AXI-3006/harness/runs';

interface Item { id: string }
interface Check extends Item { status: string }

/**
 * The finished check of the seeded report. A fresh stack has the report and has not checked it: that is left to whoever
 * tries it, and no test may count on another one having done it before.
 */
export async function checkedReport({ api, place }: Person): Promise<Check> {
  const root = `${API}/projects/${place.projectId}/report-spaces`;
  const [space] = listOf(await read<Item[]>(api.get(root)));
  const at = `${root}/${space.id}`;
  const list = async <T extends Item>(what: string) => listOf(await read<T[]>(api.get(`${at}/${what}`)));
  const done = (await list<Check>('verification-runs')).find(({ status }) => status === 'completed');
  if (done) return done;
  const [[document], [delivery]] = [await list('documents'), await list('deliveries')];
  const { id } = await read<Item>(api.post(`${at}/verification-runs`, { data: { documentId: document.id, deliveryId: delivery.id } }));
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
