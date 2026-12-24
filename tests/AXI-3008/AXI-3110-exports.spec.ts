import { expect, test } from '@playwright/test';
import { NO_STACK, newWord, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../AXI-3006/harness/runs';
import { auditReport, hasReaders, NO_READERS, previewOf, sponsorPdf, versionOf, type Named } from './harness/exports';
import { administrator, approve, change, proposeText, studyOf, whoIs } from './harness/proposals';

/** The published analysis of the study that the stack is seeded with. */
async function publishedOf(person: Person): Promise<{ versionId: string; evidenceId: string }> {
  const analyses = listOf(await read<Named[]>(person.api.get(`${API}/view-analyses?projectId=${person.place.projectId}&origin=user_created&limit=100`)));
  const { id } = analyses.find(({ name }) => name === 'Score by arm')!;
  const [evidence] = listOf(await read<Named[]>(person.api.get(`${API}/view-analyses/${id}/evidences`)));
  return { versionId: await versionOf(person, id), evidenceId: evidence.id };
}

test.describe('AXI-3008 the mark in exports and reports', { tag: ['@SI-018', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!hasReaders(), NO_READERS);
  test.describe.configure({ timeout: 150_000 });

  test('AXI-3110: the sponsor export and the audit report name the run and the approver of an applied proposal, and not of one that waits', async () => {
    const [scientist, admin] = [await Person.scientist(), await administrator()];
    const { projectId } = scientist.place;
    const { description } = await studyOf(scientist, projectId);
    const [{ versionId, evidenceId }, approver] = [await publishedOf(scientist), await whoIs(admin)];
    const outputs = async () => {
      const audit = await auditReport(scientist, evidenceId);
      return { preview: await previewOf(scientist, versionId), sponsor: await sponsorPdf(scientist, versionId), ...audit };
    };
    try {
      const { run, proposal } = await proposeText(scientist, projectId, `For the exports ${newWord()}`);
      for (const [name, text] of Object.entries(await outputs())) {
        expect(text.length, name).toBeGreaterThan(100);
        expect(text, name).not.toContain(run.id);
      }
      expect((await approve(admin, proposal.id)).ok()).toBe(true);
      for (const [name, text] of Object.entries(await outputs())) {
        const at = text.indexOf(run.id);
        expect(at, `${name} names the run`).toBeGreaterThan(-1);
        const about = text.slice(at, at + 600).replace(/\s+/g, '');
        expect(about, name).toContain(approver.name.replace(/\s+/g, ''));
        expect(text.replace(/\s+/g, ''), name).toMatch(/assistant[-_]?originat|assistantOrigin/i);
      }
    } finally {
      await change(scientist, projectId, { description });
    }
  });
});
