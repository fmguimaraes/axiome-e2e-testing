import { expect } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { request } from 'node:http';
import { API_BASE_URL } from '../../../config/env';
import { Person } from '../../AXI-3009/harness/agents-local';
import { API, listOf, read, runBody, type Run } from '../../AXI-3006/harness/runs';
import { cancel } from './play';

/** AXI-3019: a study of its own for each test, made through the public API and removed afterwards. */
export type Row = Array<string | number>;
export interface Meaning { sourceField: string; canonicalField: string | null; status: string; candidates?: Array<{ field: string }> }
export interface Planned { sapId: string; sapVersionId: string }
interface Variable { field: string; aliases: string[] }
interface Dictionary { profileId: string; version: string; editable: boolean; fields: Variable[] }
interface Draft { sapId: string; revision: number; plan: { dataSpecification: { fields: Array<{ name: string; fieldId: string }> } } }

/** Letters only: the scripted skill compares the words of a name, and no other run has this one. */
export const newLetters = (length = 8): string => Array.from({ length }, () => String.fromCharCode(97 + randomInt(26))).join('');

/** Sent to the file store at the address of the stack, under the name the address was signed for. */
function putFile(signedUrl: string, content: string): Promise<number> {
  const signed = new URL(signedUrl);
  const { hostname, port } = new URL(API_BASE_URL);
  const headers = { Host: signed.host, 'Content-Type': 'text/csv', 'Content-Length': Buffer.byteLength(content) };
  return new Promise((resolve, reject) => {
    const sent = request({ method: 'PUT', hostname, port: port || 80, path: signed.pathname + signed.search, headers }, (answer) => {
      answer.resume();
      resolve(answer.statusCode ?? 0);
    });
    sent.on('error', reject).end(content);
  });
}

const VARIABLES = [
  { name: 'arm', label: 'Treatment arm', canonicalField: 'cohort_arm', semanticRole: 'grouping_three_plus_levels', levels: ['A', 'B', 'C'] },
  { name: 'score', label: 'Score', canonicalField: 'value', semanticRole: 'continuous' },
  { name: 'age', label: 'Age', canonicalField: 'age', semanticRole: 'continuous', unit: 'years' },
  { name: 'dose', label: 'Dose', canonicalField: 'dose_level', semanticRole: 'continuous' },
  { name: 'sex', label: 'Sex', canonicalField: 'sex', semanticRole: 'grouping_two_levels', levels: ['Female', 'Male'] },
];
const POPULATION = 'All subjects of the invented study';

/** Two dictionaries define these fields differently, and a project has to say which one it keeps. */
const KEEP_FIRST = ['cohort_arm', 'response_status', 'timepoint'].map((field) => ({ field, choice: 'keep', profileId: 'immunology' }));
/** Both have a “biomarker” and an “expression”, and mean different variables by them. */
export const TWO_DICTIONARIES = ['immunology', 'oncology'];

export interface Asked { text: string; templateId: string; bindings: Record<string, string>; levels?: string[] }

export class Study {
  private datasets: string[] = [];
  private runs: string[] = [];
  private constructor(readonly person: Person, readonly id: string, readonly name: string) {}

  static async begin(person: Person, profileIds: string[] = ['immunology'], description = 'Invented data of an automated test.'): Promise<Study> {
    const name = `Test study ${newLetters()}`;
    const { workspaceId } = person.place;
    const { id } = await read<{ id: string }>(person.api.post(`${API}/projects`, { data: { name, workspaceId, description, visibility: 'public' } }));
    await read(person.api.patch(`${API}/projects/${id}/profile`, { data: { profileIds, ...(profileIds.length > 1 && { resolutions: KEEP_FIRST }) } }));
    return new Study(person, id, name);
  }

  get at() { return `${API}/projects/${this.id}`; }
  private get store() { return `${API}/workspaces/${this.person.place.workspaceId}/datasets`; }

