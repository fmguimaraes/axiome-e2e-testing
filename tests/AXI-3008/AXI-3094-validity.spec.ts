import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, MAY_STOP, read, reach } from '../AXI-3006/harness/runs';
import { approve, BEFORE, change, outcomes, proposalOf, proposeProtocol, proposeText, refused, studyOf, withColleague, withoutRight, withStudy } from './harness/proposals';
import { NO_RECORDS, rows, sql } from './harness/records';

const cancel = (person: Person, runId: string) => read(person.api.post(`${API}/agent-runs/${runId}/cancel`));

/** Nobody can wait seven days: the same proposal of the same run again, whose time ends then. */
function copyThatExpires(id: string, when: string): string {
  const copy = randomUUID();
  const kept = 'workspace_id, project_id, target_kind, target_id, tool_id, tool_version, run_id, requested_by, dry_run_result, target_fingerprint, model_id, skill_id, skill_version';
  sql(`BEGIN;
    INSERT INTO agent_proposals (id, idempotency_key, created_at, expires_at, ${kept})
      SELECT '${copy}', '${copy}', now() - interval '8 days', now() ${when}, ${kept} FROM agent_proposals WHERE id = '${id}';
    INSERT INTO agent_proposal_versions (id, proposal_id, author, input, content_hash, created_by)
      SELECT gen_random_uuid(), '${copy}', author, input, content_hash, created_by FROM agent_proposal_versions WHERE proposal_id = '${id}';
    COMMIT;`);
  return copy;
}

test.describe('AXI-3008 proposals that can no longer be approved', { tag: ['@SI-092', '@SI-081'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });

  test('AXI-3094: a change of the same field makes the proposal stale, a change of another field does not', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const open = (await proposeText(scientist, study.id, 'Still good.')).proposal;
      await change(scientist, study.id, { name: `${study.name} renamed` });
      expect((await approve(scientist, open.id)).ok()).toBe(true);
      expect((await studyOf(scientist, study.id)).description).toBe('Still good.');
      const late = (await proposeText(scientist, study.id, 'Too late.')).proposal;
      await change(scientist, study.id, { description: 'Written by hand.' });
      await refused(await approve(scientist, late.id), 409);
      const refusedOne = await proposalOf(scientist, late.id);
      expect([refusedOne.status, outcomes(refusedOne)]).toEqual(['stale', ['stale']]);
      expect((await studyOf(scientist, study.id)).description).toBe('Written by hand.');
    });
  });

  test('AXI-3094: approving one change makes another change of the same field stale', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const [first, second] = [(await proposeText(scientist, study.id, 'First.')).proposal, (await proposeText(scientist, study.id, 'Second.')).proposal];
      expect((await approve(scientist, first.id)).ok()).toBe(true);
      await refused(await approve(scientist, second.id), 409);
      expect((await proposalOf(scientist, second.id)).status).toBe('stale');
      expect((await studyOf(scientist, study.id)).description).toBe('First.');
    });
  });

  test('AXI-3094: a proposal whose study was deleted is marked stale and approves nothing', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'For a study that is gone.');
      expect((await scientist.api.delete(`${API}/projects/${study.id}`)).ok()).toBe(true);
      expect((await approve(scientist, proposal.id)).ok()).toBe(false);
      const decisions = () => rows<{ outcome: string }>(`SELECT outcome FROM agent_proposal_decisions WHERE proposal_id = '${proposal.id}'`);
      await expect.poll(decisions, { message: 'EC4: the proposal is marked stale' }).toEqual([{ outcome: 'stale' }]);
    });
  });

  test('AXI-3094: cancelling a run expires what it proposed, and nothing of another run', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const other = (await proposeText(scientist, study.id, 'Of another run.')).proposal;
      const { runId, proposal } = await proposeProtocol(scientist, study.id);
      expect(proposal.status).toBe('proposed');
      await cancel(scientist, runId);
      await expect.poll(async () => (await proposalOf(scientist, proposal.id)).status).toBe('expired');
      await refused(await approve(scientist, proposal.id), 409);
      expect((await approve(scientist, other.id)).ok()).toBe(true);
      expect((await studyOf(scientist, study.id)).description).toBe('Of another run.');
    });
  });

  test('AXI-3094 AXI-3100: an approved change that nobody could make is recorded as failed when its run is cancelled', async () => {
    const scientist = await Person.scientist();
    await withColleague(scientist, (colleague) => withStudy(scientist, async (study) => {
      const { runId, proposal } = await proposeProtocol(scientist, study.id);
      await withoutRight('sap:update', async () => void (await refused(await approve(colleague, proposal.id), 403, 'AGENT_PROPOSAL_NOT_PERMITTED')));
      expect((await proposalOf(scientist, proposal.id)).status).toBe('approved');
      await cancel(scientist, runId);
      await expect.poll(async () => (await proposalOf(scientist, proposal.id)).status).toBe('failed');
      const [, failure] = (await proposalOf(scientist, proposal.id)).decisions;
      expect(failure).toMatchObject({ outcome: 'failed', reason: expect.stringContaining('run was cancelled') });
      expect((await reach(scientist, runId)).state).toBe('cancelled');
    }));
  });

  test('AXI-3094: past its time a proposal is expired and cannot be approved, and before its time it can', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'In time.');
      const [late, inTime] = [copyThatExpires(proposal.id, "- interval '1 minute'"), copyThatExpires(proposal.id, "+ interval '1 hour'")];
      expect((await proposalOf(scientist, late)).status).toBe('expired');
      await refused(await approve(scientist, late), 409);
      expect((await studyOf(scientist, study.id)).description).toBe(BEFORE);
      expect((await approve(scientist, inTime)).ok()).toBe(true);
      expect((await studyOf(scientist, study.id)).description).toBe('In time.');
    });
  });
});
