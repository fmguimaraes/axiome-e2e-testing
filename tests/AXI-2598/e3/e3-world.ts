import { expect, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { apiUrl } from '../../../config/env';
import { adminApiContext } from '../../AXI-1236/rules-fixtures';

/**
 * AXI-2609 / AXI-2610 (epic AXI-2600 — E3 "What else can your data answer?"; FR50–FR60) — the
 * self-provisioned world the E3 specs share. Same minimal declared plan as AXI-2647 (one T2
 * question, KW+Dunn of `pct` across `group`, over the MAG4 T1_LONG fixture's platform-only fields),
 * in a NEW project per run inside the named workspace (`HANDOVER_WORKSPACE_ID`, AXI-2598 FR32).
 *
 * Identities (D40 / FR58: the right is NEVER granted by migration, so the spec grants it itself):
 *   - the SYSTEM admin (`ROLES` `admin`, E2E_TEST_EMAIL/_PASSWORD — `POST /roles` is system-admin
 *     only) — creates (and deletes) the one throwaway role, nothing else.
 *   - `admin` (HANDOVER_PROVISIONER_EMAIL/_PASSWORD, required — a workspace admin member) —
 *     provisioning only: project, the throwaway users, the editor-rank `normalize`, the switch.
 *   - `explorer` — a throwaway user holding a throwaway WORKSPACE role = the Investigator role's
 *     own permissions + `sap:suggested_questions`; does every Investigator step.
 *   - `plain` — a throwaway user holding the stock Investigator role (no suggestions right).
 * Throwaway users and the role are synthetic and local to the run; no credential is committed.
 */

export const WS = process.env.HANDOVER_WORKSPACE_ID ?? '';
const ADMIN_EMAIL = process.env.HANDOVER_PROVISIONER_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.HANDOVER_PROVISIONER_PASSWORD ?? '';
const PROFILE_ID = 'immune_mediated_microbiota';
const INVESTIGATOR_ROLE_ID = '00000000-0000-0000-0000-000000000105';
const FIXTURE_CSV = path.resolve(process.cwd(), 'fixtures/handover/final_tableau1_long_synthetic.csv');

export interface Session {
  api: APIRequestContext;
  userId: string;
  accessToken: string;
  refreshToken: string;
}

export interface E3Plan {
  projectId: string;
  sapId: string;
  sapVersionId: string;
  questionId: string;
  datasetId: string;
}

export interface E3World {
  admin: Session;
  explorer: Session;
  plain: Session;
  orgId: string;
  roleId: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function login(anon: APIRequestContext, email: string, password: string): Promise<Session> {
  const res = await anon.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email}: ${res.status()}`).toBeTruthy();
  const { accessToken, refreshToken } = await res.json();
  const api = await apiRequest.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': WS },
  });
  const me = await (await api.get(apiUrl('/api/v1/auth/me'))).json();
  return { api, userId: me.id, accessToken, refreshToken };
}

async function member(
  anon: APIRequestContext,
  admin: Session,
  orgId: string,
  label: string,
  roleId: string,
): Promise<Session> {
  const email = `axi2600-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@axiomebio.local`;
  const password = `Axi2600!${randomBytes(12).toString('hex')}`;
  const create = await admin.api.post(apiUrl('/api/v1/users'), {
    data: { email, password, firstName: 'AXI-2600', lastName: label, organizationId: orgId },
  });
  expect(create.status(), `create ${label}: ${await create.text()}`).toBe(201);
  const userId = (await create.json()).id;
  const add = await admin.api.post(apiUrl(`/api/v1/workspaces/${WS}/members`), {
    data: { userId, organizationId: orgId, roleId },
  });
  expect(add.status(), `add ${label}: ${await add.text()}`).toBe(201);
  return login(anon, email, password);
}

/** The world: admin, a throwaway role = Investigator + `sap:suggested_questions`, two members. */
export async function createE3World(): Promise<E3World> {
  const anon = await apiRequest.newContext();
  expect(ADMIN_EMAIL && ADMIN_PASSWORD, 'HANDOVER_PROVISIONER_EMAIL/_PASSWORD must be set').toBeTruthy();
  const admin = await login(anon, ADMIN_EMAIL, ADMIN_PASSWORD);
  const workspace = await (await admin.api.get(apiUrl(`/api/v1/workspaces/${WS}`))).json();
  const orgId = workspace.ownerOrganizationId as string;
  const system = await adminApiContext();
  const investigatorRole = await system.get(apiUrl(`/api/v1/roles/${INVESTIGATOR_ROLE_ID}`));
  expect(investigatorRole.ok(), `read Investigator role: ${await investigatorRole.text()}`).toBeTruthy();
  const base: string[] = (await investigatorRole.json()).permissions ?? [];
  expect(base, 'the stock Investigator role already holds the right — no grant to test').not.toContain(
    'sap:suggested_questions',
  );
  const role = await system.post(apiUrl('/api/v1/roles'), {
    data: {
      name: `E2E AXI-2600 explorer ${Date.now()}`,
      scope: 'WORKSPACE',
      permissions: [...base, 'sap:suggested_questions'],
    },
  });
  expect(role.status(), `create role: ${await role.text()}`).toBe(201);
  const roleId = (await role.json()).id as string;
  await system.dispose();
  const explorer = await member(anon, admin, orgId, 'explorer', roleId);
  const plain = await member(anon, admin, orgId, 'plain', INVESTIGATOR_ROLE_ID);
  await anon.dispose();
  return { admin, explorer, plain, orgId, roleId };
}

export async function disposeE3World(world: E3World | undefined): Promise<void> {
  if (!world) return;
  // The throwaway role goes with the run (its members keep nothing once it is gone).
  await world.admin.api.delete(apiUrl(`/api/v1/workspaces/${WS}/members/${world.explorer.userId}`)).catch(() => undefined);
  const system = await adminApiContext();
  await system.delete(apiUrl(`/api/v1/roles/${world.roleId}`)).catch(() => undefined);
  await system.dispose();
  await world.explorer.api.dispose();
  await world.plain.api.dispose();
  await world.admin.api.dispose();
}

/**
 * Sign a browser page in as an API session (AXI-2647 `signInBrowser` pattern), with `projectId`
 * as the active project: the Investigator surface's Study page shows its LANDED project (the
 * stored active one), not the URL's — the team surface reads the URL.
 */
export async function signInBrowser(page: Page, session: Session, orgId: string, projectId?: string): Promise<void> {
  await page.addInitScript(
    ([access, refresh, org, ws, project]) => {
      localStorage.setItem('access_token', access);
      localStorage.setItem('refresh_token', refresh);
      localStorage.setItem('axiome-top-org', org);
      localStorage.setItem('axiome-active-workspace', ws);
      if (project) localStorage.setItem('axiome-active-project', project);
    },
    [session.accessToken, session.refreshToken, orgId, WS, projectId ?? ''] as const,
  );
}

/** A new project (admin-created, as AXI-2647) with the profile linked, the plan finalised. */
export async function provisionPlan(world: E3World, label: string): Promise<Omit<E3Plan, 'datasetId'>> {
  const { admin, explorer } = world;
  const created = await admin.api.post(apiUrl('/api/v1/projects'), {
    data: { name: `E2E AXI-2600 ${label} ${Date.now()}`, workspaceId: WS, semanticProfileIds: [PROFILE_ID] },
  });
  expect(created.status(), await created.text()).toBe(201);
  const projectId = (await created.json()).id as string;
  const inv = explorer.api;

  const protocol = await inv.put(apiUrl(`/api/v1/projects/${projectId}/study/protocol`), {
    data: { title: `AXI-2600 ${label}`, objective: 'E3 post-run candidates', studyPopulation: 'MAG4 cohort', text: 'rehearsal' },
  });
  expect(protocol.status(), await protocol.text()).toBe(200);

  const contract = await (await inv.get(apiUrl(`/api/v1/projects/${projectId}/semantic-contract`))).json();
  const configVersion = contract.profile.configVersion as string;
  const draft0 = await (
    await inv.post(apiUrl(`/api/v1/projects/${projectId}/saps/draft`), { data: { planSchemaVersion: 2 } })
  ).json();
  const sapId = draft0.sapId as string;

  const specRes = await inv.put(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/draft`), {
    data: {
      basedOnRevision: draft0.revision,
      title: `AXI-2600 ${label} plan`,
      studyPopulation: 'MAG4 cohort',
      dataSpecification: {
        fields: [
          { name: 'group', label: 'Group', semanticRole: 'grouping_three_plus_levels', levels: ['HD', 'IgG4-RD', 'SD'], required: false, canonicalField: 'disease_group', profilePin: configVersion },
          { name: 'reference', label: 'Reference', semanticRole: 'grouping_three_plus_levels', levels: ['ENT 059', 'CER 229', 'CER 215 et 234'], required: false, canonicalField: 'reference_microbiota', profilePin: configVersion },
          { name: 'pct', label: 'Pct', semanticRole: 'continuous', required: false, canonicalField: 'coating_pct', profilePin: configVersion },
        ],
      },
    },
  });
  expect(specRes.status(), await specRes.text()).toBe(200);
  const spec = await specRes.json();
  const byName = new Map<string, string>(spec.plan.dataSpecification.fields.map((f: any) => [f.name, f.fieldId]));

  const qRes = await inv.post(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/draft/questions`), {
    data: {
      basedOnRevision: spec.revision,
      analysisDatasetId: null,
      question: {
        text: 'Does the IgG4 anti-microbiota coating differ between HD, IgG4-RD and SD?',
        role: 'primary',
        estimand: { population: 'MAG4 cohort', variable: 'coating pct', intercurrentEvents: 'none', populationSummary: 'KW+Dunn', treatmentComparison: 'HD vs IgG4-RD vs SD' },
        template: { templateId: 'T2', templateVersion: '0.3' },
        bindings: [{ slot: 'groupingColumn', field: byName.get('group') }, { slot: 'outcome', field: byName.get('pct') }],
        parameters: { alpha: 0.05, sidedness: 'two_sided', groups: ['HD', 'IgG4-RD', 'SD'] },
        decisionCriterion: { kind: 'p_at_or_below_alpha' },
        sensitivityAnalyses: [],
      },
    },
  });
  expect(qRes.status(), await qRes.text()).toBe(201);
  const qBody = await qRes.json();

  const fin = await inv.post(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/draft/finalise`), {
    data: { basedOnRevision: qBody.revision, basedOnVersion: null },
  });
  expect(fin.status(), await fin.text()).toBe(201);
  const finBody = await fin.json();
  expect(finBody.status).toBe('final');
  return { projectId, sapId, sapVersionId: finBody.sapVersionId, questionId: qBody.addedQuestionId };
}

