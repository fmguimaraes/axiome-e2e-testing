import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideFixtureGovernance,
  isProtectedGateway,
  THROWAWAY_PROJECT,
  type GovernanceInput,
} from '../../tests/AXI-2913/harness/fixture-governance';
import { bothU, kruskalH, partialSpearman, rowsMentioningAll } from '../../tests/AXI-2913/fixtures/oracles';
import { isInterpretationNode } from '../../tests/AXI-2913/harness/template-question';
// @ts-expect-error — a plain .mjs module with no type declarations
import { flatten, renderReport, verdictOf } from '../../stacks/axi2913-acceptance/write-report.mjs';

/**
 * UT-ACCEPT-34900 .. UT-ACCEPT-34915 (epic AXI-2913 — AXI-3194, FR128–FR131, EC30, D15; SI-042).
 * Unit coverage of the acceptance-run tooling: the D15 governance gate (one decision, three
 * throwaway proofs), the brute-force oracles the per-area scenarios compare against, the guided
 * run's interpretation-node split, and the run-report writer. No network, no browser, no Docker.
 * Run via `npm run harness:unit`. See `UT.md`.
 */

const proven: GovernanceInput = { ruling: 'yes', throwawayEnv: THROWAWAY_PROJECT, apiBase: 'http://backend:3000', identityProven: true };
const ACT = 'publish a fixture rule';

test('UT-ACCEPT-34900 an owner ruling of "no" blocks every act and names D15', () => {
  const d = decideFixtureGovernance({ ...proven, ruling: 'no' }, ACT);
  assert.equal(d.allowed, false);
  assert.match((d as { blocked: string }).blocked, /^BLOCKED on D15 \(owner ruled no\): the owner must publish a fixture rule/);
});

test('UT-ACCEPT-34901 a ruling of "yes" allows an act with all three throwaway proofs', () => {
  assert.deepEqual(decideFixtureGovernance(proven, ACT), { allowed: true });
});

test('UT-ACCEPT-34902 without the throwaway marker the act is blocked, naming the variable', () => {
  const d = decideFixtureGovernance({ ...proven, throwawayEnv: undefined }, ACT);
  assert.equal(d.allowed, false);
  assert.match((d as { blocked: string }).blocked, /AXI2913_THROWAWAY_STACK unset/);
});

test('UT-ACCEPT-34903 a protected gateway blocks the act even with the marker set', () => {
  const d = decideFixtureGovernance({ ...proven, apiBase: 'http://localhost:3000' }, ACT);
  assert.equal(d.allowed, false);
  assert.match((d as { blocked: string }).blocked, /protected gateway/);
});

test('UT-ACCEPT-34904 an unproven throwaway identity blocks the act', () => {
  const d = decideFixtureGovernance({ ...proven, identityProven: false }, ACT);
  assert.equal(d.allowed, false);
  assert.match((d as { blocked: string }).blocked, /throwaway-only identity does not log in/);
});

test('UT-ACCEPT-34905 isProtectedGateway: demo / validation / local-up / malformed are protected, the in-network backend is not', () => {
  assert.equal(isProtectedGateway('http://backend:3000'), false);
  assert.equal(isProtectedGateway('http://127.0.0.1:31940'), false);
  for (const base of ['http://localhost:3000', 'http://127.0.0.1:3001', 'http://localhost', 'http://axiome-demo-backend:3000', 'https://app.axiomebio.com', 'not a url']) {
    assert.equal(isProtectedGateway(base), true, base);
  }
});

test('UT-ACCEPT-34906 while D15 is pending every act is blocked, even on the proven throwaway stack', () => {
  const d = decideFixtureGovernance({ ...proven, ruling: 'pending' }, ACT);
  assert.equal(d.allowed, false);
  assert.match((d as { blocked: string }).blocked, /^BLOCKED on D15 \(owner ruling pending\): the owner must publish a fixture rule/);
});

