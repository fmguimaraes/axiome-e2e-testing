import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, MAY_STOP } from '../AXI-3006/harness/runs';
import { administrator, approve, BEFORE, listed, outcomes, proposalOf, proposalsRoot, proposeText, refused, reject, studyOf, whoIs, withColleague, withStudy } from './harness/proposals';
import { NO_RECORDS, refusalOf } from './harness/records';

const WEEK = 7 * 24 * 3600 * 1000;

test.describe('AXI-3008 proposals: recorded, seen and decided', { tag: ['@SI-092', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });

  test('AXI-3089: a proposal holds what would change and who asked, and changes nothing by itself', async () => {
    const scientist = await Person.scientist();
    const asker = await whoIs(scientist);
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'Proposed only.');
      expect(proposal).toMatchObject({
        status: 'proposed', toolId: 'projects.update', runId: run.id, requestedBy: asker.id, projectId: study.id,
        madeBy: { skillId: 'update-this-project', modelId: 'demo-model' },
        dryRun: { before: { description: BEFORE }, after: { description: 'Proposed only.' } },
        versions: [{ author: 'agent', input: { id: study.id, body: { description: 'Proposed only.' } } }], decisions: [],
      });
      expect(proposal.toolVersion).toBeTruthy();
      expect(Math.abs(Date.parse(proposal.expiresAt) - Date.parse(proposal.createdAt) - WEEK)).toBeLessThan(60_000);
      expect(await studyOf(scientist, study.id)).toMatchObject({ description: BEFORE, version: study.version });
    });
  });

  test('AXI-3089: an edit is kept beside the version of the assistant, and only the edit is applied', async () => {
    const [scientist, admin] = [await Person.scientist(), await administrator()];
    const editor = await whoIs(admin);
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'As the assistant wrote it.');
      const input = (description: string) => ({ id: study.id, body: { description } });
      await refused(await approve(admin, proposal.id, { id: study.id, body: { name: '' } }), 400, 'AGENT_TOOL_INPUT_INVALID');
      expect((await studyOf(scientist, study.id)).description).toBe(BEFORE);
      expect((await approve(admin, proposal.id, input('As a person wrote it.'))).ok()).toBe(true);
      const decided = await proposalOf(scientist, proposal.id);
      expect(decided.versions.map(({ author, input: made }) => [author, made.body.description])).toEqual([['agent', 'As the assistant wrote it.'], ['approver', 'As a person wrote it.']]);
      expect(decided.versions[1].createdBy).toBe(editor.id);
      expect(decided.decisions[0]).toMatchObject({ outcome: 'approved', decidedBy: editor.id, versionId: decided.versions[1].id });
      expect(decided.status).toBe('applied');
      expect((await studyOf(scientist, study.id)).description).toBe('As a person wrote it.');
    });
  });

  test('AXI-3089: a rejection needs a reason, ends the proposal and changes nothing', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'To be rejected.');
      await refused(await reject(scientist, proposal.id, ' '), 400);
      expect((await proposalOf(scientist, proposal.id)).status).toBe('proposed');
      expect((await reject(scientist, proposal.id, 'Not the words we use.')).ok()).toBe(true);
      await refused(await approve(scientist, proposal.id), 409);
      const after = await proposalOf(scientist, proposal.id);
      expect(after.decisions).toMatchObject([{ outcome: 'rejected', reason: 'Not the words we use.' }]);
      expect((await studyOf(scientist, study.id)).description).toBe(BEFORE);
    });
  });

  test('AXI-3089 AXI-3100: two people approve at the same moment, and one decision and one change count', async () => {
    const [scientist, admin] = [await Person.scientist(), await administrator()];
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Approved twice.');
      const answers = await Promise.all([approve(scientist, proposal.id), approve(admin, proposal.id)]);
      expect(answers.map((each) => each.status()).filter((status) => status < 300)).toHaveLength(1);
      expect(answers.map((each) => each.status())).toContain(409);
      expect(outcomes(await proposalOf(scientist, proposal.id))).toEqual(['approved', 'applied']);
      expect(await studyOf(scientist, study.id)).toMatchObject({ description: 'Approved twice.', version: study.version + 1 });
    });
  });

  test('AXI-3089: a proposal is seen by whoever sees its study and holds the agents, and by nobody else', async () => {
    const [scientist, outsider] = [await Person.scientist(), await Person.outsider()];
    await withColleague(scientist, async (colleague) => {
      await withStudy(scientist, async (open) => {
        await withStudy(scientist, async (closed) => {
          const [seen, hidden] = [(await proposeText(scientist, open.id, 'Seen.')).proposal, (await proposeText(scientist, closed.id, 'Hidden.')).proposal];
          expect((await proposalOf(colleague, seen.id)).status).toBe('proposed');
          await refused(await colleague.api.get(`${proposalsRoot(colleague)}/${hidden.id}`), 404);
          await refused(await approve(colleague, hidden.id), 404);
          const listedIds = (await listed(colleague, 'status=proposed')).map(({ id }) => id);
          expect(listedIds).toContain(seen.id);
          expect(listedIds).not.toContain(hidden.id);
          expect((await outsider.api.get(`${proposalsRoot(scientist)}/${seen.id}`)).ok()).toBe(false);
          await refused(await outsider.api.get(`${proposalsRoot(outsider)}/${seen.id}`), 404);
          expect((await proposalOf(scientist, hidden.id)).status).toBe('proposed');
        }, 'private');
      });
    });
  });

  test('AXI-3089: once its study is deleted, a proposal opens for who could see the study, for nobody else, and is not listed', async () => {
    const [scientist, outsider] = [await Person.scientist(), await Person.outsider()];
    await withColleague(scientist, async (colleague) => {
      await withStudy(scientist, async (open) => {
        await withStudy(scientist, async (closed) => {
          const [seen, hidden] = [(await proposeText(scientist, open.id, 'Of a study all could see.')).proposal, (await proposeText(scientist, closed.id, 'Of a private study.')).proposal];
          const idsFor = async (person: Person, { runId }: { runId: string }) => (await listed(person, `runId=${runId}`)).map(({ id }) => id);
          expect(await idsFor(colleague, seen), 'control: listed while its study is there').toEqual([seen.id]);
          expect(await idsFor(scientist, hidden)).toEqual([hidden.id]);
          for (const { id } of [open, closed]) expect((await scientist.api.delete(`${API}/projects/${id}`)).ok()).toBe(true);

          expect(await proposalOf(colleague, seen.id)).toMatchObject({ id: seen.id, projectId: open.id });
          expect(await proposalOf(scientist, hidden.id)).toMatchObject({ id: hidden.id, projectId: closed.id });
          await refused(await colleague.api.get(`${proposalsRoot(colleague)}/${hidden.id}`), 404);
          await refused(await approve(colleague, hidden.id), 404);
          await refused(await outsider.api.get(`${proposalsRoot(outsider)}/${seen.id}`), 404);
          for (const [person, proposal] of [[scientist, seen], [scientist, hidden], [colleague, seen]] as const) expect(await idsFor(person, proposal)).toEqual([]);
        }, 'private');
      });
    });
  });

  test('AXI-3089: a person without the agents reads no proposal', async () => {
    const [scientist, member] = [await Person.scientist(), await Person.at('member', { organization: 'Harbour Test Institute', workspace: 'Harbour workspace', project: 'Arm comparison study' })];
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Not for a member.');
      expect((await studyOf(member, study.id)).description).toBe(BEFORE);
      await refused(await member.api.get(`${proposalsRoot(member)}/${proposal.id}`), 403);
      await refused(await approve(member, proposal.id), 403);
      expect((await proposalOf(scientist, proposal.id)).status).toBe('proposed');
    });
  });

  test('AXI-3089: the database refuses to rewrite or to remove a proposal, its versions and its decisions', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Kept as it is.');
      expect((await reject(scientist, proposal.id, 'Kept too.')).ok()).toBe(true);
      const held: Array<[string, string, string]> = [['agent_proposals', 'run_id', 'id'], ['agent_proposal_versions', 'created_by', 'proposal_id'], ['agent_proposal_decisions', 'reason', 'proposal_id']];
      for (const [table, column, key] of held) {
        const where = `WHERE ${key} = '${proposal.id}'`;
        expect(refusalOf(`SELECT 1 FROM ${table} ${where}`)).toBe('not refused');
        expect(refusalOf(`UPDATE ${table} SET ${column} = 'x' ${where}`)).toContain('append-only');
        expect(refusalOf(`DELETE FROM ${table} ${where}`)).toContain('append-only');
      }
      expect(await proposalOf(scientist, proposal.id)).toMatchObject({ runId: proposal.runId, decisions: [{ reason: 'Kept too.' }] });
    });
  });
});
