import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { eventsOf, MAY_STOP } from '../AXI-3006/harness/runs';
import { BEFORE, proposeText, studyOf, whoIs, withStudy } from './harness/proposals';
import { approvedCopy, copyThatExpires, NO_RECORDS, rows } from './harness/records';

const SLOW = process.env.AGENTS_LOCAL_SLOW === '1';
const NOT_SLOW = 'waits up to 11 minutes for the timer of the platform: set AGENTS_LOCAL_SLOW=1 and AGENTS_LOCAL_DOCKER=1, and run AXI-3008/AXI-3094-timer';
const MINUTE = 60_000;

interface Written { phase: string; outcome: string; decided_by: string | null; reason: string | null }
/** Read in the database: the API says “expired” from the time alone, also when nobody wrote it down. */
const written = (id: string) =>
  rows<Written>(`SELECT phase, outcome, decided_by, reason FROM agent_proposal_decisions WHERE proposal_id = '${id}' ORDER BY phase`);

test.describe('AXI-3008 the timer that writes down an expiry', { tag: ['@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!SLOW, NOT_SLOW);
  test.skip(!MAY_STOP, NO_RECORDS);
  test.describe.configure({ timeout: 15 * MINUTE });

  test('AXI-3094: the timer writes that an overdue proposal expired and that an approved one was not applied in time, and tells the run', async () => {
    const scientist = await Person.scientist();
    const { id: approver } = await whoIs(scientist);
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'For the timer.');
      const overdue = copyThatExpires(proposal.id, "- interval '1 minute'");
      const approved = approvedCopy(proposal.id, approver, "- interval '1 minute'");
      const inTime = copyThatExpires(proposal.id, "+ interval '1 hour'");
      const approval = { phase: 'decision', outcome: 'approved', decided_by: approver, reason: null };
      await expect.poll(() => written(overdue).length, { timeout: 11 * MINUTE, intervals: [5000] }).toBe(1);
      expect(written(overdue)).toEqual([{ phase: 'decision', outcome: 'expired', decided_by: null, reason: 'Not decided in time.' }]);
      const failure = { phase: 'application', outcome: 'failed', decided_by: null, reason: 'It was approved, but not applied in time.' };
      await expect.poll(() => written(approved), { timeout: MINUTE }).toEqual([approval, failure]);
      expect(written(inTime), 'one whose time has not come is left alone').toEqual([]);
      const told = async (id: string) =>
        (await eventsOf(scientist, run.id)).filter(({ type, detail }) => type === 'proposal_decided' && detail.proposal_id === id).map(({ detail }) => detail.outcome);
      await expect.poll(() => told(overdue), { timeout: 2 * MINUTE }).toEqual(['expired']);
      await expect.poll(() => told(approved), { timeout: 2 * MINUTE }).toEqual(['approved', 'failed']);
      expect(await told(inTime)).toEqual([]);
      expect((await studyOf(scientist, study.id)).description).toBe(BEFORE);
    });
  });
});
