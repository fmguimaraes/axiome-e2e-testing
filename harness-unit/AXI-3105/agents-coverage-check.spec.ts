import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { check, claimedCriteria, EPICS, names, specTitles } from '../../scripts/agents-coverage-check';

/**
 * UT-AGCOV-3105-001 .. UT-AGCOV-3105-018 (epic AXI-3006, AXI-3105). The agents coverage check
 * detects each way `tests/AGENTS-COVERAGE.md` can stop being true. No network.
 * Run via `npm run harness:unit`. See `UT.md`.
 */

const ROOT = path.resolve(import.meta.dirname, '../..');

const EPIC_DOC = `# AXI-3006 — An epic

## Child Stories

| # | Jira | Story | Covered Requirements |
|---|---|---|---|
| A | AXI-1 | First | FR1, AC1 |
| B | AXI-2 | Second | FR2 |
| C | AXI-3224 | Kept elsewhere | FR9 |

#### A · AXI-1 — First
- **Covered requirements:** FR1, AC1, NFR1
- **Acceptance criteria:** Given a run, Then it stops (AC1); Given a file, Then it is refused; Given a name, Then it is kept.

#### B · AXI-2 — Second

Acceptance criteria:
- **Given** a skill, **When** saved, **Then** it is listed (FR2).
- **Given** a pack,
  **Then** it is offered.

- **State.** A remark after the list, not a criterion.

## Requirement Traceability

| Requirement | Story key(s) |
|---|---|
| EC1 | AXI-1, AXI-2 |
| EC2 | no story yet |
`;

const SPEC = `
import { test } from '@playwright/test';
const MODES = ['ask', 'show_me'] as const;
const PAGES = [{ page: 'study', reads: { rows: 1, columns: 2 } }];
test.describe('group', () => {
  test('a plain title', async () => {});
  for (const mode of MODES) test(\`in \${mode} nothing changes\`, async () => {});
  for (const { page: name, reads } of PAGES) test(\`the \${name} page reads \${Object.keys(reads).join(', ')}\`, async () => {});
  for (const [name, role] of Object.entries({ Viewer: 1, Reviewer: 2 })) test(\`a \${name} reads\`, async () => { use(role); });
  test(\`fast in \${RUNS} runs\`, async () => {});
  test.skip('switched off', async () => {});
  test('skips itself', async () => { test.skip(!READY, 'a reason, not a title'); });
});
`;

const CLAIMED = new Map([['AXI-3006', claimedCriteria(EPIC_DOC)]]);
const REF = '`tests/a.spec.ts` › `a plain title`';
const row = (story: string, criterion: string, tests = REF, result = 'not run yet', epic = 'AXI-3006') =>
  `| ${epic} | ${story} | ${criterion} | ${tests} | ${result} |`;

const WHOLE = [
  ...['FR1', 'AC1', 'NFR1', 'S1', 'S2', 'EC1'].map((criterion) => row('AXI-1', criterion)),
  ...['FR2', 'S1', 'EC1'].map((criterion) => row('AXI-2', criterion)),
];

const outcome = (rows: string[]) =>
  check({ claimed: CLAIMED, table: rows.join('\n'), readSpec: (file) => (file === 'tests/a.spec.ts' ? SPEC : undefined) });

/** The errors of the whole table with its first row (AXI-1 FR1) replaced. */
const withFirst = (first: string) => outcome([first, ...WHOLE.slice(1)]).errors;

const only = (errors: string[], message: RegExp) => {
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], message);
};

test('UT-AGCOV-3105-001 the criteria of a story are the union of its row, its text and the traceability table', () => {
  const claimed = claimedCriteria(EPIC_DOC);
  assert.deepEqual([...claimed.keys()], ['AXI-1', 'AXI-2'], 'a story kept elsewhere is left out');
  assert.deepEqual([...claimed.get('AXI-1')!].sort(), ['AC1', 'EC1', 'FR1', 'NFR1', 'S1', 'S2']);
  assert.deepEqual([...claimed.get('AXI-2')!].sort(), ['EC1', 'FR2', 'S1'], 'a remark after the list is no criterion');
});

