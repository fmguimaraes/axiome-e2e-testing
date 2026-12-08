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
 * The pure function (`buildQuestionCoverage`) never throws — it always
 * returns a full report, real/fixme/missing counted separately, so a caller
 * can inspect the breakdown without the process exiting underneath it. The
 * CLI (`main`, below) is where FR119's own "SHALL fail" is honoured: real
 * and fixme are both acknowledged, in-progress states (never failing exit),
 * and `missing` is the one state FR119 requires to fail the process —
 * `process.exit(1)` naming every missing id, never a thrown exception.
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
  // FR119: "A coverage check SHALL fail naming any question id ... without a
  // scenario." The report above always names every question in every state —
  // real and fixme are both ACKNOWLEDGED gaps-in-progress and never fail the
  // process (the story brief's report-don't-throw rule). A genuinely MISSING
  // question (no scenario at all, not even `test.fixme`) is the one state
  // FR119 requires to fail: exit 1, naming each missing id (bounce round 1).
  process.exit(report.missing.length > 0 ? 1 : 0);
}

if (process.argv[1] && process.argv[1].endsWith('question-coverage-report.ts')) main();
