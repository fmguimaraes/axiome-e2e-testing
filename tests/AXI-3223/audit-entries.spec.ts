import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { inside, NO_STACK, PASSWORD, type Person, signIn } from '../AXI-3009/harness/agents-local';
import { API, downloadOf, fixture, type Named, read, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { identityOf, typeIdentity } from '../AXI-3015/harness/signing';
import { packageHash, sha256 } from './harness/planted';

/** AXI-3264: uploads (Report-Document-Ingestion FR21) and certificate downloads (Report-Certificate FR18) in the audit log. */
interface Entry { action: string; resource: string; resourceId: string; userId: string; workspaceId: string; changes: Record<string, unknown> | null; createdAt?: string; timestamp?: string }

const WORKSPACE_ADMIN = '00000000-0000-0000-0000-000000000104';
const EXPECT_SOON = { timeout: 30_000 };

test.describe('What the audit log says about report documents', () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  let userId: string;
  const secondWorkspaces: string[] = [];

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    person = await signatory();
    userId = (await read<Named>(person.api.get(`${API}/auth/me`))).id;
  });
  /** The scientist belongs to one workspace: with a second one, every page of a later test asks which to open. */
  test.afterAll(async () => {
    if (secondWorkspaces.length > 0) {
      const platform = await signIn('platform', inside(person.place.organizationId, person.place.workspaceId));
      for (const id of secondWorkspaces) {
        const gone = await platform.delete(`${API}/workspaces/${id}`);
        expect.soft(gone.ok(), `the second workspace is deleted: ${gone.status()}`).toBe(true);
      }
      await platform.dispose();
    }
    await person?.api.dispose();
  });

  /** All entries about this object in the log of one workspace, read as the platform administrator. */
  async function entriesOf(resourceId: string, workspaceId = person.place.workspaceId): Promise<Entry[]> {
    const platform = await signIn('platform', inside(person.place.organizationId, workspaceId));
    const at = `${API}/audit-logs?workspaceId=${workspaceId}&resourceId=${resourceId}&limit=100`;
    const { logs } = await read<{ logs: Entry[] }>(platform.get(at));
    await platform.dispose();
    return logs;
  }

  /** The entries about uploaded deliveries in the log of one workspace. */
  async function uploadsIn(workspaceId: string): Promise<Entry[]> {
    const platform = await signIn('platform', inside(person.place.organizationId, workspaceId));
    const at = `${API}/audit-logs?workspaceId=${workspaceId}&resource=table_delivery&limit=100`;
    const { logs } = await read<{ logs: Entry[] }>(platform.get(at));
    await platform.dispose();
    return logs;
  }

  const madeJustNow = (entry: Entry) => {
    const age = Date.now() - Date.parse(entry.timestamp ?? entry.createdAt ?? '');
    expect(Math.abs(age), 'the entry says when').toBeLessThan(300_000);
  };

  /** The one entry about this object, whole. */
  async function entryOf(resourceId: string, action: string, resource: string): Promise<Entry> {
    const found = async () => (await entriesOf(resourceId)).filter((entry) => entry.action === action && entry.resource === resource);
    await expect.poll(async () => (await found()).length, EXPECT_SOON).toBe(1);
    return (await found())[0];
  }

  /** A second workspace of the same organisation, where the person is an administrator too. Deleted at the end. */
  async function secondWorkspace(): Promise<{ workspaceId: string; api: APIRequestContext }> {
    const { organizationId } = person.place;
    const platform = await signIn('platform', inside(organizationId, person.place.workspaceId));
    const data = { name: `Second ${randomUUID()}`, type: 'internal', ownerOrganizationId: organizationId };
    const { id } = await read<Named>(platform.post(`${API}/workspaces`, { data }));
    secondWorkspaces.push(id);
    const member = { userId, organizationId, roleId: WORKSPACE_ADMIN };
    await read(platform.post(`${API}/workspaces/${id}/members`, { data: member, headers: inside(organizationId, id) }));
    await platform.dispose();
    return { workspaceId: id, api: await signIn('scientist', inside(organizationId, id)) };
  }

  /** A report that was checked, and its certificate issued by the person on the page. */
  async function certificateOf(page: Page, title: string): Promise<{ space: ReportSpace; id: string }> {
    const space = await ReportSpace.open(person, title);
    const [report, tables] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    await space.verify(report.id, tables.id);
    await space.open(page, 'scientist', '/certificates/new');
    const boxes = page.getByTestId('certificate-issue-page').getByRole('checkbox');
    await expect(boxes).not.toHaveCount(0);
    for (const box of await boxes.all()) await box.check();
    await typeIdentity(page, identityOf(person));
    await page.getByRole('button', { name: 'Issue the certificate' }).click();
    await expect(page.getByTestId('certificate-page')).toBeVisible({ timeout: 60_000 });
    const [{ id }] = await space.get<Named[]>('/certificates');
    return { space, id };
  }

  test('AC11 FR21 — an uploaded report and an uploaded delivery are each in the log, without the name of the file', async () => {
    const space = await ReportSpace.open(person, 'Audit of uploads');
    const report = await space.addReport('report-draft-1.docx');
    const tables = await space.addTables('tables-delivery-1.zip');
    const uploads = [
      { id: report.id, resource: 'report_document', file: 'report-draft-1.docx', hash: sha256(fixture('report-draft-1.docx')) },
      { id: tables.id, resource: 'table_delivery', file: 'tables-delivery-1.zip', hash: packageHash(fixture('tables-delivery-1.zip')) },
    ];
    for (const { id, resource, file, hash } of uploads) {
      const entry = await entryOf(id, `${resource}.uploaded`, resource);
      expect(entry).toMatchObject({ userId, workspaceId: person.place.workspaceId });
      expect(entry.changes).toEqual({ projectId: person.place.projectId, spaceId: space.id, sha256: hash });
      madeJustNow(entry);
      expect(JSON.stringify(entry)).not.toContain(file);
    }
  });

  test('AC9 FR18 — a certificate downloaded from its page is in the log, with the hash of the file that left', async ({ page }) => {
    const { space, id } = await certificateOf(page, 'Audit of certificates');

    for (const format of ['pdf', 'json']) {
      const button = page.getByRole('button', { name: new RegExp(`Download ${format}`, 'i') });
      const file = await downloadOf(page, () => button.click());
      const entry = await entryOf(id, 'export.downloaded', `report-verification-certificate-${format}`);
      expect(entry).toMatchObject({ userId, workspaceId: person.place.workspaceId });
      expect(entry.changes).toEqual({ projectId: person.place.projectId, spaceId: space.id, sha256: sha256(file.data) });
      madeJustNow(entry);
      expect(JSON.stringify(entry)).not.toContain(file.name);
    }
  });

  test('AC9 FR18 — a person of two workspaces downloads from the other one: the log of the owning workspace says so, the other log does not', async ({ page }) => {
    const { space, id } = await certificateOf(page, 'Audit of two workspaces');
    const second = await secondWorkspace();
    const sent = await second.api.get(space.path(`/certificates/${id}/file?format=json`));
    expect(sent.status(), await sent.text()).toBe(200);

    const entry = await entryOf(id, 'export.downloaded', 'report-verification-certificate-json');
    expect(entry).toMatchObject({ userId, workspaceId: person.place.workspaceId });
    expect(entry.changes).toMatchObject({ projectId: person.place.projectId, spaceId: space.id, sha256: sha256(await sent.body()) });
    expect(await entriesOf(id, second.workspaceId)).toEqual([]);
    await second.api.dispose();
  });

  test('AC11 FR21 — an upload sent from another workspace is refused, and neither log has an entry', async () => {
    const space = await ReportSpace.open(person, 'Upload from another workspace');
    const second = await secondWorkspace();
    const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': 'tables-delivery-1.zip' };
    const refused = await second.api.post(space.path('/deliveries'), { data: fixture('tables-delivery-1.zip'), headers });
    expect(refused.status(), await refused.text()).toBe(403);
    expect(await space.get<Named[]>('/deliveries')).toEqual([]);
    // Same file in the right workspace: once its entry is there, an entry of the refused one would be too.
    const tables = await space.addTables('tables-delivery-1.zip');
    await entryOf(tables.id, 'table_delivery.uploaded', 'table_delivery');
    const ofThisSpace = (await uploadsIn(person.place.workspaceId)).filter((entry) => entry.changes?.spaceId === space.id);
    expect(ofThisSpace.map((entry) => entry.resourceId)).toEqual([tables.id]);
    expect(await uploadsIn(second.workspaceId)).toEqual([]);
    await second.api.dispose();
  });
});