  async addData(rows: Row[], displayName: string): Promise<string> {
    const { api } = this.person;
    const asked = { originalFilename: `${newLetters()}.csv`, contentType: 'text/csv' };
    const { dataset, presignedUrl } = await read<{ dataset: { id: string }; presignedUrl: string }>(api.post(this.store, { data: asked }));
    this.datasets.push(dataset.id);
    expect(await putFile(presignedUrl, `${rows.map((row) => row.join(',')).join('\n')}\n`)).toBeLessThan(300);
    await read(api.patch(`${this.store}/${dataset.id}/finalize`));
    await expect.poll(async () => (await this.loaded(dataset.id)).latestIngestion?.status, { timeout: 120_000 }).toBe('ready');
    await read(api.patch(`${this.store}/${dataset.id}/metadata`, { data: { displayName } }));
    await read(api.post(`${this.at}/datasets`, { data: { datasetId: dataset.id } }));
    await expect.poll(async () => {
      await this.match();
      return (await this.meanings(dataset.id)).length;
    }, { timeout: 60_000 }).toBeGreaterThan(0);
    return dataset.id;
  }

  /** The platform compares the columns of the study with its data dictionaries. */
  match = async () => { await read(this.person.api.post(`${API}/semantic-profiles/projects/${this.id}/normalize`)); };

  private loaded = (id: string) => read<{ latestIngestion?: { status: string } }>(this.person.api.get(`${this.store}/${id}`));

  meanings = (datasetId: string) => read<Meaning[]>(this.person.api.get(`${this.at}/datasets/${datasetId}/field-mappings`));

  /** The part of the data dictionary a person of this organisation may change. */
  async dictionary(): Promise<Dictionary> {
    const found = await read<{ profiles: Dictionary[] }>(this.person.api.get(`${API}/semantic-profiles/projects/${this.id}/variables`));
    return found.profiles.find(({ editable }) => editable)!;
  }

  /** The organisation has one dictionary of its own. This makes it part of the study, which adds or keeps its variables. */
  async useDictionary(): Promise<void> {
    const change = { action: 'add', field: 'pain_level', label: 'Pain, from 0 to 10', aliases: ['pain_level'], role: 'continuous_outcome' };
    await read(this.person.api.post(`${API}/semantic-profiles/projects/${this.id}/variables/additions-profile`, { data: { changes: [change] } }));
  }

  async setAliases(field: string, aliases: string[]): Promise<void> {
    const { profileId, version } = await this.dictionary();
    const data = { profileId, baseVersion: version, changes: [{ action: 'update', field, aliases }] };
    await read(this.person.api.post(`${API}/semantic-profiles/projects/${this.id}/variables`, { data }));
  }

  /** Takes a variable out of the dictionary again, when it is there. */
  async withoutVariable(field: string): Promise<void> {
    const { profileId, version, fields } = await this.dictionary();
    if (!fields.some((each) => each.field === field)) return;
    const data = { profileId, baseVersion: version, changes: [{ action: 'remove', field }] };
    await read(this.person.api.post(`${API}/semantic-profiles/projects/${this.id}/variables`, { data }));
  }

  /** A final plan with these questions, in this order, whose data the platform has found. */
  async plan(questions: Asked[]): Promise<Planned> {
    const draft = await read<Draft>(this.person.api.post(`${this.at}/saps/draft`, { data: { planSchemaVersion: 2 } }));
    return this.finalise(draft, questions);
  }

  /** The same for the plan that is a draft already: its questions keep their ids, and are answered as asked here. */
  async finishPlan(sapId: string, planned: Array<{ questionId: string; asked: Asked }>): Promise<Planned> {
    const draft = await read<Draft>(this.person.api.get(`${this.at}/saps/${sapId}/draft`));
    return this.finalise({ ...draft, sapId }, planned.map(({ asked }) => asked), planned.map(({ questionId }) => questionId));
  }

  private async finalise(draft: Draft, questions: Asked[], ids: string[] = []): Promise<Planned> {
    const { api } = this.person;
    const at = `${this.at}/saps/${draft.sapId}/draft`;
    const { profile } = await read<{ profile: { configVersion: string } }>(api.get(`${this.at}/semantic-contract`));
    const fields = VARIABLES.map((each) => ({ ...each, profilePin: profile.configVersion }));
    const data = { basedOnRevision: draft.revision, title: 'Plan of the test', studyPopulation: POPULATION, dataSpecification: { fields } };
    const declared = await read<Draft>(api.put(at, { data }));
    let { revision } = declared;
    for (const [index, question] of (await this.worded(questions, declared)).entries()) {
      const sent = { data: { basedOnRevision: revision, analysisDatasetId: null, question } };
      ({ revision } = await read<Draft>(ids[index] ? api.put(`${at}/questions/${ids[index]}`, sent) : api.post(`${at}/questions`, sent)));
    }
    const { sapVersionId } = await read<Planned>(api.post(`${at}/finalise`, { data: { basedOnRevision: revision, basedOnVersion: null } }));
    await this.findItsData({ sapId: draft.sapId, sapVersionId });
    return { sapId: draft.sapId, sapVersionId };
  }

