import type { ReportSpace } from './reports';

/** What the routes are asked about: things that exist in the space. */
export interface Known { documentId: string; deliveryId: string; fileId: string; tableRowId: string; runId: string; claimId: string }
export type Route = [method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string];

/** An id that is well formed and that nothing has. */
const NOBODY = '7a1f0c52-3a52-4a55-9a7e-5f8c1b1d2e3f';

/** Every route the gateway has under one report space, and the two lists of its project. */
export function routesOf(space: ReportSpace, known: Known): Route[] {
  const { documentId, deliveryId, fileId, tableRowId, runId, claimId } = known;
  const [document, delivery, run] = [`/documents/${documentId}`, `/deliveries/${deliveryId}`, `/verification-runs/${runId}`];
  const table = `${delivery}/tables/${tableRowId}`;
  const inSpace: Route[] = [
    ['GET', ''], ['GET', '/documents'], ['POST', '/documents'], ['GET', document], ['GET', `${document}/outline`], ['POST', `${document}/ingest`],
    ['GET', `${document}/draft-links`], ['GET', '/deliveries'], ['POST', '/deliveries'], ['GET', delivery], ['PATCH', `${delivery}/files/${fileId}`],
    ['POST', `${delivery}/ingest`], ['GET', `${delivery}/tables`], ['GET', table], ['POST', `${table}/mapping`],
    ['GET', '/conventions'], ['PUT', '/conventions'], ['GET', '/verification-runs'], ['POST', '/verification-runs'], ['GET', run], ['GET', `${run}/claims`],
    ['GET', `${run}/prove`], ['GET', `${run}/consistency`], ['POST', `${run}/claims/${claimId}/decisions`], ['GET', `${run}/claims/${claimId}/history`],
    ['GET', `${run}/qc-report`], ['GET', `${run}/annotated-docx`], ['GET', `${run}/annotated-docx/summary`],
    ['GET', `${run}/passport`], ['POST', `${run}/passport/refresh`], ['GET', `${run}/claims/${claimId}/passport`], ['GET', `${run}/result-binding`],
    ['GET', `${run}/result-binding/stale-claims`], ['POST', `${run}/passports/export`],
    ['GET', '/external-runs'], ['POST', '/external-runs'], ['GET', `/external-runs/${NOBODY}`], ['POST', `/external-runs/${NOBODY}/versions`], ['PUT', `/external-runs/${NOBODY}/tables`],
    ['GET', '/plan'], ['POST', '/plans/structured'], ['POST', '/plans/document'], ['POST', `/plans/${NOBODY}/items`], ['DELETE', `/plans/${NOBODY}/items/1`], ['PUT', `/plans/${NOBODY}/items/1/mapping`],
    ['GET', '/recuts'], ['POST', '/recuts'], ['GET', `/recuts/${NOBODY}`], ['GET', `/recuts/${NOBODY}/tables`], ['GET', `/recuts/${NOBODY}/tables/1`],
    ['GET', `/recuts/${NOBODY}/impact`], ['POST', `/recuts/${NOBODY}/pairings`], ['GET', '/finding-history'],
    ['GET', '/section-signoffs'], ['GET', '/section-signoffs/history'], ['POST', '/section-signoffs'],
    ['GET', '/certificates'], ['POST', '/certificates'], ['GET', `/certificates/${NOBODY}`], ['GET', `/certificates/${NOBODY}/file`], ['POST', `/certificates/${NOBODY}/link/revoke`],
    ['GET', '/section-drafts'], ['POST', '/section-drafts'], ['POST', '/section-drafts/preview'], ['GET', '/section-drafts/plan'], ['GET', '/section-drafts/assembly'], ['POST', '/section-drafts/assembled'],
    ['GET', `/section-drafts/${NOBODY}`], ['GET', `/section-drafts/${NOBODY}/checks`], ['POST', `/section-drafts/${NOBODY}/checks`], ['GET', `/section-drafts/${NOBODY}/export`],
    ['GET', `/section-drafts/${NOBODY}/approvals`], ['POST', `/section-drafts/${NOBODY}/approvals`], ['GET', `/section-drafts/${NOBODY}/word`],
  ];
  const project = space.path().replace(/\/report-spaces\/.*$/, '');
  return [
    ...inSpace.map(([method, rest]): Route => [method, space.path(rest)]),
    ['GET', `${project}/report-spaces`], ['POST', `${project}/report-spaces`], ['GET', `${project}/layout-profiles`],
    ['GET', `${project}/section-templates`], ['POST', `${project}/section-templates`], ['GET', `${project}/section-templates/${NOBODY}`],
    ['GET', `${project}/section-templates/${NOBODY}/versions`], ['POST', `${project}/section-templates/${NOBODY}/versions`],
  ];
}

/** The routes that only read things which exist. */
export const readable = (routes: Route[]) => routes.filter(([method, path]) => method === 'GET' && !path.includes(NOBODY));
