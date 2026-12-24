import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, eventsOf, MAY_STOP, read } from '../AXI-3006/harness/runs';
import { administrator, approve, proposalOf, proposeText, reject, whoIs, withStudy } from './harness/proposals';
import { NO_RECORDS, refusalOf, rows } from './harness/records';

interface Ref { kind: string; id: string }
interface Recorded { id: string; type: string; actor: string; subject_kind: string; subject_id: string; project_id: string; inputs: Ref[]; outputs: Ref[]; meta: Record<string, unknown> }

const recordedOf = (runId: string) => rows<Recorded>(`SELECT * FROM provenance_events WHERE meta->>'runId' = '${runId}' OR (subject_kind = 'AgentRun' AND subject_id = '${runId}') ORDER BY timestamp, id`);
const ofType = (recorded: Recorded[], type: string) => recorded.filter((each) => each.type === type);

async function settledRecord(runId: string, decisions: number): Promise<Recorded[]> {
  const written = () => recordedOf(runId).filter(({ type }) => type === 'AGENT_CHANGE_DECIDED' || type === 'AGENT_CHANGE_APPLICATION').length;
  await expect.poll(written, { timeout: 30_000 }).toBe(decisions);
  return recordedOf(runId);
}

test.describe('AXI-3008 provenance of the work of agents and of the decisions of people', { tag: ['@SI-016', '@SI-092', '@SI-081'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_RECORDS);
  test.describe.configure({ timeout: 120_000 });

  test('AXI-3104: every action, proposal, decision and change is linked to the run, the people and the study', async () => {
    const [scientist, admin] = [await Person.scientist(), await administrator()];
    const [asker, approver] = [await whoIs(scientist), await whoIs(admin)];
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'With its provenance.');
      expect((await approve(admin, proposal.id)).ok()).toBe(true);
      const recorded = await settledRecord(run.id, 2);
      const [runRef, entity] = [{ kind: 'AgentRun', id: run.id }, { kind: 'project', id: study.id }];
      const [proposed, decided, applied] = ['PROPOSED', 'DECIDED', 'APPLICATION'].map((what) => ofType(recorded, `AGENT_CHANGE_${what}`));
      expect([proposed.length, decided.length, applied.length]).toEqual([1, 1, 1]);
      expect(proposed[0]).toMatchObject({ actor: asker.id, subject_id: proposal.id, project_id: study.id, meta: { via: 'assistant', proposalId: proposal.id } });
      expect(proposed[0].inputs).toEqual(expect.arrayContaining([runRef, entity]));
      expect(decided[0]).toMatchObject({ actor: approver.id, meta: { outcome: 'approved', requestedBy: asker.id } });
      expect(decided[0].inputs).toEqual(expect.arrayContaining([runRef, entity, { kind: 'AgentProposal', id: proposal.id }]));
      expect(applied[0]).toMatchObject({ actor: approver.id, outputs: [entity], meta: { outcome: 'applied', approvedBy: approver.id } });
      expect(applied[0].inputs).toContainEqual({ kind: 'AgentProposalDecision', id: decided[0].subject_id });
    });
  });

  test('AXI-3104: each tool the run called is one action on record, and the replay agrees with it', async () => {
    const scientist = await Person.scientist();
    const asker = await whoIs(scientist);
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'To be compared.');
      expect((await reject(scientist, proposal.id, 'Only for the record.')).ok()).toBe(true);
      const calls = (await eventsOf(scientist, run.id)).filter(({ type }) => type === 'tool_call').map(({ seq }) => seq);
      expect(calls.length).toBeGreaterThan(1);
      const actions = () => ofType(recordedOf(run.id), 'AGENT_ACTION_TAKEN');
      await expect.poll(() => actions().map(({ meta }) => meta.seq).sort((a, b) => Number(a) - Number(b)), { timeout: 30_000 }).toEqual(calls);
      expect(actions().every(({ actor, subject_id }) => actor === asker.id && subject_id === run.id)).toBe(true);
      const [decided] = ofType(await settledRecord(run.id, 1), 'AGENT_CHANGE_DECIDED');
      expect(decided.meta).toMatchObject({ outcome: 'rejected' });
      expect(JSON.stringify(recordedOf(run.id))).not.toMatch(/Only for the record|To be compared/);
      const replay = await read<{ proposals: Array<{ proposal: { id: string }; provenance: string }> }>(scientist.api.get(`${API}/agent-runs/${run.id}/replay`));
      expect(replay.proposals).toMatchObject([{ proposal: { id: proposal.id }, provenance: 'agrees' }]);
    });
  });

  test('AXI-3104: the record cannot be changed or removed', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'Kept.');
      await expect.poll(() => recordedOf(run.id).some(({ id }) => id === proposal.id)).toBe(true);
      expect(refusalOf(`UPDATE provenance_events SET actor = 'x' WHERE id = '${proposal.id}'`)).toContain('append-only');
      expect(refusalOf(`DELETE FROM provenance_events WHERE id = '${proposal.id}'`)).toContain('append-only');
      expect(refusalOf(`SELECT 1 FROM provenance_events WHERE id = '${proposal.id}'`)).toBe('not refused');
      expect((await proposalOf(scientist, proposal.id)).status).toBe('proposed');
    });
  });
});
