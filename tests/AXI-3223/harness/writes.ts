import { type APIResponse, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, type ReportSpace } from '../../AXI-3013/harness/reports';
import { identityOf } from '../../AXI-3015/harness/signing';
import { type Checked, type FullTable, type Judged, NO_CONVENTIONS } from './planted';

const SPACES = '/api/v1/projects/{projectId}/report-spaces';
const DEFINITION = 'apps/gateway/api-definition/gateway-api.v1.json';

/** They need no right to write: one works out a preview, the other packs the passports, and leaves an audit entry. */
export const ONLY_READ = ['post /{spaceId}/section-drafts/preview', 'post /{spaceId}/verification-runs/{runId}/passports/export'];

/** Every route under a report space that is no GET, from the definition of the API at the version under test. */
export function routesThatWrite(back: string): string[] {
  const path = join(back, DEFINITION);
  if (!existsSync(path)) throw new Error(`no ${DEFINITION} in BACK_SRC`);
  const { paths } = JSON.parse(readFileSync(path, 'utf8')) as { paths: Record<string, object> };
  const routes = Object.entries(paths).filter(([route]) => route.startsWith(SPACES));
  const all = routes.flatMap(([route, methods]) => Object.keys(methods).map((method) => `${method} ${route.slice(SPACES.length)}`));
  return all.filter((route) => !route.startsWith('get ') && !ONLY_READ.includes(route)).sort();
}

export interface Aim { checked: Checked; finding: Judged; fileId: string; table: FullTable }

/**
 * Tries each route with a body that it would accept, and with other content than what is stored. What the space does not hold,
 * such as a plan, has a made-up id: the right to write is asked before anything is looked up.
 */
