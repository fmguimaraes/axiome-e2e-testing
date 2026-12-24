import type { Person } from '../../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../../AXI-3006/harness/runs';
import type { CatalogueTool } from './registry';

/** AXI-3007: the platform requests the read tools stand for, made by a person with ids of the seeded project. */
export type Known = Record<string, string>;

/** A fresh stack has no finished analysis run and no open plan draft, so these three have nothing to read. */
export const NOTHING_TO_READ = ['results.get', 'results.list_chart_evidence', 'studies.get_plan_draft'];

/** Which seeded item the parameter `id` is for, where the path does not say it. */
const OWN_ID: Record<string, string> = {
  'analyses.get': 'analysisId', 'datasets.get': 'datasetId', 'reports.get_published': 'publishedId', 'templates.get': 'templateId',
  'datasets.list_for_project': 'projectId', 'projects.get': 'projectId', 'projects.list_column_meanings': 'projectId',
};

export async function knownIds(person: Person): Promise<Known> {
  const { projectId, workspaceId } = person.place;
  const list = async (path: string) => listOf(await read<Array<Record<string, string>>>(person.api.get(`${API}${path}`)));
  const [analysis] = (await list(`/view-analyses?projectId=${projectId}&published=true`));
  const [[dataset], [study], [template], [profile], [space], [published]] = await Promise.all([
    list(`/projects/${projectId}/datasets`), list(`/projects/${projectId}/saps`), list('/analysis-templates'),
    list('/semantic-profiles'), list(`/projects/${projectId}/report-spaces`), list(`/view-analyses/${analysis.id}/published-versions`),
  ]);
  const [check] = await list(`/projects/${projectId}/report-spaces/${space.id}/verification-runs`);
  const [delivery] = await list(`/projects/${projectId}/report-spaces/${space.id}/deliveries`);
  return {
    deliveryId: delivery.id, sectionTemplateId: 'system:safety', projectId, workspaceId, analysisId: analysis.id, viewAnalysisId: analysis.id, datasetId: dataset.datasetId, sapId: study.id, sapVersionId: study.sapVersionId,
    templateId: template.id, profileId: profile.id, spaceId: space.id, runId: check.id, publishedId: published.id,
    question: 'Does the score differ between the two arms?', query: 'score', analysisKind: 'compare_groups',
  };
}

/** The same name means another item in the drafting tools: their templates are those of report sections. */
const OF_SECTIONS = /^section_/;

function nameOfItem(toolId: string, name: string): string {
  if (name === 'id') return OWN_ID[toolId];
  return name === 'templateId' && OF_SECTIONS.test(toolId) ? 'sectionTemplateId' : name;
}

/** The address of the tool, with what it requires filled in. */
export function addressOf({ id, call, input_schema }: CatalogueTool, known: Known): string {
  const value = (name: string) => {
    const found = known[nameOfItem(id, name)];
    if (found === undefined) throw new Error(`${id} requires “${name}”, which this test does not know`);
    return encodeURIComponent(found);
  };
  const path = call.path.replace(/\{(\w+)\}/g, (_, name: string) => value(name));
  const required = (input_schema.required ?? []).filter((name) => call.parameters[name] === 'query');
  const fromRun = Object.keys(call.run).filter((name) => call.run[name] === 'query');
  const query = [...required, ...fromRun].map((name) => `${name}=${value(name)}`).join('&');
  return query ? `${path}?${query}` : path;
}
