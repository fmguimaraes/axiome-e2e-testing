import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Question-coverage check (AXI-2945 — epic AXI-2913, FR119, T3, @SI-042).
 *
 * "A coverage check SHALL fail naming any question id in `questions.json`
 * without a scenario" (FR119) — distinct from `coverage-report.ts`'s AC-id
 * coverage, which this file does not replace. Here the unit is a QUESTION id
 * (`C01`..`R06`, from `Rule-Gaps/questions.json`), and a question's scenario
 * can be in one of three states: **real** (`test(...)`, ready to run),
 * **fixme** (`test.fixme(...)`, blocked on a named area), or **missing**
 * (no test at all — always a gap).
 *
 * Per the story brief this check REPORTS gaps; it never throws. The CLI
 * always exits 0 — a missing question is a loud, named line in the report,
 * not a crashed process. `tightens()` gives the current count so a baseline
 * test can assert today's known state and fail loudly the day it regresses.
 */

export type QuestionCoverageState = 'real' | 'fixme' | 'missing';

export interface QuestionCoverage {
  id: string;
  state: QuestionCoverageState;
  specs: string[];
}

export interface CoverageReport {
  total: number;
  real: QuestionCoverage[];
  fixme: QuestionCoverage[];
  missing: QuestionCoverage[];
}

// A question id is cited as `... — <ID> — ...` in the test title (the spec
// convention this story establishes — see AXI-2945's own spec files).
const QUESTION_TITLE = /—\s*([A-Z]\d{2})\s*—/;
const TEST_LINE = /^[ \t]*test(?:\.(fixme))?\(\s*(['"`])(.*?)\2/;

/** Parse one spec file's source into `{ id, isFixme }` rows — pure, no FS. */
export function specQuestionRows(source: string): Array<{ id: string; isFixme: boolean }> {
  const rows: Array<{ id: string; isFixme: boolean }> = [];
  for (const line of source.split('\n')) {
    const m = TEST_LINE.exec(line);
    if (!m) continue;
    const id = QUESTION_TITLE.exec(m[3])?.[1];
    if (id) rows.push({ id, isFixme: m[1] === 'fixme' });
  }
  return rows;
}

/** Build the per-question coverage report — pure function over parsed inputs. */
export function buildQuestionCoverage(
  questionIds: string[],
  specFiles: Array<{ file: string; source: string }>,
): CoverageReport {
  const byId = new Map<string, { specs: string[]; anyReal: boolean }>();
  for (const { file, source } of specFiles) {
    for (const { id, isFixme } of specQuestionRows(source)) {
      const entry = byId.get(id) ?? { specs: [], anyReal: false };
      entry.specs.push(path.basename(file));
      entry.anyReal = entry.anyReal || !isFixme;
      byId.set(id, entry);
    }
  }
  const rows: QuestionCoverage[] = questionIds.map((id) => {
    const entry = byId.get(id);
    if (!entry) return { id, state: 'missing', specs: [] };
    return { id, state: entry.anyReal ? 'real' : 'fixme', specs: entry.specs };
  });
  return {
    total: rows.length,
    real: rows.filter((r) => r.state === 'real'),
    fixme: rows.filter((r) => r.state === 'fixme'),
    missing: rows.filter((r) => r.state === 'missing'),
  };
}

// ---- CLI plumbing -------------------------------------------------------

function readSpecs(dir: string): Array<{ file: string; source: string }> {
  if (!existsSync(dir)) return [];
  const out: Array<{ file: string; source: string }> = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...readSpecs(full));
    else if (full.endsWith('.spec.ts')) out.push({ file: full, source: readFileSync(full, 'utf8') });
  }
  return out;
}

function readQuestionIds(docsDir: string): string[] {
  const file = path.join(docsDir, '05 - product/features/Rule-Gaps/questions.json');
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, 'utf8')) as Array<{ id: string }>;
  return data.map((q) => q.id);
}

function main(): void {
  const docs = process.env.E2E_DOCS_DIR || path.resolve(process.cwd(), '../axiome-docs');
  const report = buildQuestionCoverage(readQuestionIds(docs), readSpecs(path.resolve(process.cwd(), 'tests')));
  console.log(`Question coverage (FR119): ${report.total} questions`);
  console.log(`  real (non-fixme, ready to run): ${report.real.length} — ${report.real.map((r) => r.id).join(', ')}`);
  console.log(`  fixme (blocked, authored):      ${report.fixme.length} — ${report.fixme.map((r) => r.id).join(', ')}`);
  console.log(`  MISSING (no scenario at all):   ${report.missing.length}${report.missing.length ? ' — ' + report.missing.map((r) => r.id).join(', ') : ''}`);
  // FR119 says the check "fails naming" a missing question — the report line above
  // already names it; this story's standing rule is report-the-gap-don't-throw, so
  // the process itself always exits 0. A CI gate that wants a hard failure greps
  // the MISSING count in this output instead of relying on the exit code.
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith('question-coverage-report.ts')) main();
