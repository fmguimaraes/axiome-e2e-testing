import { expect, test } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../AXI-3006/harness/runs';
import { ReportSpace } from '../AXI-3013/harness/reports';
import { TABLES } from '../AXI-3223/harness/planted';
import { hasReaders, NO_READERS, unspaced, wordsOf, type Named } from './harness/exports';
import { mark, saysItsOrigin } from './harness/marks';
import { administrator, approve, proposalOf, proposeWith, refused, reject, whoIs } from './harness/proposals';

interface Check { id: string; passed: boolean }
interface Plain { approvedBy: string | null; assistantOrigin: Array<{ kind: string; id: string; label: string; origins: Array<{ runId: string; approvedByName: string }> }> | null }

/** The drafts of the project, by address. */
async function draftsOf(person: Person): Promise<string[]> {
  const root = `${API}/projects/${person.place.projectId}/report-spaces`;
  const found: string[] = [];
  for (const { id } of listOf(await read<Named[]>(person.api.get(root)))) {
    const drafts = listOf(await read<Named[]>(person.api.get(`${root}/${id}/section-drafts`)));
    found.push(...drafts.map((draft) => `${root}/${id}/section-drafts/${draft.id}`));
  }
  return found;
}

/** In a report space of its own: an assistant sees the 50 newest of a project, and other tests leave many. */
async function requestFor(person: Person): Promise<string> {
  const space = await ReportSpace.open(person, 'Drafted section');
  await space.addTables(TABLES);
  return `Draft the study patients section in “${space.name}”`;
}

test.describe('AXI-3008 the mark of a drafted section', { tag: ['@SI-018', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!hasReaders(), NO_READERS);
  test.describe.configure({ timeout: 170_000 });

  test('AXI-3108 AXI-3110: the page, the plain export and the Word file of a drafted section name the run and who approved it, beside who approved the text', async ({ page }) => {
    const [scientist, admin] = [await Person.scientist(), await administrator()];
    const [author, approver] = [await whoIs(scientist), await whoIs(admin)];
    expect(author.name, 'two people, so that one cannot pass for the other').not.toBe(approver.name);
    const { projectId } = scientist.place;
    const { runId, proposal } = await proposeWith(scientist, projectId, 'draft-results-section', await requestFor(scientist));
    expect((await approve(admin, proposal.id)).ok()).toBe(true);
    const { entity } = (await proposalOf(scientist, proposal.id)).decisions.find(({ outcome }) => outcome === 'applied')!;
    expect(entity).toMatchObject({ kind: 'section_draft' });
    const draft = (await draftsOf(scientist)).find((each) => each.endsWith(entity!.id))!;
    expect(draft, 'it is stored').toBeTruthy();

    await openAs(page, 'scientist', draft.replace(API, '').replace('report-spaces', 'reports').replace('section-drafts', 'drafts'));
    await expect(page.getByTestId('report-draft-page')).toBeVisible();
    await saysItsOrigin(page, mark(page), { runId, approver: approver.name });

    const check = await read<Check>(scientist.api.post(`${draft}/checks`, { data: {} }));
    const word = () => scientist.api.get(`${draft}/word?purpose=internal`);
    await refused(await word(), 409, 'REPORT_DRAFT_NOT_APPROVED');
    await read(scientist.api.post(`${draft}/approvals`, { data: { checkId: check.id } }));

    const plain = await read<Plain>(scientist.api.get(`${draft}/export?purpose=internal`));
    const origins = [expect.objectContaining({ runId, approvedByName: approver.name })];
    expect(plain.assistantOrigin).toEqual([expect.objectContaining({ kind: 'section_draft', id: entity!.id, label: 'assistant-originated', origins })]);

    const file = await word();
    expect(file.ok(), `${file.status()}`).toBe(true);
    const header = wordsOf(await file.body(), 'word/header*.xml');
    expect(header).toContain(unspaced(`(${entity!.id}): assistant-originated; run ${runId}, approved by ${approver.name} on`));
    expect(header, 'and who approved the text').toContain(unspaced(`Approved by ${author.name} on`));
  });

  test('AXI-3110: a proposed section that is rejected is stored nowhere, so nothing of it can be exported', async () => {
    const scientist = await Person.scientist();
    const before = await draftsOf(scientist);
    const { proposal } = await proposeWith(scientist, scientist.place.projectId, 'draft-results-section', await requestFor(scientist));
    expect((await reject(scientist, proposal.id, 'Not this section.')).ok()).toBe(true);
    expect(await draftsOf(scientist)).toEqual(before);
  });
});
