import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, eventsOf, MAY_STOP, reach, read } from '../AXI-3006/harness/runs';
import { applyAgain, approve, BEFORE, marksOf, outcomes, proposalOf, proposalsRoot, proposeProtocol, proposeText, questionsOf, refused, reject, studyOf, whoIs, withColleague, withoutRight, withStudy } from './harness/proposals';
import { holdStudy, NO_RECORDS, rows } from './harness/records';

const protocolOf = async (person: Person, projectId: string) =>
  JSON.stringify(await read<unknown>(person.api.get(`${API}/projects/${projectId}/study/protocol`)));

/** What the run was told in the end of its proposal. An approval is not the end: its outcome follows. */
async function toldTo(person: Person, runId: string): Promise<Record<string, unknown>> {
  const heard = async () => (await eventsOf(person, runId)).filter(({ type }) => type === 'proposal_decided');
  await expect.poll(async () => (await heard()).at(-1)?.detail.outcome ?? 'approved', { timeout: 30_000 }).not.toBe('approved');
  return (await heard()).at(-1)!.detail;
}

test.describe('AXI-3008 an approved proposal is applied', { tag: ['@SI-010', '@SI-092', '@SI-081'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });

  test('AXI-3100: the approver makes the change once, however often it is asked for', async () => {
    const scientist = await Person.scientist();
    const approver = await whoIs(scientist);
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Made once.');
      expect((await approve(scientist, proposal.id)).ok()).toBe(true);
      const after = await studyOf(scientist, study.id);
      expect(after).toMatchObject({ description: 'Made once.', version: study.version + 1 });
      const again = await Promise.all([applyAgain(scientist, proposal.id), applyAgain(scientist, proposal.id)]);
      expect(again.map((each) => each.ok())).toEqual([true, true]);
      expect((await studyOf(scientist, study.id)).version).toBe(after.version);
      const { decisions, status } = await proposalOf(scientist, proposal.id);
      expect(status).toBe('applied');
      expect(decisions).toMatchObject([{ outcome: 'approved', decidedBy: approver.id }, { outcome: 'applied', decidedBy: approver.id, entity: { kind: 'project', id: study.id } }]);
    });
  });

  test('AXI-3100: an approver without the right changes nothing, which is recorded, and somebody with the right can apply it', async () => {
    const scientist = await Person.scientist();
    await withColleague(scientist, (colleague) => withStudy(scientist, async (study) => {
      const { runId, proposal } = await proposeProtocol(scientist, study.id);
      const before = await protocolOf(scientist, study.id);
      await withoutRight('sap:update', async () => void (await refused(await approve(colleague, proposal.id), 403, 'AGENT_PROPOSAL_NOT_PERMITTED')));
      expect(await proposalOf(scientist, proposal.id)).toMatchObject({ status: 'approved', application: { state: 'refused', reason: expect.stringContaining('sap:update') } });
      expect(await protocolOf(scientist, study.id)).toBe(before);
      await read(applyAgain(colleague, proposal.id));
      expect(outcomes(await proposalOf(scientist, proposal.id))).toEqual(['approved', 'applied']);
      expect(await protocolOf(scientist, study.id)).toContain('Does it work?');
      expect((await toldTo(scientist, runId)).outcome).toBe('applied');
      await scientist.api.post(`${API}/agent-runs/${runId}/cancel`);
    }));
  });

  test('AXI-3100: a change that is already in place ends as unchanged: nothing is written or marked, and the run is told', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, BEFORE);
      expect((await approve(scientist, proposal.id)).ok()).toBe(true);
      expect((await proposalOf(scientist, proposal.id)).status).toBe('unchanged');
      expect(await studyOf(scientist, study.id)).toMatchObject({ description: BEFORE, version: study.version });
      expect(await marksOf(scientist, study.id)).toEqual([]);
      expect((await toldTo(scientist, run.id)).outcome).toBe('unchanged');
      const real = (await proposeText(scientist, study.id, 'A real change.')).proposal;
      expect((await approve(scientist, real.id)).ok()).toBe(true);
      expect(await marksOf(scientist, study.id)).toHaveLength(1);
    });
  });

  test('AXI-3089 AXI-3100: a rejection and its reason reach the run, which goes on without the change', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { runId, proposal } = await proposeProtocol(scientist, study.id);
      const before = await protocolOf(scientist, study.id);
      expect((await reach(scientist, runId, ['acting', 'paused'])).state).toMatch(/acting|paused/);
      expect((await reject(scientist, proposal.id, 'The objective is too wide.')).ok()).toBe(true);
      expect((await toldTo(scientist, runId)).outcome).toBe('rejected');
      const heard = () => rows<{ body: string }>(`SELECT body FROM agent_run_content WHERE run_id = '${runId}' AND kind = 'decision'`, 'agents-db');
      await expect.poll(() => heard().map(({ body }) => body).join(' ')).toContain('The objective is too wide.');
      await expect.poll(async () => JSON.stringify(await questionsOf(scientist, runId)), { timeout: 30_000 }).toContain('The protocol was not saved');
      expect(await protocolOf(scientist, study.id)).toBe(before);
      await scientist.api.post(`${API}/agent-runs/${runId}/cancel`);
    });
  });

  test('AXI-3100: when the answer to a change is lost, its outcome is unknown until a person settles it with a note', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Answer lost.');
      const holder = holdStudy(study.id, 9);
      await holder.held;
      await approve(scientist, proposal.id);
      expect(await proposalOf(scientist, proposal.id)).toMatchObject({ status: 'approved', application: { state: 'unknown' } });
      await holder.over;
      const settle = (note: string) => scientist.api.post(`${proposalsRoot(scientist)}/${proposal.id}/application/outcome`, { data: { outcome: 'applied', note } });
      await expect.poll(async () => (await studyOf(scientist, study.id)).description).toBe('Answer lost.');
      await refused(await settle(''), 400);
      await read(settle('The study has the new words.'));
      const settled = await proposalOf(scientist, proposal.id);
      expect(settled).toMatchObject({ status: 'applied', application: null });
      expect(settled.decisions[1]).toMatchObject({ outcome: 'applied', reason: 'The study has the new words.' });
      expect((await studyOf(scientist, study.id)).version).toBe(study.version + 1);
    });
  });
});
