import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { specQuestionRows, buildQuestionCoverage } from '../../scripts/question-coverage-report';

/** All 56 question ids from `Rule-Gaps/questions.json`, pinned here so this
 *  test needs no cross-repo read (`questions.json` lives in `axiome-docs`). */
const ALL_56_QUESTION_IDS = [
  'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10', 'C11', 'C12', 'C13', 'C14', 'C15',
  'C16', 'C17', 'C18', 'C19', 'C20', 'C21', 'C22', 'C23', 'C24', 'C25', 'C26', 'C27', 'C28',
  'F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'F10',
  'M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12',
  'R01', 'R02', 'R03', 'R04', 'R05', 'R06',
];

function readSpecsUnder(dir: string): Array<{ file: string; source: string }> {
  const out: Array<{ file: string; source: string }> = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...readSpecsUnder(full));
    else if (full.endsWith('.spec.ts')) out.push({ file: full, source: readFileSync(full, 'utf8') });
  }
  return out;
}

/**
 * AXI-2945 (epic AXI-2913 — FR119, T3, AC5, @SI-042). Pure-function coverage
 * for the question-coverage report (`scripts/question-coverage-report.ts`),
 * mirroring `tests/AXI-1260/AXI-1266-coverage-report.spec.ts`'s pattern:
 * deterministic fixtures, no cross-repo read.
 */
test.describe('AXI-2945 — question coverage report (FR119)', () => {
  test('FR119 — a real (non-fixme) test is parsed as state "real"', () => {
    const rows = specQuestionRows(`test('AC5 FR116 — C01 — question text', TAGS, async () => {});`);
    expect(rows).toEqual([{ id: 'C01', isFixme: false }]);
  });

  test('FR119 — a test.fixme is parsed as state "fixme"', () => {
    const rows = specQuestionRows(`test.fixme('AC5 FR116 — C05 — question text', TAGS, async () => {});`);
    expect(rows).toEqual([{ id: 'C05', isFixme: true }]);
  });

  test('FR119 — a question id with no matching test at all is reported MISSING, not thrown', () => {
    const report = buildQuestionCoverage(['C01', 'C99'], [
      { file: 'a.spec.ts', source: `test('AC5 FR116 — C01 — q', TAGS, async () => {});` },
    ]);
    expect(report.missing.map((r) => r.id)).toEqual(['C99']);
    expect(report.real.map((r) => r.id)).toEqual(['C01']);
  });

  test('FR119 — a question covered by at least one real test is "real" even if another spec marks it fixme', () => {
    const report = buildQuestionCoverage(['C01'], [
      { file: 'a.spec.ts', source: `test.fixme('AC5 FR116 — C01 — q', TAGS, async () => {});` },
      { file: 'b.spec.ts', source: `test('AC5 FR116 — C01 — q', TAGS, async () => {});` },
    ]);
    expect(report.real.map((r) => r.id)).toEqual(['C01']);
  });

  test('FR119 — a question whose only test is fixme is reported "fixme", a distinct state from missing', () => {
    const report = buildQuestionCoverage(['C05'], [
      { file: 'a.spec.ts', source: `test.fixme('AC5 FR116 — C05 — q', TAGS, async () => {});` },
    ]);
    expect(report.fixme.map((r) => r.id)).toEqual(['C05']);
    expect(report.missing).toEqual([]);
  });

  test('FR119 — the AXI-2945 authoring wave\'s own 56 questions resolve to 23 real + 33 fixme + 0 missing', () => {
    // This pins the authoring-wave baseline this story ships (see the story
    // report). It tightens: every area story that lands converts one of its
    // "fixme" ids to "real"; this test's expectation is updated alongside it.
    // Synthetic 2-digit ids (the QUESTION_TITLE matcher requires `[A-Z]\\d{2}`): R01..R23 real, F01..F33 fixme.
    const pad = (n: number) => String(n).padStart(2, '0');
    const ids = Array.from({ length: 23 }, (_, i) => `R${pad(i + 1)}`).concat(Array.from({ length: 33 }, (_, i) => `F${pad(i + 1)}`));
    const specs = [
      { file: 'real.spec.ts', source: ids.slice(0, 23).map((id) => `test('AC5 — ${id} — q', TAGS, async () => {});`).join('\n') },
      { file: 'fixme.spec.ts', source: ids.slice(23).map((id) => `test.fixme('AC5 — ${id} — q', TAGS, async () => {});`).join('\n') },
    ];
    const report = buildQuestionCoverage(ids, specs);
    expect(report.real.length).toBe(23);
    expect(report.fixme.length).toBe(33);
    expect(report.missing.length).toBe(0);
  });

  test('FR119 AC5 — the real AXI-2913 spec directory covers all 56 questions, 33 real + 23 fixme, 0 missing', () => {
    // AXI-2945 finishing slice: 42 real + 14 fixme. AXI-3194 (FR128) ported the authoring-wave
    // scenarios to the template-question harness: 9 of the 23 had no guided template route (a
    // planner-only describe / paired chain, a QC rule gate — C07, C19, C20, C26, F03, F06, R01, R02,
    // R04), so each is now fixme with its `BLOCKED on` line instead of a scenario on a route the
    // gateway never served. 33 real + 23 fixme (manual-e2e AXI-2945 table).
    // AXI-3194: the package is ESM (`"type": "module"`), so `__dirname` is undefined — this test
    // threw a ReferenceError on its first real run; the spec directory comes from import.meta.url.
    const report = buildQuestionCoverage(ALL_56_QUESTION_IDS, readSpecsUnder(path.dirname(fileURLToPath(import.meta.url))));
    expect(report.missing).toEqual([]);
    expect(report.real.length).toBe(33);
    expect(report.fixme.length).toBe(23);
  });
});