export async function tryEachWrite(space: ReportSpace, { checked, finding, fileId, table }: Aim): Promise<Record<string, APIResponse>> {
  const { report, tables, run } = checked;
  const { api, place } = space.person;
  const send = (method: string) => (rest: string, data?: unknown) => api.fetch(space.path(rest), { method, data });
  const [post, put, patch, remove] = ['POST', 'PUT', 'PATCH', 'DELETE'].map(send);
  const none = randomUUID();
  const identity = identityOf(space.person);
  const program = { programId: 't_efficacy.sas', programVersion: '1', executedOn: '2026-11-30', environment: 'SAS 9.4' };
  const draft = { deliveryId: tables.id, templateId: 'system:study_patients' };
  const mapping = { headerRowCount: 1, rowLabelColumns: [0], columns: [{ column: 1, labelPath: ['Other'], statistics: [] }] };
  const at = { delivery: `/deliveries/${tables.id}`, plan: `/plans/${none}/items`, run: `/verification-runs/${run.id}` };
  return {
    'post ': await api.post(`/api/v1/projects/${place.projectId}/report-spaces`, { data: { name: `Not allowed ${none}` } }),
    'post /{spaceId}/documents': await space.send('/documents', fixture('report-draft-2.docx'), 'draft-2.docx'),
    'post /{spaceId}/documents/{documentId}/ingest': await post(`/documents/${report.id}/ingest`),
    'post /{spaceId}/deliveries': await space.send('/deliveries', fixture('tables-delivery-2.zip'), 'tables-2.zip'),
    'post /{spaceId}/deliveries/{deliveryId}/ingest': await post(`${at.delivery}/ingest`),
    'patch /{spaceId}/deliveries/{deliveryId}/files/{fileId}': await patch(`${at.delivery}/files/${fileId}`, { listingConfirmed: true }),
    'post /{spaceId}/deliveries/{deliveryId}/tables/{tableRowId}/mapping': await post(`${at.delivery}/tables/${table.id}/mapping`, mapping),
    'put /{spaceId}/conventions': await put('/conventions', { conventions: { ...NO_CONVENTIONS, decimals: { mean: 1 } } }),
    'post /{spaceId}/verification-runs': await post('/verification-runs', { documentId: report.id, deliveryId: tables.id }),
    'post /{spaceId}/verification-runs/{runId}/claims/{claimId}/decisions': await post(`${at.run}/claims/${finding.id}/decisions`, { kind: 'accept', justification: 'No.' }),
    'post /{spaceId}/verification-runs/{runId}/passport/refresh': await post(`${at.run}/passport/refresh`),
    'post /{spaceId}/section-drafts': await post('/section-drafts', draft),
    'post /{spaceId}/section-drafts/assembled': await post('/section-drafts/assembled', { ...draft, contentHash: 'a'.repeat(64) }),
    'post /{spaceId}/section-drafts/{draftId}/checks': await post(`/section-drafts/${none}/checks`, {}),
    'post /{spaceId}/section-drafts/{draftId}/approvals': await post(`/section-drafts/${none}/approvals`, { checkId: none }),
    'post /{spaceId}/section-signoffs': await post('/section-signoffs', { runId: run.id, sectionAnchor: 's1', contentHash: 'a'.repeat(64), meaning: 'approver', ...identity }),
    'post /{spaceId}/certificates': await post('/certificates', { runId: run.id, openClaimIds: [], ...identity }),
    'post /{spaceId}/certificates/{certificateId}/link/revoke': await post(`/certificates/${none}/link/revoke`),
    'post /{spaceId}/recuts': await post('/recuts', { fromDeliveryId: tables.id, toDeliveryId: none }),
    'post /{spaceId}/recuts/{recutId}/pairings': await post(`/recuts/${none}/pairings`, { pairs: [{ oldTableId: 'one', newTableId: null }] }),
    'post /{spaceId}/external-runs': await post('/external-runs', program),
    'post /{spaceId}/external-runs/from-logs': await post('/external-runs/from-logs', { deliveryId: tables.id, runs: [{ logFileId: fileId, proposalHash: 'a'.repeat(64), programVersion: '1' }] }),
    'post /{spaceId}/external-runs/{externalRunId}/versions': await post(`/external-runs/${none}/versions`, program),
    'put /{spaceId}/external-runs/{externalRunId}/tables': await put(`/external-runs/${none}/tables`, { deliveryId: tables.id, tableIds: [] }),
    'post /{spaceId}/plans/document': await api.post(space.path('/plans/document'), { data: fixture('report-draft-1.docx'), headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': 'plan.docx' } }),
    'post /{spaceId}/plans/structured': await post('/plans/structured', { sapVersionId: none }),
    'post /{spaceId}/plans/{planId}/items': await post(at.plan, { items: [{ text: 'An item.' }] }),
    'delete /{spaceId}/plans/{planId}/items/{itemKey}': await remove(`${at.plan}/item-1`),
    'put /{spaceId}/plans/{planId}/items/{itemKey}/mapping': await put(`${at.plan}/item-1/mapping`, { targets: [] }),
    'post /{spaceId}/word-link': await post('/word-link'),
    'delete /{spaceId}/word-link/{linkId}': await remove(`/word-link/${none}`),
    'post /{spaceId}/word-link/{linkId}/quoted-items': await post(`/word-link/${none}/quoted-items`, { kind: 'table_value', shown: '1', tableId: table.id, cellId: 'c1', part: null }),
    'post /{spaceId}/word-link/{linkId}/quoted-items/{itemId}/versions': await post(`/word-link/${none}/quoted-items/${none}/versions`, { shown: '1' }),
    'put /{spaceId}/word-link/{linkId}/quoted-items/{itemId}/versions/{version}/inserted': await put(`/word-link/${none}/quoted-items/${none}/versions/1/inserted`),
  };
}

const STORED = ['/documents', '/deliveries', '/verification-runs', '/conventions', '/section-drafts', '/section-signoffs', '/certificates', '/recuts', '/external-runs', '/plan', '/finding-history', '/word-link'];

/** All that the space holds, with the reading of its tables and the decisions on its numbers. */
export async function contentOf({ space, tables, run }: Checked): Promise<Record<string, unknown>> {
  const paths = [...STORED, `/deliveries/${tables.id}`, `/deliveries/${tables.id}/tables`, `/verification-runs/${run.id}/claims`];
  const held = await Promise.all(paths.map(async (rest) => {
    const answer = await space.person.api.get(space.path(rest));
    expect(answer.status(), rest).toBe(200);
    return answer.text();
  }));
  const spaces = await space.person.api.get(`/api/v1/projects/${space.person.place.projectId}/report-spaces`);
  const names = ((await spaces.json()) as Array<{ name: string }>).map(({ name }) => name).filter((name) => name.startsWith('Not allowed'));
  return { ...Object.fromEntries(paths.map((rest, at) => [rest, held[at]])), spaces: names };
}
