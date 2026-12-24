import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * Agents coverage check (AXI-3105, AXI-3006 AC9 and its siblings).
 *
 * Keeps `tests/AGENTS-COVERAGE.md` honest, offline: every criterion a story of
 * the seven epics claims has one row, every row names a criterion that exists
 * and tests that exist, and a row without a test says why. It reads the epic
 * docs of axiome-docs and parses the specs; it runs no test, so it cannot say
 * whether an assertion proves its criterion.
 *
 *   npm run agents:coverage -- [axiome-docs path] [--strict] [--list]
 *
 * `--strict` also fails on a GAP. `--list` prints the criteria the docs claim.
 */

export const EPICS = ['AXI-3006', 'AXI-3007', 'AXI-3008', 'AXI-3009', 'AXI-3010', 'AXI-3011', 'AXI-3019'];

/** Covered by the two files the table links under "Kept elsewhere"; no row of theirs belongs here. */
const KEPT_ELSEWHERE = new Set([
  ...['3012', '3013', '3014', '3015', '3016', '3017', '3018'],
  ...['3224', '3225', '3226', '3227', '3228', '3229', '3264', '3265', '3266', '3267'],
].map((n) => `AXI-${n}`));

const TABLE = 'tests/AGENTS-COVERAGE.md';
const ID = /\b(?:AC|EC|FR|NFR)\d+\b/g;
const ID_RANGE = /\b(AC|EC|FR|NFR)(\d+)\s*[–-]\s*\1(\d+)\b/g;

// ---------------------------------------------------------------- criteria

/** Every requirement ID a text names, with `AC1–AC8` written out. */
export function idsIn(text: string): string[] {
  const ranges = [...text.matchAll(ID_RANGE)].flatMap(([, kind, from, to]) =>
    Array.from({ length: Math.max(0, Number(to) - Number(from) + 1) }, (_, i) => `${kind}${Number(from) + i}`));
  return [...new Set([...ranges, ...(text.match(ID) ?? [])])];
}

const cellsOf = (line: string): string[] =>
  line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));

/** The acceptance criteria of one story text: the bullets of the list, or the parts between `;`. */
export function acceptanceCriteria(story: string): string[] {
  const lines = story.split('\n');
  const start = lines.findIndex((line) => /^(?:#+ |- \*\*|\*\*)?Acceptance criteria/i.test(line));
  if (start < 0) return [];
  const inline = lines[start].replace(/^.*?Acceptance criteria:?(?:\*\*)?:?/i, '').trim();
  if (inline) return inline.split(';').map((part) => part.trim()).filter(Boolean);
  const criteria: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('- ')) criteria.push(line);
    else if (criteria.length && line.trim()) criteria[criteria.length - 1] += ` ${line.trim()}`;
    else if (criteria.length || line.trim()) break; // the list ends at its first empty line
  }
  return criteria;
}

/**
 * story key → the criteria it claims: the union of its row under "Child Stories",
 * its "Covered requirements" line, the traceability table and its acceptance
 * criteria. An acceptance criterion that names no ID is `S1`, `S2`… in order.
 */
