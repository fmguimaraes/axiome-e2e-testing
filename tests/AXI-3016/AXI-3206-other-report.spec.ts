import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  approveDecision,
  compareGroups,
  draftDecision,
  publishAnalysis,
  type CitedDecision,
  type ComparisonRun,
} from './harness/publishedDecision';
import { DATABASE_SKIP_REASON, HAS_DATABASE, quotedRecords } from './harness/quotedRecords';
import { ApiCaller, createReport, createSecondProject, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3206 (epic AXI-3016) — FR16 for searching and quoting: a document tied to report A gets
 * nothing of report B, for a writer who may open both. `AXI-3206-document-link.spec.ts` covers the
 * documents a report receives.
 *
 * Asked at the API, because the pane always asks for the report of the document's own link. The two
 * kinds of route differ. A search names the link only, never a report: there is no request "search
 * report B for this document" to refuse, so the tests show that the answer comes from the linked
 * report alone and that naming another one is refused. Quoting, updating, confirming and the check
 * of quoted values name a report in the route: there the server refuses.
 *
 * Decisions belong to a project, not to a report, so two reports of one project find the same ones
 * (FR18). Report B is therefore in the same project for tables, and report C in another one for
 * decisions.
 *
 * Set-up: as `AXI-3208-published-decisions.spec.ts`, plus ORGANIZATION_DATABASE_URL to see that
 * nothing was recorded. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const UNKNOWN_ID = '0b7e0000-0000-4000-8000-000000000001';
const OURS = { label: 'CRP is lower with axiomab', description: 'Median CRP was lower with axiomab than with placebo.' };
const THEIRS = { label: 'CRP of the other project', description: 'Median CRP in the other project.' };
const NO_LINK = [404, 'WORD_LINK_NOT_FOUND'];

interface Refusal {
  errorCode: string;
  message: string;
}
interface TableValues {
  delivery: { version: number };
  values: { tableId: string; cellId: string; text: string }[];
}
interface Decisions {
  decisions: { id: string; label: string }[];
}
interface Quoted {
  id: string;
  version: number;
  text: string;
}
interface TiedReport {
  root: string;
  linkId: string;
}

test.describe('AXI-3206 — a document gets nothing of another report', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'default' });
  let study: Study;
  let run: ComparisonRun;
  /** The stored result table of our decision, as the server names it to the pane. */
  let resultTable: string;
  let theirTable: string;
  let ours: CitedDecision;
  let theirs: CitedDecision;
  let a: TiedReport;
  let b: TiedReport;
  let c: TiedReport;

  const tied = async (project: Study, name: string, tables: string): Promise<TiedReport> => {
    const root = await createReport(project, name);
    await deliverTables(project, root, join(FIXTURES, tables));
    return { root, linkId: (await project.api.expectOk<{ id: string }>('POST', `${root}/word-link`)).id };
  };
  const publishedIn = async (project: Study, text: typeof OURS): Promise<[ComparisonRun, CitedDecision]> => {
    // One more patient for each project: Axiome refuses the same file twice in one workspace.
    const isOurs = project === study;
    const compared = await compareGroups(project, join(FIXTURES, 'crp.csv'), `Analysis of ${text.label}`, (csv) =>
      isOurs ? csv : `${csv.trimEnd()}\nS900,axiomab,4.1\n`,
    );
    const decision = await draftDecision(project, compared, text);
    await approveDecision(project, decision);
    await publishAnalysis(project, compared, [decision]);
    return [compared, decision];
  };

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    study = await createStudy();
    const other = await createSecondProject(study);
    a = await tied(study, 'CSR A', 'tables-delivery-1.zip');
    b = await tied(study, 'CSR B', 'tables-delivery-2.zip');
    c = await tied(other, 'CSR C', 'tables-delivery-2.zip');
    [run, ours] = await publishedIn(study, OURS);
    [, theirs] = await publishedIn(other, THEIRS);
    const { results } = await study.api.expectOk<{ results: { datasetId: string }[] }>(
      'GET',
      `/word-documents/${a.linkId}/decisions/${ours.decisionId}/results`,
    );
    resultTable = results[0]!.datasetId;
    const others = await study.api.expectOk<{ results: { datasetId: string }[] }>(
      'GET',
      `/word-documents/${c.linkId}/decisions/${theirs.decisionId}/results`,
    );
    theirTable = others.results[0]!.datasetId;
  });

  const cellsOf = ({ linkId }: TiedReport, words = 'acr50 axiomab') =>
    study.api.expectOk<TableValues>('POST', `/word-documents/${linkId}/table-values`, { words });
  const cellChoice = async (report: TiedReport) => {
    const [{ tableId, cellId, text } = { tableId: '', cellId: '', text: '' }] = (await cellsOf(report)).values;
    return { kind: 'table_value', tableId, cellId, part: null, shown: text };
  };
  const decisionChoice = ({ decisionId }: CitedDecision, { description }: typeof OURS) => ({
    kind: 'decision_text',
    decisionId,
    field: 'description',
    shown: description,
  });
  const storedChoice = () => ({
    kind: 'decision_value',
    decisionId: ours.decisionId,
    datasetId: resultTable,
    row: 0,
    column: 'pValue',
    decimals: null,
    shown: String(run.storedRows[0]!.pValue),
  });
  /** A request of the document with this link, sent to the routes of this report. */
  const quoteThrough = ({ root }: Pick<TiedReport, 'root'>, linkId: string, body: object, caller = study.api) =>
    caller.send<Refusal & Quoted>('POST', `${root}/word-link/${linkId}/quoted-items`, body);
  const recorded = () => quotedRecords([a.linkId, b.linkId, c.linkId]);

  test('AC8 FR16 FR17 — a table search gives the values of the linked report only, and cannot be pointed at another one', async () => {
    const [fromA, fromB] = [await cellsOf(a), await cellsOf(b)];
    expect(fromA.values.map(({ text }) => text)).toEqual(['45 (36.3)']);
    expect(fromB.values.map(({ text }) => text)).toEqual(['46 (37.1)']);

    const spaceOfB = b.root.split('/').at(-1);
    for (const extra of [{ spaceId: spaceOfB }, { reportId: spaceOfB }, { linkId: b.linkId }]) {
      const { status } = await study.api.send('POST', `/word-documents/${a.linkId}/table-values`, { words: 'acr50', ...extra });
      expect(status, JSON.stringify(Object.keys(extra))).toBe(400);
    }
    // In the address a report is not read at all: the answer stays the one of the linked report.
    const pointed = await study.api.expectOk<TableValues>(
      'POST',
      `/word-documents/${a.linkId}/table-values?spaceId=${spaceOfB}`,
      { words: 'acr50 axiomab' },
    );
    expect(pointed).toEqual(fromA);
  });

  test('AC8 FR16 FR18 — a decision search gives the decisions of the linked project only, and the results of no other', async () => {
    const found = async ({ linkId }: TiedReport) =>
      (await study.api.expectOk<Decisions>('POST', `/word-documents/${linkId}/decisions`, { words: 'crp' })).decisions;
    expect((await found(a)).map(({ label }) => label)).toEqual([OURS.label]);
    expect((await found(c)).map(({ label }) => label)).toEqual([THEIRS.label]);

    const results = (link: TiedReport, { decisionId }: CitedDecision) =>
      study.api.send<Refusal>('GET', `/word-documents/${link.linkId}/decisions/${decisionId}/results`);
    expect((await results(a, ours)).status).toBe(200);
    expect((await results(c, theirs)).status).toBe(200);
    for (const [link, decision] of [[a, theirs], [c, ours]] as const) {
      const { status, body } = await results(link, decision);
      expect([status, body.errorCode]).toEqual([404, 'WORD_DECISION_NOT_FOUND']);
    }
  });

  test('AC8 FR16 FR19 — nothing is quoted for a document through another report, nor from it, and nothing is recorded', async () => {
    test.skip(!HAS_DATABASE, DATABASE_SKIP_REASON);
    const [cellOfA, cellOfB] = [await cellChoice(a), await cellChoice(b)];
    const ourText = decisionChoice(ours, OURS);
    const before = await recorded();

    for (const other of [b, c])
      for (const body of [cellOfA, cellOfB, ourText, storedChoice(), decisionChoice(theirs, THEIRS)]) {
        const refused = await quoteThrough(other, a.linkId, body);
        expect([refused.status, refused.body.errorCode], `${body.kind}: ${body.shown}`).toEqual(NO_LINK);
      }
    // The document's own report, but a value of another one.
    const foreignCell = await quoteThrough(a, a.linkId, cellOfB);
    expect([foreignCell.status, foreignCell.body.errorCode]).toEqual([409, 'WORD_SOURCE_CHANGED']);
    const foreignDecision = await quoteThrough(a, a.linkId, decisionChoice(theirs, THEIRS));
    expect([foreignDecision.status, foreignDecision.body.errorCode]).toEqual([404, 'WORD_DECISION_NOT_FOUND']);
    // A stored value of the other project: of its own decision, and as if our decision cited it.
    const theirValue = await quoteThrough(a, a.linkId, { ...storedChoice(), decisionId: theirs.decisionId, datasetId: theirTable });
    expect([theirValue.status, theirValue.body.errorCode]).toEqual([404, 'WORD_DECISION_NOT_FOUND']);
    const mixedValue = await quoteThrough(a, a.linkId, { ...storedChoice(), datasetId: theirTable });
    expect([mixedValue.status, mixedValue.body.errorCode]).toEqual([409, 'WORD_SOURCE_CHANGED']);
    expect(await recorded()).toEqual(before);

    const given: string[] = [];
    for (const body of [cellOfA, ourText, storedChoice()]) {
      const quoted = await quoteThrough(a, a.linkId, body);
      expect([quoted.status, quoted.body.text], body.kind).toEqual([201, body.shown]);
      given.push(quoted.body.id);
    }
    const added = (await quotedRecords([a.linkId])).filter(({ id }) => given.includes(id));
    expect(added.map(({ text, isInserted }) => [text, isInserted])).toEqual(
      [cellOfA, ourText, storedChoice()].map(({ shown }) => [shown, false]),
    );
    expect(await recorded()).toHaveLength(before.length + 3);
  });

  test('AC8 FR16 FR21 — a value of a document is neither confirmed, updated nor traced through another report', async () => {
    test.skip(!HAS_DATABASE, DATABASE_SKIP_REASON);
    const { body: item } = await quoteThrough(a, a.linkId, await cellChoice(a));
    const before = await recorded();
    const confirm = ({ root }: TiedReport, linkId: string) =>
      study.api.send<Refusal>('PUT', `${root}/word-link/${linkId}/quoted-items/${item.id}/versions/${item.version}/inserted`);
    const update = ({ root }: TiedReport, linkId: string) =>
      study.api.send<Refusal>('POST', `${root}/word-link/${linkId}/quoted-items/${item.id}/versions`, { shown: item.text });
    const trace = ({ linkId }: TiedReport) => study.api.send<Refusal & Quoted>('GET', `/word-documents/${linkId}/quoted-items/${item.id}`);

    for (const other of [b, c]) {
      for (const ask of [confirm, update]) {
        const throughTheirReport = await ask(other, a.linkId);
        expect([throughTheirReport.status, throughTheirReport.body.errorCode]).toEqual(NO_LINK);
        const throughTheirLink = await ask(other, other.linkId);
        expect([throughTheirLink.status, throughTheirLink.body.errorCode]).toEqual([404, 'WORD_QUOTE_NOT_FOUND']);
      }
      const traced = await trace(other);
      expect([traced.status, traced.body.errorCode]).toEqual([404, 'WORD_QUOTE_NOT_FOUND']);
    }
    expect(await recorded()).toEqual(before);

    expect((await trace(a)).body).toMatchObject({ id: item.id, text: '45 (36.3)' });
    expect((await confirm(a, a.linkId)).status).toBeLessThan(300);
    expect((await quotedRecords([a.linkId])).find(({ id }) => id === item.id)).toMatchObject({ isInserted: true });
    // The same table again, with new numbers: now there is something to update to.
    const { root, linkId } = await tied(study, 'CSR D', 'tables-delivery-1.zip');
    const old = (await quoteThrough({ root }, linkId, await cellChoice({ root, linkId }))).body;
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    const versions = (report: string) => `${report}/word-link/${linkId}/quoted-items/${old.id}/versions`;
    const elsewhere = await study.api.send<Refusal>('POST', versions(a.root), { shown: '46 (37.1)' });
    expect([elsewhere.status, elsewhere.body.errorCode]).toEqual(NO_LINK);
    expect(await quotedRecords([linkId])).toHaveLength(1);
    expect(await study.api.expectOk<Quoted>('POST', versions(root), { shown: '46 (37.1)' })).toMatchObject({ version: 2, text: '46 (37.1)' });
    expect(await quotedRecords([linkId])).toHaveLength(2);
  });

  test('AC8 FR16 AC12 — the check of the values quoted in a document cannot be read through another report', async ({ browser }) => {
    test.setTimeout(150_000);
    const word = await WordWindow.open(browser, WordFile.open(join(FIXTURES, 'report-draft-1.docx')), study.writer);
    try {
      await deliverTables(study, await createReport(study, 'CSR checked'), join(FIXTURES, 'tables-delivery-1.zip'));
      await word.tieTo(study, 'CSR checked');
      await word.pane.getByRole('searchbox', { name: 'Find something to quote' }).fill('acr50 axiomab');
      await word.pane.getByRole('button', { name: 'Search' }).click();
      word.file.putCursorAfter('1 Synopsis');
      await word.pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();
      await expect(word.pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
      await word.verify();

      const spaces = await study.api.expectOk<{ id: string; name: string }[]>('GET', `/projects/${study.projectId}/report-spaces`);
      const own = `/projects/${study.projectId}/report-spaces/${spaces.find(({ name }) => name === 'CSR checked')!.id}`;
      const checkThrough = (root: string) =>
        study.api.send<{ message: string; items?: { status: string }[] }>('GET', `${root}/verification-runs/${word.runId}/quote-check`);
      const allowed = await checkThrough(own);
      expect([allowed.status, allowed.body.items?.map(({ status }) => status)]).toEqual([200, ['up_to_date']]);
      for (const other of [b, c]) {
        const { status, body } = await checkThrough(other.root);
        expect([status, body.message, body.items]).toEqual([404, 'Verification run not found', undefined]);
      }
    } finally {
      await word.close();
    }
  });

  test('AC8 FR16 NFR5 — an outsider who searches or quotes gets the answer of an unknown link', async () => {
    test.skip(!HAS_DATABASE, DATABASE_SKIP_REASON);
    const outsider = await ApiCaller.signIn(study.outsider, study.workspaceId);
    const cell = await cellChoice(a);
    const before = await recorded();
    const answers = async (ask: (linkId: string) => Promise<{ status: number; body: Refusal }>) => {
      const [hidden, unknown] = [await ask(a.linkId), await ask(UNKNOWN_ID)];
      return [hidden, unknown].map(({ status, body }) => [status, body.errorCode, body.message]);
    };
    const { message } = (await outsider.send<Refusal>('GET', `/word-documents/${UNKNOWN_ID}`)).body;

    for (const search of ['table-values', 'decisions']) {
      const [hidden, unknown] = await answers((linkId) =>
        outsider.send<Refusal>('POST', `/word-documents/${linkId}/${search}`, { words: 'crp acr50' }),
      );
      expect(hidden, search).toEqual([...NO_LINK, message]);
      expect(unknown, search).toEqual(hidden);
    }
    // Quoting names the project, so the refusal is the one of a project that does not exist.
    const [hidden, unknown] = await answers((linkId) => quoteThrough(a, linkId, cell, outsider));
    expect(hidden![0]).toBe(404);
    expect(unknown).toEqual(hidden);
    const nowhere = { root: a.root.replace(study.projectId, UNKNOWN_ID) };
    const noProject = await quoteThrough(nowhere, a.linkId, cell, outsider);
    expect([noProject.status, noProject.body.errorCode, noProject.body.message]).toEqual(hidden);
    expect(await recorded()).toEqual(before);

    // The writer, for whom the link is there, gets the value: the refusals above are about the person.
    expect((await quoteThrough(a, a.linkId, cell)).status).toBe(201);
    const wrongLink = await quoteThrough(a, UNKNOWN_ID, cell);
    expect([wrongLink.status, wrongLink.body.errorCode]).toEqual(NO_LINK);
  });
});