test('UT-AGCOV-3105-002 a range of IDs is written out, and a story text in a file of its own is read', () => {
  const doc = '| Jira | Covered Requirements |\n|---|---|\n| AXI-1 | FR1 |\n';
  const story = '## Acceptance Criteria\n- **Given** the stack\n  **Then** AC1–AC3 pass\n';
  assert.deepEqual([...claimedCriteria(doc, { 'AXI-1': story }).get('AXI-1')!], ['FR1', 'AC1', 'AC2', 'AC3']);
});

test('UT-AGCOV-3105-003 a whole and true table passes, with its counts', () => {
  const { errors, gaps, counts } = outcome(WHOLE);
  assert.deepEqual(errors, []);
  assert.deepEqual(gaps, []);
  assert.deepEqual(counts.get('AXI-3006'), { rows: 9, tested: 9, GAP: 0, CANNOT: 0 });
});

test('UT-AGCOV-3105-004 a criterion without a row fails', () => {
  only(outcome(WHOLE.slice(1)).errors, /AXI-3006 AXI-1 FR1: no row/);
});

test('UT-AGCOV-3105-005 a row that names an unknown epic, story or criterion fails', () => {
  only(outcome([...WHOLE, row('AXI-1', 'FR1', REF, 'not run yet', 'AXI-9')]).errors, /unknown epic/);
  only(outcome([...WHOLE, row('AXI-9', 'FR1')]).errors, /unknown story/);
  only(outcome([...WHOLE, row('AXI-1', 'FR7')]).errors, /unknown criterion/);
});

test('UT-AGCOV-3105-006 a row of an epic or story kept elsewhere fails', () => {
  only(outcome([...WHOLE, row('AXI-3224', 'FR9')]).errors, /kept elsewhere/);
  only(outcome([...WHOLE, row('AXI-1', 'FR1', REF, 'not run yet', 'AXI-3012')]).errors, /kept elsewhere/);
});

test('UT-AGCOV-3105-007 a criterion with two rows fails', () => {
  only(outcome([...WHOLE, WHOLE[0]]).errors, /has two rows/);
});

test('UT-AGCOV-3105-008 a spec that does not exist fails', () => {
  only(withFirst(row('AXI-1', 'FR1', '`tests/gone.spec.ts` › `a plain title`')), /no such spec: tests\/gone\.spec\.ts/);
});

test('UT-AGCOV-3105-009 a title that does not exist fails, also beside one that does', () => {
  only(withFirst(row('AXI-1', 'FR1', `1. ${REF}<br>2. \`tests/a.spec.ts\` › \`a plain title, renamed\``)), /no such test .*"a plain title, renamed"/);
  only(withFirst(row('AXI-1', 'FR1', '`tests/a.spec.ts` › `a reason, not a title`')), /no such test/);
});

test('UT-AGCOV-3105-010 a test that is switched off proves nothing', () => {
  only(withFirst(row('AXI-1', 'FR1', '`tests/a.spec.ts` › `switched off`')), /never runs/);
  assert.deepEqual(withFirst(row('AXI-1', 'FR1', '`tests/a.spec.ts` › `skips itself`')), []);
});

test('UT-AGCOV-3105-011 a row with neither a test nor a reason fails, and so does a reason left empty', () => {
  only(withFirst(row('AXI-1', 'FR1', '—', 'not run yet')), /neither a test nor a GAP or CANNOT reason/);
  only(withFirst(row('AXI-1', 'FR1', '—', 'GAP:')), /GAP without its reason/);
});

test('UT-AGCOV-3105-012 a last result that is no result fails', () => {
  only(withFirst(row('AXI-1', 'FR1', REF, 'passed')), /the last result is/);
  assert.deepEqual(withFirst(row('AXI-1', 'FR1', REF, 'passed 2026-12-24 (1); not run yet (2, 3)')), []);
});