  private async worded(questions: Asked[], declared: Draft) {
    const id = Object.fromEntries(declared.plan.dataSpecification.fields.map(({ name, fieldId }) => [name, fieldId]));
    const templates = listOf(await read<Array<{ templateId: string; templateVersion: string; isNewest: boolean }>>(this.person.api.get(`${this.at}/sap-templates`)));
    const versionOf = (wanted: string) => templates.find(({ templateId, isNewest }) => isNewest && templateId === wanted)!.templateVersion;
    return questions.map(({ text, templateId, bindings, levels }, index) => ({
      text, role: index === 0 ? 'primary' : 'secondary',
      estimand: { population: POPULATION, variable: 'Score', intercurrentEvents: 'Treatment policy', populationSummary: 'Difference in medians', treatmentComparison: 'Between the arms' },
      template: { templateId, templateVersion: versionOf(templateId) },
      bindings: Object.entries(bindings).map(([slot, name]) => ({ slot, field: id[name] })),
      parameters: { alpha: 0.05, sidedness: 'two_sided', ...(levels && { groups: levels }) },
      decisionCriterion: { kind: 'p_at_or_below_alpha' }, sensitivityAnalyses: [],
    }));
  }

  private async findItsData({ sapId, sapVersionId }: Planned): Promise<void> {
    await this.match();
    const path = `${this.at}/saps/${sapId}/versions/${sapVersionId}/question-data`;
    const first = async () => (await read<{ questions: Array<{ resolution: { kind: string } }> }>(this.person.api.get(path))).questions[0].resolution.kind;
    await expect.poll(first, { timeout: 60_000 }).toBe('resolved');
  }

  links = async ({ sapId }: Planned) =>
    (await read<{ links: Array<{ questionId: string; viewAnalysisId: string }> }>(this.person.api.get(`${this.at}/saps/${sapId}/question-analyses`))).links;

  runsOf = async (analysisId: string) =>
    (await read<{ runs: Array<{ status: string; finished: boolean; launchedAt: string; failReason: string | null }> }>(this.person.api.get(`${this.at}/analyses/${analysisId}/runs`))).runs;

  analyses = async () => listOf(await read<{ data: Array<{ id: string; name: string }> }>(this.person.api.get(`${API}/view-analyses?projectId=${this.id}&limit=100`)));

  async ask(skillId: string, message: string, mode = 'do_it'): Promise<Run> {
    const run = await read<Run>(this.person.api.post(`${API}/agent-runs`, { data: runBody(this.id, mode, skillId, message) }));
    this.runs.push(run.id);
    return run;
  }

  /** A study with a final plan cannot be deleted by anybody. It is put away. */
  async remove(): Promise<void> {
    const { api } = this.person;
    for (const id of this.runs) await cancel(this.person, id);
    for (const id of this.datasets) await api.delete(`${this.store}/${id}`);
    if (!(await api.delete(this.at)).ok()) await read(api.patch(`${this.at}/archive`));
  }
}

/** 15, 14 and 13 subjects: the platform lists the arms by their size, so always in one order. */
export const unevenArms = (): Row[] => armRows().filter((_, at) => ![42, 44, 45].includes(at));

/** Three arms, one number per subject that differs between them. Every value is invented. The store takes no file twice, so each has its own subjects. */
export const armRows = (subject = newLetters()): Row[] => [
  ['subject_id', 'arm', 'score', 'age', 'dose_level'],
  ...Array.from({ length: 45 }, (_, i): Row => [`${subject}${i + 1}`, 'ABC'[i % 3], 10 + (i % 3) * 4 + ((i * 7) % 5) / 2, 30 + ((i * 13) % 41), 5 + ((i * 11) % 17)]),
];

/** Free text, different for each subject: no measure and no groups, so no ready-made analysis fits. The platform reads up to 20 different values of a column as groups. */
export const remarks = (): Row[] => [['subject_id', 'note'], ...Array.from({ length: 60 }, (): Row => [newLetters(), newLetters(12)])];
