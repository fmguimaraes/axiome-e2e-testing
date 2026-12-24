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
interface Result { viewAnalysisId: string; evidence: Evidence }

/** An analysis of this dataset, signed or not. */
export async function addResult(person: Person, at: { projectId: string; datasetId: string }, name: string, signed: boolean): Promise<string> {
  const result = await addEvidence(person, at, name);
  if (signed) await sign(person, at.projectId, result);
  return result.viewAnalysisId;
}

/** An analysis of this dataset with one piece of evidence, on which nobody has decided anything. */
export async function addEvidence({ api, place }: Person, at: { projectId: string; datasetId: string }, name: string): Promise<Result> {
  const viewAnalysisId = (await read<{ id: string }>(api.post(`${API}/view-analyses`, { data: { ...at, name } }))).id;
  const snapshot = await read<{ id: string }>(api.post(`${API}/view-analyses/snapshots`, { data: { viewAnalysisId, filters: [] } }));
  const bindings = { y: { column_id: 'col_score' }, group: { column_id: 'col_arm' } };
  const chart = await read<{ id: string }>(api.post(`${API}/workspaces/${place.workspaceId}/datasets/${at.datasetId}/candidates?viewAnalysisId=${viewAnalysisId}`, {
    data: { templateId: 'boxplot_v1', templateVersion: '1.0.0', params: {}, filters: [], title: name, viewAnalysisId, bindings },
  }));
  const chartEntries = [{ chartArtifactId: chart.id, snapshotId: snapshot.id, datasetVersionId: at.datasetId }];
  const data = { viewAnalysisId, chartEntries, title: `Evidence of ${name}`, text: 'Invented data.' };
  return { viewAnalysisId, evidence: await read<Evidence>(api.post(`${API}/view-analyses/evidences`, { data })) };
}

const decisionsAt = (person: Person) => `${API}/workspaces/${person.place.workspaceId}/decisions`;

/** The person's own decision, reviewed: it is in the record of the study from then on. */
export async function recordDecision(person: Person, projectId: string, label: string, on: Record<string, unknown>): Promise<string> {
  const said = { label, type: 'biomarker_threshold', projectId, context: { intendedUse: 'RUO' }, evidenceValues: [], evidenceLinks: [], ...on };
  const { id } = await read<{ id: string }>(person.api.post(decisionsAt(person), { data: said }));
  await read(person.api.post(`${decisionsAt(person)}/${id}/transition`, { data: { targetStatus: 'reviewed' } }));
  return id;
}

/** The same, resting on this evidence, which somebody else approves first. */
export async function decideOn(person: Person, projectId: string, { id: evidenceId, currentVersion }: Evidence, label: string): Promise<string> {
  const other = await administrator();
  await read(other.api.patch(`${API}/view-analyses/evidences/${evidenceId}/status`, { data: { status: 'approved' } }));
  await other.api.dispose();
  return recordDecision(person, projectId, label, { evidenceLinks: [{ evidenceId, evidenceVersionId: currentVersion.id }] });
}

/** Writes the interpretation of this evidence. A colleague approves both: nobody approves his own. */
export async function interpret(person: Person, projectId: string, evidence: Evidence): Promise<void> {
  const id = await decideOn(person, projectId, evidence, 'The arms differ');
  const other = await administrator();
  await read(other.api.post(`${decisionsAt(person)}/${id}/transition`, { data: { targetStatus: 'approved' } }));
  await other.api.dispose();
}

/** Signing needs evidence with an interpretation, both approved. */
async function sign(person: Person, projectId: string, { viewAnalysisId, evidence }: Result): Promise<void> {
  await interpret(person, projectId, evidence);
  await read(person.api.post(`${API}/view-analyses/publish`, { data: { viewAnalysisId, evidenceVersionIds: [evidence.currentVersion.id], decisionIds: [] } }));
}