test('UT-AGCOV-3105-013 a row with tests and a missing part counts as what is missing', () => {
  const { errors, gaps, counts } = outcome([
    row('AXI-1', 'FR1', REF, 'passed 2026-12-24; GAP: the other half'),
    row('AXI-1', 'AC1', '—', 'CANNOT: only a real model shows it'),
    ...WHOLE.slice(2),
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(gaps.map(({ criterion }) => criterion), ['FR1']);
  assert.deepEqual(counts.get('AXI-3006'), { rows: 9, tested: 7, GAP: 1, CANNOT: 1 });
});

test('UT-AGCOV-3105-014 a row that rests on the others is what the worst of them is', () => {
  const rollUp = row('AXI-1', 'AC1', 'all rows of this story');
  const [first, , ...rest] = WHOLE;
  assert.deepEqual(outcome([first, rollUp, ...rest]).errors, []);
  only(outcome([row('AXI-1', 'FR1', '—', 'GAP: not shown'), rollUp, ...rest]).errors, /which are GAP, and says tested/);
});

test('UT-AGCOV-3105-015 the titles of a loop are those of each pass', () => {
  const known = specTitles('a.spec.ts', SPEC).filter(({ parts }) => !parts.includes(null)).map(({ parts }) => parts.join(''));
  assert.deepEqual(known, [
    'a plain title', 'in ask nothing changes', 'in show_me nothing changes', 'the study page reads rows, columns',
    'a Viewer reads', 'a Reviewer reads', 'switched off', 'skips itself',
  ]);
});

test('UT-AGCOV-3105-016 a row may name one pass or the title as it is written, and not a pass there is not', () => {
  const titles = specTitles('a.spec.ts', SPEC);
  const known = (written: string) => titles.some((title) => names(written, title));
  assert.ok(known('in ask nothing changes'));
  assert.ok(known('in ${mode} nothing changes'));
  assert.ok(!known('in do_it nothing changes'));
});

test('UT-AGCOV-3105-017 a value the file does not hold matches any text, a title of nothing else matches none', () => {
  const [title] = specTitles('a.spec.ts', 'test(`fast in ${RUNS} runs`, async () => {});');
  assert.ok(names('fast in 100 runs', title));
  assert.ok(!names('slow in 100 runs', title));
  const [bare] = specTitles('a.spec.ts', 'for (const { title } of CASES) test(title, async () => {});');
  assert.ok(!names('anything at all', bare));
});

test('UT-AGCOV-3105-018 the command fails on an error, and on a GAP only when strict', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agents-coverage-'));
  try {
    const docs = path.join(dir, 'docs');
    mkdirSync(path.join(docs, '05 - product/epics'), { recursive: true });
    mkdirSync(path.join(dir, 'tests'));
    writeFileSync(path.join(dir, 'tests/a.spec.ts'), SPEC);
    for (const epic of EPICS) writeFileSync(path.join(docs, `05 - product/epics/${epic}-Fixture.md`), '| Jira | Covered Requirements |\n|---|---|\n| AXI-1 | FR1 |\n');
    const run = (rows: string[], ...args: string[]) => {
      writeFileSync(path.join(dir, 'tests/AGENTS-COVERAGE.md'), rows.join('\n'));
      const { status, stdout } = spawnSync(path.join(ROOT, 'node_modules/.bin/tsx'), [path.join(ROOT, 'scripts/agents-coverage-check.ts'), docs, ...args], { cwd: dir, encoding: 'utf8' });
      return { status, stdout };
    };
    const rows = EPICS.map((epic) => row('AXI-1', 'FR1', REF, 'not run yet; GAP: the other half', epic));
    const lenient = run(rows);
    assert.equal(lenient.status, 0, lenient.stdout);
    assert.match(lenient.stdout, /AXI-3019: 1 rows, 0 tested, 1 GAP, 0 CANNOT/);
    assert.equal(run(rows, '--strict').status, 1);
    const missing = run(rows.slice(1));
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /AXI-3006 AXI-1 FR1: no row/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