/** Upload (content-salted per run), link, wait for ingestion, normalize, wait for resolution. */
export async function uploadAndResolve(world: E3World, plan: Omit<E3Plan, 'datasetId'>): Promise<string> {
  const inv = world.explorer.api;
  const runToken = `axi2600_run_${Date.now()}`;
  const init = await inv.post(apiUrl(`/api/v1/workspaces/${WS}/datasets`), {
    data: { organizationId: world.orgId, originalFilename: `axi2600-${Date.now()}-t1-long.csv`, contentType: 'text/csv' },
  });
  expect(init.status(), await init.text()).toBe(201);
  const initBody = await init.json();
  const datasetId = initBody.dataset.id as string;
  const lines = readFileSync(FIXTURE_CSV, 'utf8').replace(/\n$/, '').split('\n');
  const salted = Buffer.from(`${lines.map((l, i) => `${l},${i === 0 ? 'axi2600_run' : runToken}`).join('\n')}\n`, 'utf8');
  const put = await fetch(String(initBody.presignedUrl), { method: 'PUT', headers: { 'content-type': 'text/csv' }, body: salted });
  expect(put.ok, `presigned PUT -> ${put.status}`).toBeTruthy();
  const fin = await inv.patch(apiUrl(`/api/v1/workspaces/${WS}/datasets/${datasetId}/finalize`));
  expect(fin.status(), await fin.text()).toBe(200);
  const link = await inv.post(apiUrl(`/api/v1/projects/${plan.projectId}/datasets`), { data: { datasetId } });
  expect(link.status(), await link.text()).toBe(201);

  let ready = false;
  for (let i = 0; i < 30 && !ready; i++) {
    const ds = await (await inv.get(apiUrl(`/api/v1/workspaces/${WS}/datasets/${datasetId}`))).json();
    ready = ds.latestIngestion?.status === 'ready';
    if (!ready) await sleep(1500);
  }
  expect(ready, 'dataset ingestion never reached ready').toBeTruthy();

  for (let i = 0; i < 20; i++) {
    const normalize = await world.admin.api.post(apiUrl(`/api/v1/semantic-profiles/projects/${plan.projectId}/normalize`));
    expect(normalize.status(), await normalize.text()).toBe(200);
    const body = await normalize.json();
    if ((body.totals?.filled ?? 0) + (body.totals?.created ?? 0) > 0) break;
    await sleep(2000);
  }
  let resolved = false;
  let last: unknown = null;
  for (let i = 0; i < 20 && !resolved; i++) {
    last = await (await inv.get(apiUrl(`/api/v1/projects/${plan.projectId}/saps/${plan.sapId}/versions/${plan.sapVersionId}/question-data`))).json();
    resolved = (last as any).questions?.[0]?.resolution?.kind === 'resolved';
    if (!resolved) await sleep(1500);
  }
  expect(resolved, `question-data never resolved: ${JSON.stringify(last)}`).toBeTruthy();
  return datasetId;
}

