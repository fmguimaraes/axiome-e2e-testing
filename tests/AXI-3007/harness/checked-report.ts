import { expect } from '@playwright/test';
import { Person } from '../../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../../AXI-3006/harness/runs';

interface Item { id: string }
interface Check extends Item { status: string }

/** The space that the set-up of the stack makes, with its report and tables: other tests leave spaces whose tables hold too little. */
const SEEDED = 'Clinical study report AXB-301';

export async function spaceWithReport({ api, place }: Person): Promise<{ id: string; documentId: string; deliveryId: string }> {
  const root = `${API}/projects/${place.projectId}/report-spaces`;
  const spaces = listOf(await read<Array<Item & { name: string }>>(api.get(root)));
  const space = spaces.find(({ name }) => name === SEEDED);
  if (!space) throw new Error(`the project has no report space “${SEEDED}”`);
  const first = async (what: string) => listOf(await read<Item[]>(api.get(`${root}/${space.id}/${what}`)))[0]!.id;
  return { id: space.id, documentId: await first('documents'), deliveryId: await first('deliveries') };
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