export function claimedCriteria(epicDoc: string, storyDocs: Record<string, string> = {}): Map<string, Set<string>> {
  const claimed = new Map<string, Set<string>>();
  const lines = epicDoc.split('\n');

  let covered = -1;
  let jira = -1;
  for (const line of lines) {
    if (!line.trim().startsWith('|')) { covered = -1; continue; }
    const cells = cellsOf(line);
    if (cells.some((cell) => /^covered requirements$/i.test(cell))) {
      covered = cells.findIndex((cell) => /^covered requirements$/i.test(cell));
      jira = cells.findIndex((cell) => /^jira/i.test(cell));
      continue;
    }
    const key = covered >= 0 && /^AXI-\d+$/.exec(cells[jira] ?? '')?.[0];
    if (key && !KEPT_ELSEWHERE.has(key)) claimed.set(key, new Set(idsIn(cells[covered])));
  }

  const blocks = new Map(Object.entries(storyDocs));
  for (const block of epicDoc.split(/^(?=#{2,4} )/m)) {
    const key = /^#{2,4} [^\n]*?\b(AXI-\d+)\b/.exec(block)?.[1];
    if (key) blocks.set(key, block);
  }
  for (const [key, criteria] of claimed) {
    const block = blocks.get(key) ?? '';
    const line = /^- \*\*Covered requirements:\*\*(.*)$/im.exec(block)?.[1] ?? '';
    idsIn(line).forEach((id) => criteria.add(id));
    let unnamed = 0;
    for (const criterion of acceptanceCriteria(block)) {
      const ids = idsIn(criterion);
      if (ids.length) ids.forEach((id) => criteria.add(id));
      else criteria.add(`S${++unnamed}`);
    }
  }

  for (const line of lines) {
    const [id, stories] = line.trim().startsWith('|') ? cellsOf(line) : [];
    if (!/^(?:AC|EC|FR|NFR)\d+$/.test(id ?? '')) continue;
    for (const key of stories?.match(/AXI-\d+/g) ?? []) claimed.get(key)?.add(id);
  }
  return claimed;
}

// ------------------------------------------------------------- test titles

/** What a title is made of: text, or `null` where only a run knows the value. */
type Parts = Array<string | null>;

export interface SpecTitle {
  /** As a run prints it; `null` where the value is not in the file. */
  parts: Parts;
  /** As written between the quotes, `${…}` included. */
  source: string;
  /** Declared `test.skip` or `test.fixme`: never runs. */
  neverRuns: boolean;
}

const UNKNOWN = Symbol('unknown');
type Env = Map<string, unknown>;

/** The value of a constant expression, or UNKNOWN. Nothing is executed. */
function valueOf(node: ts.Expression, env: Env): unknown {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return valueOf(node.expression, env);
  if (ts.isIdentifier(node)) return env.has(node.text) ? env.get(node.text) : UNKNOWN;
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.some(ts.isSpreadElement) ? UNKNOWN : node.elements.map((element) => valueOf(element, env));
  }
  if (ts.isObjectLiteralExpression(node)) {
    const object: Record<string, unknown> = {};
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) return UNKNOWN;
      const name = property.name;
      if (!name || !(ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))) return UNKNOWN;
      object[name.text] = ts.isPropertyAssignment(property) ? valueOf(property.initializer, env)
        : ts.isShorthandPropertyAssignment(property) ? valueOf(property.name, env) : UNKNOWN;
    }
    return object;
  }
  if (ts.isTemplateExpression(node)) {
    const parts = partsOf(node, env);
    return parts.includes(null) ? UNKNOWN : parts.join('');
  }
  if (ts.isPropertyAccessExpression(node)) return propertyOf(valueOf(node.expression, env), node.name.text);
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) return callOf(node, node.expression, env);
  return UNKNOWN;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const propertyOf = (value: unknown, name: string): unknown =>
  isRecord(value) && Object.hasOwn(value, name) ? value[name] : UNKNOWN;

/** `Object.keys|values|entries(x)` and `list.join(text)`: the calls a title is built with. */
function callOf(call: ts.CallExpression, callee: ts.PropertyAccessExpression, env: Env): unknown {
  const argument = call.arguments[0] ? valueOf(call.arguments[0], env) : undefined;
  if (ts.isIdentifier(callee.expression) && callee.expression.text === 'Object' && isRecord(argument)) {
    if (callee.name.text === 'keys') return Object.keys(argument);
    if (callee.name.text === 'values') return Object.values(argument);
    if (callee.name.text === 'entries') return Object.entries(argument);
  }
  const list = valueOf(callee.expression, env);
  if (callee.name.text === 'join' && Array.isArray(list) && !list.includes(UNKNOWN) && argument !== UNKNOWN) {
    return list.join(argument === undefined ? ',' : String(argument));
  }
  return UNKNOWN;
}

function partsOf(node: ts.Expression, env: Env): Parts {
  if (!ts.isTemplateExpression(node)) {
    const value = valueOf(node, env);
    return [typeof value === 'string' || typeof value === 'number' ? String(value) : null];
  }
  return [node.head.text, ...node.templateSpans.flatMap((span) => [...partsOf(span.expression, env), span.literal.text])];
}

