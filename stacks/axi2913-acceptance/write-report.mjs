#!/usr/bin/env node
// AXI-3194 (epic AXI-2913 — FR131, AC21; @SI-042). Turns the Playwright JSON results of one
// acceptance run into the committed report: every scenario with its result (pass, fail, fixme,
// skip), the commit of each service, the first error of each failure, the question-reading status
// of each guided scenario and every `e2e-fixture` governance act (D15). Pure Node, no deps.
//
//   node write-report.mjs --results <results.json> --out <dir> --sha name=<sha> [--sha ...]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export function parseArgs(argv) {
  const out = { shas: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const [key, value] = [argv[i], argv[i + 1]];
    if (key === '--results') out.results = value;
    else if (key === '--out') out.out = value;
    else if (key === '--sha') out.shas.push(value);
  }
  return out;
}

/** Flatten the reporter's nested suites into one row per (spec file, test, project). */
export function flatten(report) {
  const rows = [];
  const walk = (suite, file) => {
    const here = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) rows.push(rowOf(here, spec, t));
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites ?? []) walk(suite, suite.file);
  return rows;
}

/** One scenario's verdict: fixme and skip are told apart by the annotation that caused them. */
export function verdictOf(t) {
  const last = (t.results ?? []).at(-1);
  const kinds = (t.annotations ?? []).map((a) => a.type);
  if (t.status === 'skipped' || last?.status === 'skipped') return kinds.includes('fixme') ? 'fixme' : 'skip';
  if (last?.status === 'passed' && t.status === 'expected') return 'pass';
  return 'fail';
}

function firstError(t) {
  const err = (t.results ?? []).map((r) => r.error ?? r.errors?.[0]).find(Boolean);
  if (!err) return '';
  const text = String(err.message ?? err.value ?? '').replace(/\u001b\[[0-9;]*m/g, '');
  return text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).join(' ').slice(0, 400);
}

function rowOf(file, spec, t) {
  const notes = (type) => (t.annotations ?? []).filter((a) => a.type === type).map((a) => a.description ?? '');
  return {
    file,
    title: spec.title,
    project: t.projectName,
    verdict: verdictOf(t),
    error: firstError(t),
    reason: [...notes('fixme'), ...notes('skip')].join(' | '),
    reading: notes('question-reading').join(', '),
    fixtureActs: notes('e2e-fixture'),
  };
}

export function countsByFile(rows) {
  const out = new Map();
  for (const r of rows) {
    const c = out.get(r.file) ?? { pass: 0, fail: 0, fixme: 0, skip: 0 };
    c[r.verdict] += 1;
    out.set(r.file, c);
  }
  return out;
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderReport(rows, shas, generatedAt) {
  const total = { pass: 0, fail: 0, fixme: 0, skip: 0 };
  for (const r of rows) total[r.verdict] += 1;
  const lines = [
    '# AXI-2913 acceptance run (AXI-3194 — FR130, FR131, AC21)',
    '',
    `Generated ${generatedAt} from the Playwright JSON results of one run of \`stacks/axi2913-acceptance/run.sh\`.`,
    'Isolated throwaway stack (compose project `axi2913acc`), schema by migrations only, recorded LLM transport, no model key.',
    'A failing scenario is reported as failing: no retry (`--retries=0`), no known-failures ledger (NFR18).',
    '',
    '## Service commits',
    '',
    '| Service | Commit |',
    '|---|---|',
    ...shas.map((s) => { const [n, v] = s.split('='); return `| ${n} | \`${v}\` |`; }),
    '',
    `## Totals: ${total.pass} pass · ${total.fail} fail · ${total.fixme} fixme · ${total.skip} skip (${rows.length} scenarios)`,
    '',
    '| Spec | pass | fail | fixme | skip |',
    '|---|---|---|---|---|',
    ...[...countsByFile(rows)].map(([f, c]) => `| ${cell(f)} | ${c.pass} | ${c.fail} | ${c.fixme} | ${c.skip} |`),
    '',
    '## Every scenario',
    '',
    '| Spec | Scenario | Result | First error / BLOCKED reason | Question reading |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${cell(path.basename(r.file))} | ${cell(r.title)} | ${r.verdict} | ${cell(r.error || r.reason)} | ${cell(r.reading)} |`),
    '',
    '## Governance acts on fixtures (`e2e-fixture`; decision D15 — performed only once ruled yes, throwaway stack only)',
    '',
    ...fixtureActLines(rows),
    '',
  ];
  return lines.join('\n');
}

function fixtureActLines(rows) {
  const acts = rows.flatMap((r) => r.fixtureActs.map((a) => `- ${cell(path.basename(r.file))} — ${cell(r.title)}: ${cell(a)}`));
  return acts.length ? [...new Set(acts)] : ['- none'];
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = JSON.parse(readFileSync(args.results, 'utf8'));
  const rows = flatten(report).filter((r) => r.file.includes('AXI-2913') || r.project === 'setup');
  mkdirSync(args.out, { recursive: true });
  writeFileSync(path.join(args.out, 'README.md'), renderReport(rows, args.shas, new Date().toISOString()));
  writeFileSync(path.join(args.out, 'scenarios.json'), JSON.stringify(rows, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