/** Launch every question of the version and wait for every verdict to read `finished`. */
export async function launchAndFinish(world: E3World, plan: E3Plan): Promise<void> {
  const inv = world.explorer.api;
  const base = `/api/v1/projects/${plan.projectId}/saps/${plan.sapId}/versions/${plan.sapVersionId}`;
  const launch = await inv.post(apiUrl(`${base}/questions/${plan.questionId}/launch`), { data: {} });
  expect(launch.status(), await launch.text()).toBe(201);
  let state: string | undefined;
  for (let i = 0; i < 60 && state !== 'finished'; i++) {
    const v = await (await inv.get(apiUrl(`${base}/verdicts`))).json();
    state = v.questions?.[0]?.state;
    if (state !== 'finished') await sleep(1500);
  }
  expect(state, 'question never reached "finished"').toBe('finished');
}

export function suggestionsPath(plan: Pick<E3Plan, 'projectId' | 'sapId' | 'sapVersionId'>): string {
  return `/api/v1/projects/${plan.projectId}/saps/${plan.sapId}/versions/${plan.sapVersionId}/suggestions`;
}

/** Read the workspace switch, flip it, and hand back a restore. */
export async function setPlanSuggestionsSwitch(admin: Session, enabled: boolean): Promise<() => Promise<void>> {
  const before = await (await admin.api.get(apiUrl(`/api/v1/workspaces/${WS}/policies`))).json();
  const previous = before.suggestedQuestionsInPlanEnabled ?? true;
  const patch = await admin.api.patch(apiUrl(`/api/v1/workspaces/${WS}/policies`), {
    data: { suggestedQuestionsInPlanEnabled: enabled },
  });
  expect(patch.ok(), `patch policy: ${await patch.text()}`).toBeTruthy();
  return async () => {
    await admin.api.patch(apiUrl(`/api/v1/workspaces/${WS}/policies`), {
      data: { suggestedQuestionsInPlanEnabled: previous },
    });
  };
}
