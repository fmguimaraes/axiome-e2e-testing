import { expect } from '@playwright/test';
import { type Named, type ReportSpace } from '../../AXI-3013/harness/reports';
import { identityOf } from '../../AXI-3015/harness/signing';

interface Section { sectionAnchor: string; path: string[]; contentHash: string }
interface Overview { signableRunId: string; sections: Section[] }

/** The two acts a person signs for. What signing asks of the person changes here and nowhere else. */
export async function signSection(space: ReportSpace, heading: string, password?: string): Promise<Named & Section> {
  const { signableRunId, sections } = await space.get<Overview>('/section-signoffs');
  const section = sections.find(({ path }) => path.at(-1) === heading);
  expect(section, `section “${heading}”`).toBeTruthy();
  const { sectionAnchor, contentHash } = section!;
  return space.post('/section-signoffs', { runId: signableRunId, sectionAnchor, contentHash, meaning: 'approver', ...identityOf(space.person, password) });
}

/** Every open mismatch is named, as the act demands. */
export async function issueCertificate(space: ReportSpace, runId: string, password?: string): Promise<Named> {
  const open = (await space.claims(runId, '?status=mismatch')).filter(({ decision }) => decision?.kind !== 'accept');
  return space.post('/certificates', { runId, openClaimIds: open.map(({ id }) => id), ...identityOf(space.person, password) });
}
