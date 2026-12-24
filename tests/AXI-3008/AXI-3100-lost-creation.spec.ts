import { expect, test, type Page } from '@playwright/test';
import { inHome, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, MAY_STOP, read } from '../AXI-3006/harness/runs';
import { mark, marksOfKind, saysItsOrigin, withMarksRead } from './harness/marks';
import { proposalOf, proposalsRoot, proposeProtocol, refused, whoIs, withStudy } from './harness/proposals';
import { approvedCopy, holdStudy, NO_RECORDS, sql } from './harness/records';
import { addResult, approveMethod } from '../AXI-3019/harness/people';
import { cancel, playUntil } from '../AXI-3019/harness/play';
import { METHODS, SCORE } from '../AXI-3019/harness/planned';
import { armRows, Study } from '../AXI-3019/harness/study';

/** Longer than the ten seconds the platform waits for the answer to a protocol. */
const LONGER_THAN_THE_ANSWER = 13;
const state = (page: Page) => page.getByTestId('proposal-state').first();
const protocolPage = (projectId: string) => inHome(`/projects/${projectId}/study/protocol`);
const protocolAt = (projectId: string) => `${API}/projects/${projectId}/study/protocol`;
const protocolId = async (person: Person, projectId: string) =>
  (await read<{ record: { id: string } | null }>(person.api.get(protocolAt(projectId)))).record?.id;

async function settle(page: Page, created: string): Promise<void> {
  const form = page.getByTestId('proposal-settle-form');
  await form.getByLabel('The change was made').check();
  await form.getByTestId('proposal-settle-entity').fill(created);
  await form.getByLabel('How do you know?').fill('I read it on the page of the protocol.');
  await form.getByTestId('proposal-settle').click();
}

test.describe('AXI-3008 what a lost change created', { tag: ['@SI-010', '@SI-092', '@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_RECORDS);
  test.describe.configure({ timeout: 170_000 });

  test('AXI-3100 AXI-3112: a person names what a lost change created, only that is taken, and it carries the mark', async ({ page }) => {
    const scientist = await Person.scientist();
    const { name: approver } = await whoIs(scientist);
    await withStudy(scientist, (other) => withStudy(scientist, async (study) => {
      const written = { title: 'Of a person', objective: 'Of a person', studyPopulation: 'Invented subjects', text: 'Of a person' };
      await read(scientist.api.put(protocolAt(other.id), { data: written }));
      const ofAnother = (await protocolId(scientist, other.id))!;
      const { runId, proposal } = await proposeProtocol(scientist, study.id);
      expect(await protocolId(scientist, study.id)).toBeUndefined();
      await openAs(page, 'scientist', `/assistant/proposals/${proposal.id}`);
      await expect(page.getByTestId('proposal-changes')).toBeVisible();
      const holder = holdStudy(study.id, LONGER_THAN_THE_ANSWER);
      await holder.held;
      await page.getByTestId('proposal-approve').click();
      await expect(state(page)).toHaveAttribute('data-state', 'unknown', { timeout: 40_000 });
      await holder.over;
      await expect.poll(() => protocolId(scientist, study.id), { timeout: 30_000, message: 'the change was made after all' }).toBeTruthy();
      const created = (await protocolId(scientist, study.id))!;

      await settle(page, ofAnother);
      await expect(page.getByTestId('proposal-notice')).toContainText('this change did not create what you named');
      await expect(state(page)).toHaveAttribute('data-state', 'unknown');
      const outcome = { outcome: 'applied', note: 'By the API.', entityId: ofAnother };
      await refused(await scientist.api.post(`${proposalsRoot(scientist)}/${proposal.id}/application/outcome`, { data: outcome }), 400, 'AGENT_PROPOSAL_ENTITY_UNKNOWN');
      expect((await proposalOf(scientist, proposal.id)).decisions).toHaveLength(1);

      await settle(page, created);
      await expect(state(page)).toHaveAttribute('data-state', 'applied');
      const settled = { outcome: 'applied', entity: { kind: 'study_protocol', id: created }, reason: 'I read it on the page of the protocol.' };
      expect((await proposalOf(scientist, proposal.id)).decisions[1]).toMatchObject(settled);
      await page.goto(protocolPage(study.id));
      await saysItsOrigin(page, mark(page), { runId, approver });
      await withMarksRead(page, 'study_protocol', () => page.goto(protocolPage(other.id)));
      await expect(page.getByTestId('project-protocol-page')).toBeVisible();
      await expect(mark(page), 'the protocol of a person has none').toHaveCount(0);
      await scientist.api.post(`${API}/agent-runs/${runId}/cancel`);
    }));
  });

  test('AXI-3100: an analysis that a person made in the same study is not taken as what a lost launch created', async () => {
    for (const method of METHODS) await approveMethod(method);
    const scientist = await Person.scientist();
    const { id: userId } = await whoIs(scientist);
    const study = await Study.begin(scientist);
    try {
      const datasetId = await study.addData(armRows(), 'Arms');
      const ofAPerson = await addResult(scientist, { projectId: study.id, datasetId }, 'Of a person', false);
      await study.plan([SCORE]);
      const { id: runId } = await study.ask('run-planned-analyses', 'Run the planned analyses');
      const { proposal } = (await playUntil(scientist, runId, 'proposal')).at(-1)!;
      expect(proposal!.toolId).toBe('studies.launch_question');
      // Its browser and the platform were lost while they launched it, an hour ago.
      const lost = approvedCopy(proposal!.id, userId, "+ interval '1 day'");
      sql(`INSERT INTO agent_proposal_attempts (id, proposal_id, number, event, actor_id, created_at)
        VALUES (gen_random_uuid(), '${lost}', 1, 'started', '${userId}', now() - interval '1 hour');`);
      expect(await proposalOf(scientist, lost)).toMatchObject({ application: { state: 'unknown' } });
      const outcome = { outcome: 'applied', note: 'I think it is this one.', entityId: ofAPerson };
      await refused(await scientist.api.post(`${proposalsRoot(scientist)}/${lost}/application/outcome`, { data: outcome }), 400, 'AGENT_PROPOSAL_ENTITY_UNKNOWN');
      expect(await proposalOf(scientist, lost), 'it can still be settled').toMatchObject({ status: 'approved', application: { state: 'unknown' } });
      expect(await marksOfKind(scientist, 'analysis', [ofAPerson], study.id)).toEqual([]);
      await cancel(scientist, runId);
    } finally {
      await study.remove();
      await scientist.api.dispose();
    }
  });
});