/** Bind a loop variable, `{ a, b: c }` and `[a, b]` included. */
function bind(name: ts.BindingName, value: unknown, env: Env): void {
  if (ts.isIdentifier(name)) { env.set(name.text, value); return; }
  name.elements.forEach((element, index) => {
    if (ts.isOmittedExpression(element)) return;
    const key = ts.isArrayBindingPattern(name) ? String(index)
      : element.propertyName && ts.isIdentifier(element.propertyName) ? element.propertyName.text
        : ts.isIdentifier(element.name) ? element.name.text : '';
    bind(element.name, propertyOf(value, key), env);
  });
}

/** The environments of one pass each; one pass with nothing known when the list is not in the file. */
function passes(list: ts.Expression, name: ts.BindingName, env: Env): Env[] {
  const values = valueOf(list, env);
  return (Array.isArray(values) ? values : [UNKNOWN]).map((value) => {
    const pass = new Map(env);
    bind(name, value, pass);
    return pass;
  });
}

/** `test('…', …)` and its `.only`, `.skip`, `.fixme`, `.fail` and `.slow` forms; not `test.skip(condition, reason)`. */
function declaredTest(call: ts.CallExpression): { title: ts.Expression; modifier?: string } | undefined {
  const { expression: callee, arguments: args } = call;
  const modifier = ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
  const root = ts.isPropertyAccessExpression(callee) ? callee.expression : callee;
  if (!ts.isIdentifier(root) || root.text !== 'test' || args.length < 2) return undefined;
  if (modifier && !['only', 'skip', 'fixme', 'fail'].includes(modifier)) return undefined;
  const body = args[args.length - 1];
  return ts.isArrowFunction(body) || ts.isFunctionExpression(body) ? { title: args[0], modifier } : undefined;
}

/** Every test title one spec declares, one per pass of the loops around it. */
export function specTitles(file: string, source: string): SpecTitle[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const titles: SpecTitle[] = [];

  const visitAll = (node: ts.Node, env: Env): void => ts.forEachChild(node, (child) => visit(child, env));
  const visit = (node: ts.Node, env: Env): void => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)
      && node.parent.flags & ts.NodeFlags.Const) env.set(node.name.text, valueOf(node.initializer, env));

    if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
      for (const pass of passes(node.expression, node.initializer.declarations[0].name, env)) visit(node.statement, pass);
      return;
    }
    if (ts.isCallExpression(node)) {
      const callback = node.arguments[0];
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'forEach'
        && callback && ts.isArrowFunction(callback) && callback.parameters[0]) {
        for (const pass of passes(node.expression.expression, callback.parameters[0].name, env)) visit(callback.body, pass);
        return;
      }
      const declared = declaredTest(node);
      if (declared) {
        titles.push({
          parts: partsOf(declared.title, env),
          source: declared.title.getText(tree).slice(1, -1),
          neverRuns: declared.modifier === 'skip' || declared.modifier === 'fixme',
        });
        return;
      }
    }
    // Function bodies see what is declared around them, and keep their own names to themselves.
    visitAll(node, ts.isFunctionLike(node) ? new Map(env) : env);
  };
  visit(tree, new Map());
  return titles;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Does a title written in the table name this test? A title that is all unknown names nothing. */
export function names(written: string, title: SpecTitle): boolean {
  if (written === title.source) return true;
  if (!title.parts.some((part) => part?.trim())) return false;
  return new RegExp(`^${title.parts.map((part) => (part === null ? '.+' : escaped(part))).join('')}$`).test(written);
}

// ------------------------------------------------------------------- table

export interface Row {
  line: number;
  epic: string;
  story: string;
  criterion: string;
  tests: Array<{ file: string; title: string }>;
  rollUp?: 'story' | 'epic';
  result: string;
}

export type State = 'tested' | 'GAP' | 'CANNOT';

