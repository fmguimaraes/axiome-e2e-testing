/**
 * AXI-2606 (epic AXI-2598 — requirement (2), FR10, FR37) — `provision` mode: create the client's
 * study from the AXI-2648 preset, with NO binding, mapping or run, so the plan version stays
 * `planTiming: before_data`.
 *
 * REUSES the AXI-2663 reproduction procedure's own steps (`../../AXI-2630/reproduction/
 * procedure.ts`) for everything protocol/plan/variable/finalise does — the same hard-won
 * ADR-002 path (`plan/compile`, question stubs, project-extension variables, live
 * `configVersion`) `reproduce:mag4` already proves green, never a second implementation of it.
 * The ONE thing this module owns is what `reproduce:mag4` does not need: an IDEMPOTENT, NAMED
 * target study (never a per-run random name) and the fail-closed tripwire of `target-world.ts` /
 * `write-guard.ts`. Nothing here ever calls upload, mapping or "Start run".
 */
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { addQuestions, declareVariables, finalisePlan, planQuestions, saveProtocol, type Actors, type Procedure } from '../../AXI-2630/reproduction/procedure';
import { Trace } from '../../AXI-2630/reproduction/trace';
import type { NewModelPreset } from '../../AXI-2630/harness/new-model-preset';
import type { HandoverClient } from './http';
import { armTargetTripwire, connectTargetWorld } from './target-world';
import { noBindNoRun } from './write-guard';
import type { TargetConfig } from './target-config';

export const PRESET_PATH = 'fixtures/handover/mag4-new-model-preset.json';

export interface ProvisionResult {
  ok: boolean;
  created: boolean;
  projectId: string | null;
  sapId: string | null;
  sapVersionId: string | null;
  planTiming: string | null;
  bindingsCount: number | null;
  facts: string[];
  problems: string[];
}

export function loadPreset(repoRoot: string): NewModelPreset {
  return JSON.parse(readFileSync(path.join(repoRoot, PRESET_PATH), 'utf8')) as NewModelPreset;
}

async function createNamedProject(p: Procedure, name: string): Promise<void> {
  const { provisioner, investigator, workspaceId } = p.actors;
  const body = { name, workspaceId, semanticProfileIds: [p.preset.profile.profileId] };
  const created = await provisioner.post('/api/v1/projects', body);
  if (created.status !== 201) throw new Error(`project creation refused (HTTP ${created.status})`);
  p.projectId = String(created.body.id);
  const read = await investigator.get(`/api/v1/projects/${p.projectId}`);
  if (read.status !== 200) throw new Error(`investigator cannot read the new project (HTTP ${read.status})`);
  p.trace.record('1 project', { projectId: p.projectId, name });
}

function emptyProcedure(preset: NewModelPreset, actors: Actors, repoRoot: string): Procedure {
  return {
    actors, trace: new Trace(), preset, repoRoot, token: 'provision',
    projectId: '', sapId: '', sapVersionId: '', revision: 0,
    fieldIdByName: new Map(), questionIdByKey: new Map(), runIdByKey: new Map(),
  };
}

/**
 * ADR-002 removed `SapDataBinding`: a question's data is resolved per question to whichever
 * linked file carries its bound fields (no plan-wide binding object any more). FR37's "zero
 * bindings" is therefore read off the project's own linked-dataset list
 * (`GET /api/v1/projects/:id/datasets`, `projects.controller.ts#getDatasets`) — provisioning
 * must leave it EMPTY, never off a route ADR-002 deleted.
 */
