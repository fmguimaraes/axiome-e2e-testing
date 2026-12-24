import { expect } from '@playwright/test';
import { HOME, Person, signIn } from '../../AXI-3009/harness/agents-local';
import { API, administrator, listOf, read } from '../../AXI-3006/harness/runs';

/** AXI-3019: what other people do beside the scientist: approve a method, or what a result rests on. */
interface Rule { id: string; code: string; status: string }

export const reviewer = () => Person.at('reviewer', HOME);

/**
 * The platform runs a method only once a second person approved its rule. That cannot be taken back, so the
 * tests use a rule that the guide of the stack (`agents-local-testing.md`) does not ask its reader to approve.
 */
export async function approveMethod(code: string): Promise<void> {
  const platform = await signIn('platform');
  const find = async () => listOf(await read<{ data: Rule[] }>(platform.get(`${API}/rules?limit=100&search=${code}`))).find((rule) => rule.code === code)!;
  const { id, status } = await find();
  if (status !== 'published') await sendAndApprove(platform, id, status);
  expect((await find()).status).toBe('published');
  await platform.dispose();
}

async function sendAndApprove(platform: Awaited<ReturnType<typeof signIn>>, id: string, status: string): Promise<void> {
  if (status === 'checked') await read(platform.post(`${API}/rules/${id}/submit-for-review`));
  const person = await reviewer();
  const { contentHash } = await read<{ contentHash?: string }>(person.api.get(`${API}/rules/${id}`));
  await read(person.api.post(`${API}/rules/${id}/approve`, { data: { note: 'Read in an automated test', expectedContentHash: contentHash } }));
  await person.api.dispose();
}

export interface Evidence { id: string; currentVersion: { id: string } }

/** An analysis of this dataset, signed or not. */
export async function addResult(person: Person, at: { projectId: string; datasetId: string }, name: string, signed: boolean): Promise<string> {
  const { api, place } = person;
  const viewAnalysisId = (await read<{ id: string }>(api.post(`${API}/view-analyses`, { data: { ...at, name } }))).id;
  const snapshot = await read<{ id: string }>(api.post(`${API}/view-analyses/snapshots`, { data: { viewAnalysisId, filters: [] } }));
  const bindings = { y: { column_id: 'col_score' }, group: { column_id: 'col_arm' } };
  const chart = await read<{ id: string }>(api.post(`${API}/workspaces/${place.workspaceId}/datasets/${at.datasetId}/candidates?viewAnalysisId=${viewAnalysisId}`, {
    data: { templateId: 'boxplot_v1', templateVersion: '1.0.0', params: {}, filters: [], title: name, viewAnalysisId, bindings },
  }));
  const chartEntries = [{ chartArtifactId: chart.id, snapshotId: snapshot.id, datasetVersionId: at.datasetId }];
  const data = { viewAnalysisId, chartEntries, title: `Evidence of ${name}`, text: 'Invented data.' };
  const evidence = await read<Evidence>(api.post(`${API}/view-analyses/evidences`, { data }));
  if (signed) await sign(person, at.projectId, viewAnalysisId, evidence);
  return viewAnalysisId;
}

/** Writes the interpretation of this evidence. A colleague approves both: nobody approves his own. */
export async function interpret(person: Person, projectId: string, evidence: Evidence): Promise<void> {
  const other = await administrator();
  const evidenceVersionId = evidence.currentVersion.id;
  await read(other.api.patch(`${API}/view-analyses/evidences/${evidence.id}/status`, { data: { status: 'approved' } }));
  const root = `${API}/workspaces/${person.place.workspaceId}/decisions`;
  const said = { label: 'The arms differ', type: 'biomarker_threshold', projectId, context: { intendedUse: 'RUO' }, evidenceValues: [] };
  const { id } = await read<{ id: string }>(person.api.post(root, { data: { ...said, evidenceLinks: [{ evidenceId: evidence.id, evidenceVersionId }] } }));
  await read(person.api.post(`${root}/${id}/transition`, { data: { targetStatus: 'reviewed' } }));
  await read(other.api.post(`${root}/${id}/transition`, { data: { targetStatus: 'approved' } }));
  await other.api.dispose();
}

/** Signing needs evidence with an interpretation, both approved. */
async function sign(person: Person, projectId: string, viewAnalysisId: string, evidence: Evidence): Promise<void> {
  await interpret(person, projectId, evidence);
  await read(person.api.post(`${API}/view-analyses/publish`, { data: { viewAnalysisId, evidenceVersionIds: [evidence.currentVersion.id], decisionIds: [] } }));
}