test('UT-ACCEPT-34907 kruskalH matches the textbook value with no ties (H = 7.2)', () => {
  assert.ok(Math.abs(kruskalH([[1, 2, 3], [4, 5, 6], [7, 8, 9]]) - 7.2) < 1e-12);
});

test('UT-ACCEPT-34908 kruskalH applies the tie correction (H = 3.3333…)', () => {
  assert.ok(Math.abs(kruskalH([[1, 1, 2], [2, 3, 3]]) - 10 / 3) < 1e-12);
});

test('UT-ACCEPT-34909 bothU returns U and its complement n1·n2 − U', () => {
  assert.deepEqual(bothU([1, 2], [3, 4]), [0, 4]);
});

test('UT-ACCEPT-34910 partialSpearman of a variable with itself is 1 whatever the covariate', () => {
  assert.ok(Math.abs(partialSpearman([1, 3, 2, 5, 4], [1, 3, 2, 5, 4], [2, 1, 4, 3, 5]) - 1) < 1e-12);
});

test('UT-ACCEPT-34911 rowsMentioningAll keeps only the rows naming every value', () => {
  const rows = [{ a: 'pop_0', b: 'clin_1', r: 0.2 }, { a: 'pop_0', b: 'clin_2', r: 0.3 }];
  assert.deepEqual(rowsMentioningAll(rows, ['pop_0', 'clin_2']), [rows[1]]);
});

test('UT-ACCEPT-34912 isInterpretationNode tells the sign-off node from the operation nodes', () => {
  assert.equal(isInterpretationNode('GR-1__interpretation'), true);
  assert.equal(isInterpretationNode('GR-1__n2'), false);
});

test('UT-ACCEPT-34913 verdictOf separates pass, fail, fixme and skip', () => {
  assert.equal(verdictOf({ status: 'expected', results: [{ status: 'passed' }] }), 'pass');
  assert.equal(verdictOf({ status: 'unexpected', results: [{ status: 'failed' }] }), 'fail');
  assert.equal(verdictOf({ status: 'skipped', annotations: [{ type: 'fixme' }], results: [{ status: 'skipped' }] }), 'fixme');
  assert.equal(verdictOf({ status: 'skipped', annotations: [{ type: 'skip' }], results: [] }), 'skip');
  assert.equal(verdictOf({ status: 'unexpected', results: [{ status: 'timedOut' }] }), 'fail');
});

const REPORT = {
  suites: [{
    file: 'AXI-2913/a.spec.ts',
    suites: [{
      specs: [
        { title: 'C01 — q', tests: [{ projectName: 'chromium', status: 'expected', annotations: [{ type: 'question-reading', description: 'recording_missing' }, { type: 'e2e-fixture', description: 'serve carriers' }], results: [{ status: 'passed' }] }] },
        { title: 'C02 — q', tests: [{ projectName: 'chromium', status: 'unexpected', annotations: [], results: [{ status: 'failed', error: { message: 'Error: boom\n  at x' } }] }] },
      ],
    }],
  }],
};

test('UT-ACCEPT-34914 flatten reads nested suites into one row per scenario with its first error', () => {
  const rows = flatten(REPORT);
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].verdict, rows[0].reading, rows[0].fixtureActs], ['pass', 'recording_missing', ['serve carriers']]);
  assert.equal(rows[1].error, 'Error: boom at x');
});

test('UT-ACCEPT-34915 renderReport writes the commits, the totals, every scenario and the e2e-fixture acts', () => {
  const md = renderReport(flatten(REPORT), ['axiome-back=abc123'], '2026-12-24T00:00:00Z');
  assert.match(md, /\| axiome-back \| `abc123` \|/);
  assert.match(md, /## Totals: 1 pass · 1 fail · 0 fixme · 0 skip \(2 scenarios\)/);
  assert.match(md, /\| a\.spec\.ts \| C02 — q \| fail \| Error: boom at x \|/);
  assert.match(md, /- a\.spec\.ts — C01 — q: serve carriers/);
});
