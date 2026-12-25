import { expect, test } from '@playwright/test';
import { API, isPdf, isZip, platformAdministrator, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { ELSEWHERE, NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';

/** AXI-3330 (NFR6): the entry of a download is in the log of the workspace that owns the report, whichever one is selected. */
interface Entry { action: string; resourceId: string | null; workspaceId: string | null }

const FILES = [
  ['the QC report as PDF', '/qc-report?format=pdf', isPdf],
  ['the QC report as spreadsheet', '/qc-report?format=xlsx', isZip],
  ['the annotated Word copy', '/annotated-docx', isZip],
] as const;

test.describe('The log of downloads', { tag: ['@SI-010', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });

  test('AXI-3330 — with another workspace selected, each download is recorded once, with the owner of the report', async () => {
    const owner = await signatory();
    const [atHome, elsewhere] = [await platformAdministrator(), await Person.at('platform', ELSEWHERE)];
    try {
      expect(elsewhere.place.workspaceId, 'another workspace is selected').not.toBe(owner.place.workspaceId);
      const space = await ReportSpace.open(owner, 'Downloads from elsewhere');
      const [report, tables] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
      const run = await space.verify(report.id, tables.id);
      const recorded = async (): Promise<Entry[]> => {
        const answer = await atHome.api.get(`${API}/audit-logs?action=export.downloaded&resourceId=${run.id}&limit=100`);
        expect(answer.ok(), `the log: ${answer.status()}`).toBe(true);
        return ((await answer.json()) as { logs: Entry[] }).logs.filter(({ resourceId }) => resourceId === run.id);
      };
      expect(await recorded(), 'nothing was downloaded yet').toEqual([]);

      for (const [index, [what, path, isRight]] of FILES.entries()) {
        const answer = await elsewhere.api.get(space.path(`/verification-runs/${run.id}${path}`));
        expect(answer.status(), what).toBe(200);
        expect(isRight(await answer.body()), what).toBe(true);
        await expect.poll(async () => (await recorded()).length, { message: `the entry of ${what}`, timeout: 30_000 }).toBe(index + 1);
      }
      expect(new Set((await recorded()).map(({ workspaceId }) => workspaceId))).toEqual(new Set([owner.place.workspaceId]));
    } finally {
      await Promise.all([owner, atHome, elsewhere].map(({ api }) => api.dispose()));
    }
  });
});
