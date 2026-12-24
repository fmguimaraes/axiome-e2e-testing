import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { audited, auditOfRun } from '../AXI-3006/harness/evidence';
import { hasReaders, NO_READERS, textOfPdf, unspaced, wordsOf } from '../AXI-3008/harness/exports';
import { mark, saysItsOrigin } from '../AXI-3008/harness/marks';
import { whoIs } from '../AXI-3008/harness/proposals';
import { identityOf, makePasswordOwn, signatureOf, typeIdentity } from '../AXI-3015/harness/signing';
import { AtTheDrawer } from '../AXI-3019/harness/drawer';
import { proposals } from '../AXI-3019/harness/play';
import { FILE, ReportSpace } from './harness/report-space';
import { fileFrom, workThrough } from './harness/work';

/** A journey: from the tables to a certificate. What it touches and how to run it: `tests/AGENTS-JOURNEYS/SCENARIOS.md`. */
const SECTION = '5 Study Patients';
interface CertificateFile {
  contentHash: string;
  content: {
    report: { version: number; sha256: string }; verification: { runId: string }; issuedBy: string;
    openFindings: Array<{ status: string }>; sectionSignoffs: Array<{ path: string[]; signedBy: string }>;
  };
}

test.describe('Journey: a drafted section, a signature and a certificate', { tag: ['@SI-088', '@SI-090', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!hasReaders(), NO_READERS);
  test.describe.configure({ timeout: 600_000 });
  let mine: AtTheDrawer;

  test.beforeEach(async () => { mine = await AtTheDrawer.begin(); });
  test.afterEach(() => mine?.end());

  test('AC4 AC6 (AXI-3015), AC7 (AXI-3018), AC4 (AXI-3008) — the section leaves with the run, its approver and the mark of the assistant, and the certificate with who signed and issued it', async ({ page }) => {
    const { person, study } = mine;
    const me = await whoIs(person);
    let space!: ReportSpace;
    let run = '';

    // Nobody signs with a password that somebody else gave (AXI-3269).
    await test.step('She makes the password she was given her own', () => makePasswordOwn(person.who));

    await test.step('She makes a report space and uploads the tables', async () => {
      await mine.open(page);
      space = await ReportSpace.create(page, person, study, 'Certified report');
      await space.uploadTables(FILE.tables, 1);
    });

    await test.step('The assistant drafts a section, and she approves that it is kept', async () => {
      await workThrough(page, { text: 'Draft the study patients section', mode: 'do_it', skill: 'Draft a results section' });
      run = await mine.runId();
      expect((await proposals(person, run)).map(({ toolId, status }) => [toolId, status])).toEqual([['section_drafts.create_assembled', 'applied']]);
    });

    await test.step('She opens the draft from the drawer: it says that it comes from the assistant, in which run, and who approved it', async () => {
      await page.getByTestId('proposal-place').click();
      const draft = page.getByTestId('report-draft-page');
      await expect(draft).toBeVisible();
      await saysItsOrigin(page, mark(draft), { runId: run, approver: me.name });
    });

    await test.step('She approves the text and takes it to Word: run, approver and mark are in the file', async () => {
      const id = /\/drafts\/([0-9a-f-]{36})/.exec(page.url())![1];
      const draft = page.getByTestId('report-draft-page');
      await expect(draft.getByTestId('draft-approval')).toHaveAttribute('data-state', 'open');
      await draft.getByRole('button', { name: 'Approve…' }).click();
      await page.getByRole('dialog', { name: 'Approve this draft' }).getByRole('button', { name: 'Approve this text' }).click();
      await expect(draft.getByTestId('draft-approval')).toHaveAttribute('data-state', 'approved');
      const file = await fileFrom(page, draft.getByRole('button', { name: /^(Download for Word|Word file for internal use)$/ }));
      const header = wordsOf(file, 'word/header*.xml');
      expect(header).toContain(unspaced(`(${id}): assistant-originated; run ${run}, approved by ${me.name} on`));
      expect(header).toContain(unspaced(`Approved by ${me.name} on`));
      const { assistantOrigin } = await space.readBack<{ assistantOrigin: unknown }>(`section-drafts/${id}/export?purpose=internal`);
      expect(assistantOrigin).toMatchObject([{ kind: 'section_draft', id, label: 'assistant-originated', origins: [{ runId: run, approvedByName: me.name }] }]);
    });

    let verification = '';
    await test.step('She uploads the report and has it checked', async () => {
      await space.uploadReport(FILE.firstDraft, 1);
      const { id, counts } = await space.verify(1);
      verification = id;
      expect(counts).toMatchObject({ mismatch: 8, unmatched: 1 });
    });

    await test.step('She signs one section', async () => {
      await space.open('signoff');
      await expect(page.getByTestId('signoff-progress')).toContainText(/^0 of \d+ sections signed/);
      await page.getByRole('button', { name: `Sign ${SECTION}`, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Sign off a section' });
      await dialog.getByRole('radio', { name: 'Reviewer' }).check();
      await typeIdentity(page, identityOf(person));
      await dialog.getByRole('button', { name: 'Sign this section' }).click();
      const row = page.getByTestId('signoff-row').filter({ hasText: SECTION });
      await expect(row).toHaveAttribute('data-state', 'signed');
      await expect(row.getByTestId('signature-mark')).toHaveText(signatureOf(me.name, 'Reviewer'));
      await expect(page.getByTestId('signoff-progress')).toContainText(/^1 of \d+ sections signed/);
    });

    await test.step('She issues the certificate, and has to list each open finding on it', async () => {
      await space.open('certificates');
      await page.getByRole('link', { name: 'Issue a certificate' }).click();
      const findings = page.getByTestId('certificate-finding');
      await expect(findings).toHaveCount(8);
      const issue = page.getByRole('button', { name: 'Issue the certificate' });
      for (const finding of await findings.all()) {
        await expect(issue, 'not before every finding is listed').toBeDisabled();
        await finding.getByRole('checkbox').check();
      }
      await expect(issue, 'nor before she has said who she is').toBeDisabled();
      await typeIdentity(page, identityOf(person));
      await issue.click();
      await expect(page.getByTestId('certificate-page')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('certificate-validity')).toHaveAttribute('data-valid', 'true');
      await expect(page.getByTestId('certificate-signoff')).toHaveCount(1);
      await expect(page.getByTestId('certificate-signoff')).toContainText([`${SECTION}${me.name}`]);
    });

    let certificate!: CertificateFile;
    await test.step('She downloads it: both files name the check, the signature and her', async () => {
      certificate = JSON.parse((await fileFrom(page, page.getByRole('button', { name: 'Download JSON' }))).toString('utf8')) as CertificateFile;
      const { content, contentHash } = certificate;
      expect(content).toMatchObject({ report: { version: 1 }, verification: { runId: verification }, issuedBy: me.id });
      expect(content.sectionSignoffs.map(({ path, signedBy }) => [path.at(-1), signedBy])).toEqual([[SECTION, me.id]]);
      const withStatus = (wanted: string) => content.openFindings.filter(({ status }) => status === wanted);
      expect(withStatus('mismatch'), 'she had to list these').toHaveLength(8);
      expect(withStatus('unmatched'), 'a number without a source is stated too').toHaveLength(1);
      expect(content.openFindings).toHaveLength(9);
      const words = textOfPdf(await fileFrom(page, page.getByRole('button', { name: 'Download PDF' })));
      for (const said of [contentHash, content.report.sha256, SECTION, `by ${me.name}`, me.id]) expect(words).toContain(unspaced(said));
    });

    await test.step('Whoever has the link, without an account, sees that the certificate is valid and its hash', async () => {
      const link = await page.getByTestId('validity-link').innerText();
      const visitor = await page.context().browser()!.newContext();
      try {
        const outside = await visitor.newPage();
        await outside.goto(link);
        await expect(outside.getByTestId('certificate-validity')).toHaveAttribute('data-valid', 'true');
        await expect(outside.getByText(certificate.contentHash)).toBeVisible();
        await expect(outside.getByText(me.name)).toHaveCount(0);
      } finally {
        await visitor.close();
      }
    });

    await test.step('She exports the findings of the check', async () => {
      await space.openProofMap(1);
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      const report = page.getByRole('dialog').locator('section').filter({ has: page.getByRole('heading', { name: 'QC report' }) });
      const words = textOfPdf(await fileFrom(page, report.getByRole('button', { name: 'PDF', exact: true })));
      expect(words).toContain('88.1');
      expect(words).toContain('87.1');
    });

    await test.step('The audit trail holds the run of the assistant from its start to its end', async () => {
      const trail = () => auditOfRun(person, run);
      for (const action of ['agent_run.created', 'agent_run.plan_accepted', 'agent_run.completed']) {
        expect(await audited(trail, (entry) => entry.action === action)).toMatchObject({ resourceId: run, workspaceId: person.place.workspaceId });
      }
    });
  });
});