/** `path` › `title`; a title that holds a backtick is written between double backticks. */
const TEST_REF = /`([^`]+\.spec\.ts)` › (?:``\s?(.+?)\s?``|`([^`]+)`)/g;
const RESULT = /^(?:(?:passed|failed) \d{4}-\d{2}-\d{2}|not run yet)(?: \(\d+(?:, \d+)*\))?$/;
const REASON = /(?:^|; )(GAP|CANNOT):\s*(.*)$/;
/** "Everything is validated": such a criterion rests on the other rows, and is what the worst of them is. */
const ROLL_UP = /^all rows of this (story|epic)$/;

export function parseTable(markdown: string): Row[] {
  return markdown.split('\n').flatMap((text, index) => {
    if (!/^\| *AXI-\d+ *\|/.test(text)) return [];
    const [epic, story = '', criterion = '', tests = '', result = ''] = cellsOf(text);
    return [{
      line: index + 1, epic, story, criterion, result,
      rollUp: ROLL_UP.exec(tests)?.[1] as Row['rollUp'],
      tests: [...tests.matchAll(TEST_REF)].map(([, file, ticked, plain]) => ({ file, title: ticked ?? plain })),
    }];
  });
}

/** A row that has a test and still lacks something counts as what it lacks. */
export const stateOf = (row: Row): State => (REASON.exec(row.result)?.[1] as State | undefined) ?? 'tested';

/** What the other rows of the story or epic come to; roll-ups do not count for each other. */
function worstBeside(row: Row, rows: Row[]): State {
  const states = rows.filter((other) => !other.rollUp && other.epic === row.epic && (row.rollUp === 'epic' || other.story === row.story)).map(stateOf);
  return states.includes('GAP') ? 'GAP' : states.includes('CANNOT') ? 'CANNOT' : 'tested';
}

// ------------------------------------------------------------------- check

export interface Inputs {
  table: string;
  /** epic key → story key → criteria */
  claimed: Map<string, Map<string, Set<string>>>;
  /** Source of a spec named in the table, or undefined when there is no such file. */
  readSpec: (file: string) => string | undefined;
}

export type Counts = Record<State, number> & { rows: number };
export interface Outcome { errors: string[]; gaps: Row[]; counts: Map<string, Counts> }

export function check({ table, claimed, readSpec }: Inputs): Outcome {
  const errors: string[] = [];
  const rows = parseTable(table);
  const counts = new Map<string, Counts>([...claimed.keys()].map((epic) => [epic, { rows: 0, tested: 0, GAP: 0, CANNOT: 0 }]));
  const seen = new Set<string>();
  const specs = new Map<string, SpecTitle[] | undefined>();
  const titlesOf = (file: string): SpecTitle[] | undefined => {
    if (!specs.has(file)) {
      const source = readSpec(file);
      specs.set(file, source === undefined ? undefined : specTitles(file, source));
    }
    return specs.get(file);
  };

  for (const row of rows) {
    const at = `line ${row.line}, ${row.epic} ${row.story} ${row.criterion}`;
    const fail = (message: string): void => { errors.push(`${at}: ${message}`); };
    const criteria = claimed.get(row.epic)?.get(row.story);
    if (KEPT_ELSEWHERE.has(row.epic) || KEPT_ELSEWHERE.has(row.story)) fail('is kept elsewhere, so it has no row here');
    else if (!claimed.has(row.epic)) fail('unknown epic');
    else if (!criteria) fail('unknown story: the epic doc does not list it');
    else if (!criteria.has(row.criterion)) fail('unknown criterion: the story does not claim it');

    const key = `${row.epic} ${row.story} ${row.criterion}`;
    if (seen.has(key)) fail('has two rows');
    seen.add(key);

    for (const { file, title } of row.tests) {
      const titles = titlesOf(file);
      const test = titles?.filter((candidate) => names(title, candidate));
      if (!titles) fail(`no such spec: ${file}`);
      else if (!test?.length) fail(`no such test in ${file}: "${title}"`);
      else if (test.every((candidate) => candidate.neverRuns)) fail(`the test never runs (skip or fixme) in ${file}: "${title}"`);
    }

    const worst = worstBeside(row, rows);
    if (row.rollUp && worst !== stateOf(row)) fail(`rests on all rows of this ${row.rollUp}, which are ${worst}, and says ${stateOf(row)}`);

    const reason = REASON.exec(row.result);
    if (reason && !reason[2].trim()) fail(`${reason[1]} without its reason`);
    const rests = row.tests.length > 0 || row.rollUp;
    if (!rests && !reason) fail('names neither a test nor a GAP or CANNOT reason');
    const result = row.result.replace(REASON, '');
    if (rests && !(result && result.split('; ').every((part) => RESULT.test(part)))) {
      fail(`the last result is "passed <date>", "failed <date>" or "not run yet", not "${result}"`);
    }

    const count = counts.get(row.epic);
    if (count) { count.rows += 1; count[stateOf(row)] += 1; }
  }

  for (const [epic, stories] of claimed) {
    if (!stories.size) errors.push(`${epic}: no story found in its doc`);
    for (const [story, criteria] of stories) {
      for (const criterion of criteria) {
        if (!seen.has(`${epic} ${story} ${criterion}`)) errors.push(`${epic} ${story} ${criterion}: no row`);
      }
    }
  }
  return { errors, gaps: rows.filter((row) => stateOf(row) === 'GAP'), counts };
}

// --------------------------------------------------------------------- CLI

const NOT_STARTED = /^\*\*Status: not started\b/m;

/** The claimed criteria of each epic, read from an axiome-docs checkout. */
export function readClaimed(docsRoot: string): Inputs['claimed'] {
  const epicsDir = path.join(docsRoot, '05 - product/epics');
  const storiesDir = path.join(docsRoot, '05 - product/stories');
  if (!existsSync(epicsDir)) throw new Error(`no epic docs in ${epicsDir}: give the axiome-docs path or set AXIOME_DOCS_ROOT`);
  const storyFiles = existsSync(storiesDir) ? readdirSync(storiesDir) : [];
  return new Map(EPICS.map((epic) => {
    const files = readdirSync(epicsDir).filter((file) => file.startsWith(`${epic}-`) && file.endsWith('.md'));
    if (files.length !== 1) throw new Error(`${epic}: expected one doc in ${epicsDir}, found ${files.length}`);
    const doc = readFileSync(path.join(epicsDir, files[0]), 'utf8');
    // Only the stories whose text the epic keeps in a file of its own.
    const linked = storyFiles.filter((file) => file.endsWith('.md') && doc.includes(`stories/${file}`));
    const stories = Object.fromEntries(linked.map((file) =>
      [/^AXI-\d+/.exec(file)?.[0] ?? file, readFileSync(path.join(storiesDir, file), 'utf8')]));
    const claimed = claimedCriteria(doc, stories);
    // A story nobody has begun claims nothing yet. It counts as soon as its status line changes.
    for (const [key, text] of Object.entries(stories)) {
      if (NOT_STARTED.test(text) && claimed.delete(key)) console.log(`${epic} ${key}: not started, left out`);
    }
    return [epic, claimed];
  }));
}

function main(): void {
  const args = process.argv.slice(2);
  const docsRoot = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? process.env.AXIOME_DOCS_ROOT ?? '../axiome-docs');
  const claimed = readClaimed(docsRoot);
  if (args.includes('--list')) {
    for (const [epic, stories] of claimed) {
      for (const [story, criteria] of stories) console.log(`${epic} ${story}: ${[...criteria].join(' ')}`);
    }
    return;
  }

  const { errors, gaps, counts } = check({
    claimed,
    table: readFileSync(TABLE, 'utf8'),
    readSpec: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined),
  });
  const strict = args.includes('--strict');
  for (const error of errors) console.log(`✗ ${error}`);
  if (strict) for (const gap of gaps) console.log(`✗ ${gap.epic} ${gap.story} ${gap.criterion}: ${gap.result}`);

  const total: Counts = { rows: 0, tested: 0, GAP: 0, CANNOT: 0 };
  for (const [epic, count] of counts) {
    console.log(`${epic}: ${count.rows} rows, ${count.tested} tested, ${count.GAP} GAP, ${count.CANNOT} CANNOT`);
    for (const key of ['rows', 'tested', 'GAP', 'CANNOT'] as const) total[key] += count[key];
  }
  console.log(`Total: ${total.rows} rows, ${total.tested} tested, ${total.GAP} GAP, ${total.CANNOT} CANNOT`);
  console.log(`${errors.length} error(s)`);
  process.exit(errors.length || (strict && gaps.length) ? 1 : 0);
}

if (process.argv[1]?.endsWith('agents-coverage-check.ts')) main();
