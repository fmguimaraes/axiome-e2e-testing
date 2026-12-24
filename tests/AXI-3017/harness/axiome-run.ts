import { expect, type APIRequestContext } from '@playwright/test';
import { HOME, Person } from '../../AXI-3009/harness/agents-local';
import { API, platformAdministrator, read, ReportSpace, type Named, type Table } from '../../AXI-3013/harness/reports';

const RULE = 'STAT-MANN-WHITNEY-U';
const DATASET = 'scores-by-arm.csv';
const PRIVATE_STUDY = 'Private passport study';
interface Listed<T> { data: T[] }
const rows = <T>(body: T[] | Listed<T>): T[] => (Array.isArray(body) ? body : body.data);

/** The statistical rule of the seeded workspace. The reviewer approves it once: until then nobody can run it. */
async function approvedRule(api: APIRequestContext): Promise<string> {
  const rules = rows(await read<Array<Named & { code: string; status: string }> | Listed<Named & { code: string; status: string }>>(api.get(`${API}/rules?search=${RULE}&limit=100`)));
  const rule = rules.find(({ code }) => code === RULE);
  expect(rule, `the stack holds no rule ${RULE}`).toBeTruthy();
  if (rule!.status !== 'published') await approve(rule!.id);
  return rule!.id;
}

async function approve(ruleId: string): Promise<void> {
  const reviewer = await Person.at('reviewer', HOME);
  const { review } = await read<{ review: { contentHash: string } }>(reviewer.api.get(`${API}/rules/${ruleId}`));
  await read(reviewer.api.post(`${API}/rules/${ruleId}/approve`, { data: { note: 'Read for the Number Passport tests', expectedContentHash: review.contentHash } }));
  await reviewer.api.dispose();
}

/** One analysis of the seeded scores in Axiome. Every `run` is a run of this same analysis. */
export class Analysis {
  private constructor(
    private readonly person: Person, private readonly projectId: string, private readonly datasetId: string,
    private readonly ruleId: string, readonly id: string, readonly name: string,
  ) {}

  static async start(title: string, projectId?: string): Promise<Analysis> {
    const person = await platformAdministrator();
    const { workspaceId } = person.place;
    const home = projectId ?? person.place.projectId;
    const datasets = rows(await read<Listed<Named & { originalFilename: string }>>(person.api.get(`${API}/workspaces/${workspaceId}/datasets?search=${DATASET}`)));
    const datasetId = datasets.find(({ originalFilename }) => originalFilename === DATASET)!.id;
    if (projectId) await linked(person.api, projectId, datasetId);
    const name = `${title} ${new Date().toISOString().slice(0, 19)}`;
    const { id: createdBy } = await read<Named>(person.api.get(`${API}/auth/me`));
    const { id } = await read<Named>(person.api.post(`${API}/view-analyses`, { data: { projectId: home, datasetId, name, createdBy } }));
    return new Analysis(person, home, datasetId, await approvedRule(person.api), id, name);
  }

  /** Compares the age of the arms, among the subjects of at least this age. The odd fraction keeps an earlier run from being reused. */
  async run(leastAge = 0): Promise<string> {
    const { api, place: { workspaceId } } = this.person;
    const filters = [{ column: 'age', operator: 'gte', value: leastAge - Math.random() / 2 }];
    const snapshot = await read<Named>(api.post(`${API}/view-analyses/snapshots`, { data: { viewAnalysisId: this.id, filters } }));
    const { ruleRunId } = await read<{ ruleRunId: string }>(api.post(`${API}/rule-runs`, {
      data: {
        ruleId: this.ruleId, projectId: this.projectId, workspaceId, datasetId: this.datasetId, snapshotId: snapshot.id, viewAnalysisId: this.id,
        runKind: 'STATISTICAL', operationId: 'stats.mann_whitney_u', scope: 'FILTERED',
        roleBindings: { groupColumn: 'arm' }, pivot: { valueColumn: 'age' }, operationParams: { groupFrom: 'B', groupTo: 'A' },
      },
    }));
    const state = async () => (await read<{ status: string }>(api.get(`${API}/rule-runs/${ruleRunId}`))).status;
    await expect.poll(state, { timeout: 120_000 }).toMatch(/^(SUCCEEDED|FAILED)$/);
    expect(await state()).toBe('SUCCEEDED');
    return ruleRunId;
  }

  /** “Table for report checking (ZIP)” of the result page. A run is marked as succeeded just before its result is registered; until then the export answers 409. */
  async tableOf(ruleRunId: string): Promise<Buffer> {
    const ask = () => this.person.api.get(`${API}/projects/${this.projectId}/rule-runs/${ruleRunId}/exports/csv?lineage=true`);
    let answer = await ask();
    // Only "not ready" (409) is waited for: any other answer is the result, right or wrong.
    await expect(async () => {
      if (answer.status() === 409) answer = await ask();
      expect(answer.status()).not.toBe(409);
    }, 'the result of the run is registered').toPass({ timeout: 30_000 });
    expect(answer.status()).toBe(200);
    return answer.body();
  }

  close = () => this.person.api.dispose();
}

/** Launches every question of a final plan of the study, once: a later call finds them launched. Gives the questions back. */
export async function launchPlan({ api, place: { projectId } }: Person, title: string): Promise<string[]> {
  type Final = Named & { title: string; sapVersionId: string; plan: { questions: Array<{ questionId: string }> } };
  const plans = rows(await read<Listed<Final>>(api.get(`${API}/projects/${projectId}/saps`)));
  const plan = plans.find((each) => each.title === title)!;
  const questions = plan.plan.questions.map(({ questionId }) => questionId);
  for (const question of questions) await read(api.post(`${API}/projects/${projectId}/saps/${plan.id}/versions/${plan.sapVersionId}/questions/${question}/launch`, { data: {} }));
  return questions;
}

async function linked(api: APIRequestContext, projectId: string, datasetId: string): Promise<void> {
  const here = rows(await read<Array<{ datasetId: string }> | Listed<{ datasetId: string }>>(api.get(`${API}/projects/${projectId}/datasets`)));
  if (!here.some((link) => link.datasetId === datasetId)) await read(api.post(`${API}/projects/${projectId}/datasets`, { data: { datasetId } }));
}

/** A project of the same workspace that only the platform administrator may open. */
export async function privateStudy(): Promise<string> {
  const { api, place: { workspaceId } } = await platformAdministrator();
  const all = rows(await read<Listed<Named & { name: string }>>(api.get(`${API}/projects?workspaceId=${workspaceId}&limit=100`)));
  const found = all.find(({ name }) => name === PRIVATE_STUDY);
  const { id } = found ?? await read<Named>(api.post(`${API}/projects`, { data: { name: PRIVATE_STUDY, workspaceId, visibility: 'private' } }));
  await api.dispose();
  return id;
}

/**
 * Says once what the columns of an Axiome result hold, as a person does on the “Correct the headings” page: the label of a
 * row is the measurement, and the effect size is a difference.
 */
export async function readAsResult(space: ReportSpace, deliveryId: string): Promise<Table> {
  const [table] = await space.tables(deliveryId);
  const columns = [{ column: 7, labelPath: [], statistics: ['difference'] }];
  await space.post(`/deliveries/${deliveryId}/tables/${table.id}/mapping`, { headerRowCount: 1, rowLabelColumns: [2], columns });
  return table;
}
