import { type APIRequestContext, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { inside, NO_STACK, PASSWORD, type Person, signIn } from '../AXI-3009/harness/agents-local';
import { API, isPdf, type Named, read, ReportSpace, signatory } from '../AXI-3013/harness/reports';

/** AXI-3331 (Number Passport FR28, AC16): in which workspace's log a downloaded passport PDF is. */
interface Entry { action: string; resource: string; userId: string; workspaceId: string }

const WORKSPACE_ADMIN = '00000000-0000-0000-0000-000000000104';
const PASSPORT_PDF = 'report-verification-number-passports-pdf';

test.describe('The log of a downloaded passport PDF', { tag: ['@SI-093', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;
  let userId: string;
  let secondWorkspace: string | undefined;

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    person = await signatory();
    userId = (await read<Named>(person.api.get(`${API}/auth/me`))).id;
  });
  /** Other tests open pages that need no choice of workspace, so this shared person leaves the second one again. */
  test.afterAll(async () => {
    if (secondWorkspace) {
      const platform = await signIn('platform', inside(person.place.organizationId, secondWorkspace));
      const left = await platform.delete(`${API}/workspaces/${secondWorkspace}/members/${userId}`);
      expect(left.ok(), await left.text()).toBe(true);
      await platform.dispose();
    }
    await person?.api.dispose();
  });

  /** The downloads of passports of this run in the log of one workspace, read as the platform administrator. */
  async function downloadsIn(workspaceId: string, runId: string): Promise<Entry[]> {
    const platform = await signIn('platform', inside(person.place.organizationId, workspaceId));
    const at = `${API}/audit-logs?workspaceId=${workspaceId}&resourceId=${runId}&limit=100`;
    const { logs } = await read<{ logs: Entry[] }>(platform.get(at));
    await platform.dispose();
    return logs.filter(({ resource }) => resource === PASSPORT_PDF);
  }

  /** The same person, at work in a second workspace of the organisation. */
  async function inSecondWorkspace(): Promise<{ workspaceId: string; api: APIRequestContext }> {
    const { organizationId, workspaceId } = person.place;
    const platform = await signIn('platform', inside(organizationId, workspaceId));
    const data = { name: `Second ${randomUUID()}`, type: 'internal', ownerOrganizationId: organizationId };
    const { id } = await read<Named>(platform.post(`${API}/workspaces`, { data }));
    const member = { userId, organizationId, roleId: WORKSPACE_ADMIN };
    await read(platform.post(`${API}/workspaces/${id}/members`, { data: member, headers: inside(organizationId, id) }));
    secondWorkspace = id;
    await platform.dispose();
    return { workspaceId: id, api: await signIn('scientist', inside(organizationId, id)) };
  }

  test('AC16 FR28 AXI-3331 — a person of two workspaces downloads passports from the other one: the log of the owning workspace says so, the other log does not', async () => {
    const space = await ReportSpace.open(person, 'Log of passports');
    const [report, tables] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    const run = await space.verify(report.id, tables.id);
    const claim = (await space.claims(run.id)).find(({ status }) => status !== 'out_of_scope')!;
    const second = await inSecondWorkspace();
    const download = (api: APIRequestContext) =>
      api.post(space.path(`/verification-runs/${run.id}/passports/export`), { data: { claimIds: [claim.id] }, timeout: 120_000 });

    const sent = await download(second.api);
    expect(sent.status(), await sent.text()).toBe(200);
    expect(isPdf(await sent.body())).toBe(true);
    expect(JSON.stringify(sent.headers()), 'no workspace is sent').not.toContain(person.place.workspaceId);
    const here = person.place.workspaceId;
    await expect.poll(async () => (await downloadsIn(here, run.id)).length, { timeout: 30_000 }).toBe(1);

    // A second download, from the owning workspace: once its entry is there, a misplaced one of the first would be too.
    expect((await download(person.api)).status()).toBe(200);
    await expect.poll(async () => (await downloadsIn(here, run.id)).length, { timeout: 30_000 }).toBe(2);
    for (const entry of await downloadsIn(here, run.id))
      expect(entry).toMatchObject({ action: 'export.downloaded', userId, workspaceId: here });
    expect(await downloadsIn(second.workspaceId, run.id)).toEqual([]);
    await second.api.dispose();
  });
});