async function readFr37Facts(inv: HandoverClient, projectId: string, sapId: string): Promise<{ planTiming: string | null; bindingsCount: number | null; problems: string[] }> {
  const problems: string[] = [];
  const latest = await inv.get(`/api/v1/projects/${projectId}/saps/${sapId}`);
  if (latest.status !== 200) {
    problems.push(`cannot read the finalised plan back (HTTP ${latest.status})`);
    return { planTiming: null, bindingsCount: null, problems };
  }
  const v = latest.body;
  if (v.status !== 'final') problems.push(`plan status "${v.status}" ≠ final`);
  if (v.version !== 1) problems.push(`plan version ${v.version} ≠ 1`);
  if (v.planTiming !== 'before_data') problems.push(`planTiming "${v.planTiming}" ≠ before_data (FR37)`);
  const datasets = await inv.get(`/api/v1/projects/${projectId}/datasets`);
  const rows = Array.isArray(datasets.body?.data) ? datasets.body.data : Array.isArray(datasets.body) ? datasets.body : null;
  const bindingsCount = rows ? rows.length : null;
  if (bindingsCount !== 0) problems.push(`${bindingsCount ?? `HTTP ${datasets.status}`} dataset(s) already linked — provisioning must leave the study with none (FR37, planTiming before_data)`);
  return { planTiming: v.planTiming ?? null, bindingsCount, problems };
}

export async function provisionStudy(cfg: TargetConfig, repoRoot: string): Promise<ProvisionResult> {
  const facts: string[] = [];
  const problems: string[] = [];
  const world = await connectTargetWorld(cfg);
  facts.push(`target: org ${world.organizationId}, workspace ${world.workspaceId}, study "${cfg.targetStudyName}"`);
  const existing = world.existingProjects.find((p) => p.name === cfg.targetStudyName);
  armTargetTripwire(world, existing?.id ?? null);
  const investigator = noBindNoRun(world.investigator, 'investigator');
  const provisioner = world.provisioner ? noBindNoRun(world.provisioner, 'provisioner') : null;

  if (existing) {
    facts.push(`study already exists (${existing.id}) — provisioning is idempotent, nothing re-created`);
    const saps = await investigator.get(`/api/v1/projects/${existing.id}/saps?limit=10`);
    const sapId = Array.isArray(saps.body?.data) && saps.body.data.length > 0 ? String(saps.body.data[0].id) : null;
    if (!sapId) {
      problems.push('study exists but has no SAP yet — re-run provisioning once a provisioning identity is configured, or finish provisioning by hand');
      return { ok: false, created: false, projectId: existing.id, sapId: null, sapVersionId: null, planTiming: null, bindingsCount: null, facts, problems };
    }
    const fr37 = await readFr37Facts(investigator, existing.id, sapId);
    problems.push(...fr37.problems);
    return { ok: problems.length === 0, created: false, projectId: existing.id, sapId, sapVersionId: null, planTiming: fr37.planTiming, bindingsCount: fr37.bindingsCount, facts, problems };
  }

  if (!provisioner) {
    problems.push('HANDOVER_PROVISIONER_EMAIL/_PASSWORD not configured and the study does not exist yet — an Investigator cannot create a project (AXI-2322)');
    return { ok: false, created: false, projectId: null, sapId: null, sapVersionId: null, planTiming: null, bindingsCount: null, facts, problems };
  }

  const preset = loadPreset(repoRoot);
  const p = emptyProcedure(preset, { investigator, provisioner, workspaceId: world.workspaceId, organizationId: world.organizationId }, repoRoot);
  await createNamedProject(p, cfg.targetStudyName);
  await saveProtocol(p);
  await addQuestions(p);
  await declareVariables(p);
  await planQuestions(p);
  await finalisePlan(p);
  facts.push(...p.trace.steps.map((s) => `${s.step}: ${JSON.stringify(s.facts)}`));
  const fr37 = await readFr37Facts(investigator, p.projectId, p.sapId);
  problems.push(...fr37.problems);
  return {
    ok: problems.length === 0, created: true, projectId: p.projectId, sapId: p.sapId, sapVersionId: p.sapVersionId,
    planTiming: fr37.planTiming, bindingsCount: fr37.bindingsCount, facts, problems,
  };
}
