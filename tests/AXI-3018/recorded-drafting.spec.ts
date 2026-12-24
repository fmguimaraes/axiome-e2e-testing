import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { ServiceCopy } from '../AXI-3012/harness/measuring';

/**
 * Epic AXI-3018, what the agent service does with recorded answers of a model. No stack and no model: each test works on a
 * copy of the service, with its own suite of cases.
 */
const HAS_SOURCE = Boolean(process.env.AGENTS_SRC);
const NO_SOURCE = 'set AGENTS_SRC to the checkout of the agent service, with its .venv';
const tool = (name: string) => fileURLToPath(new URL(`harness/${name}.py`, import.meta.url));

interface Recorded {
  answer: string; told: string[]; sentences: string[]; values: string[]; proposals: number;
  checks: Array<{ passed: boolean; claims: number; verified: number; failures: string[] }>;
}

test.describe('Drafting on recorded answers', { tag: ['@SI-085', '@SI-086', '@SI-092'] }, () => {
  test.skip(!HAS_SOURCE, NO_SOURCE);
  test.describe.configure({ timeout: 180_000 });
  let service: ServiceCopy;

  test.beforeEach(() => { service = new ServiceCopy(); });
  test.afterEach(() => service.remove());

  const recorded = (name: string): Recorded => {
    const { code, stdout, stderr } = service.script(tool('recorded_draft'), name);
    expect(code, stderr).toBe(0);
    return JSON.parse(stdout.trim().split('\n').pop()!) as Recorded;
  };

  test('AXI-3142 — a number altered twice: one more try, no proposal, and the run says that the check failed', () => {
    const run = recorded('altered-claim');
    expect(run.checks.map(({ passed }) => passed)).toEqual([false, false]);
    expect(run.checks[0].failures).toContain('claim_altered');
    expect(run.proposals).toBe(0);
    expect(run.told.join('')).toContain('claim_altered');
    for (const sentence of run.sentences) expect(run.told.join(''), 'a text that failed is not shown').not.toContain(sentence);
    expect(run.answer).toMatch(/fail|not pass/i);
  });

  test('AXI-3142 — what the model is told holds no value of a table outside the written sentences', () => {
    const run = recorded('faithful');
    let told = run.told.join('');
    for (const sentence of run.sentences) {
      expect(told).toContain(sentence);
      told = told.replaceAll(sentence, '');
    }
    const decimals = run.values.filter((value) => value.includes('.'));
    expect(decimals.length).toBeGreaterThan(20);
    expect(decimals.filter((value) => told.includes(value))).toEqual([]);
  });

  test('AXI-3142 — two runs on the same tables state the same numbers, whatever order the model gave', () => {
    const [first, again, reordered] = ['faithful', 'faithful', 'reordered'].map(recorded);
    expect(again).toEqual(first);
    expect(first.checks).toEqual([{ passed: true, claims: expect.any(Number), verified: first.checks[0].claims, failures: [] }]);
    expect(reordered.checks).toEqual(first.checks);
    expect(reordered.sentences).toEqual(first.sentences);
    expect([first.proposals, reordered.proposals]).toEqual([1, 1]);
  });

  test('AXI-3143 — the drafting suite passes, and a suite that fails stops the publication by name', () => {
    const publish = () => {
      const { code, stderr } = service.python('src.drafting', 'publish', '1.0.2');
      expect(code, 'hand-written answers open nothing').toBe(1);
      return stderr;
    };
    const kept = () => {
      const { code, stdout, stderr } = service.script(tool('keep_scorecard'));
      return { code, said: stdout + stderr };
    };
    expect(publish()).toContain('there is no scorecard');
    const passed = kept();
    expect(passed.code, passed.said).toBe(0);
    expect(publish(), 'the suite itself is no reason').not.toMatch(/task_completion|is required/);

    // The model says that it proposed, and proposes nothing.
    service.editRecordings('run-acting', (content) => (content.some(({ name }) => name === 'section_drafts_create_assembled') ? [{ type: 'text', text: 'I proposed the section.' }] : null), 'evals/drafting/recordings');
    const failed = kept();
    expect(failed.code, failed.said).not.toBe(0);
    expect(publish()).toMatch(/task_completion/);
    const { stdout } = service.python('src.drafting', 'check');
    expect(stdout).toContain('as built');
  });
});
