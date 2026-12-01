/**
 * AXI-2606 (epic AXI-2598 — requirement (3)) — `verify` mode: READ-ONLY checks on the study
 * `provision` created. Never calls `noBindNoRun`'s forbidden writes (it makes no write at all —
 * every call below is a GET), and refuses to run against anything but the explicitly named
 * target (`target-world.ts`).
 */
import { armTargetTripwire, connectTargetWorld } from './target-world';
import type { TargetConfig } from './target-config';

export interface VerifyResult {
  ok: boolean;
  found: boolean;
  projectId: string | null;
  sapId: string | null;
  protocolTitle: string | null;
  questionCount: number | null;
  planTiming: string | null;
  planStatus: string | null;
  bindingsCount: number | null;
  facts: string[];
  problems: string[];
}

export async function verifyStudy(cfg: TargetConfig): Promise<VerifyResult> {
  const facts: string[] = [];
  const problems: string[] = [];
  const world = await connectTargetWorld(cfg);
  facts.push(`target: org ${world.organizationId}, workspace ${world.workspaceId}, study "${cfg.targetStudyName}"`);
  const existing = world.existingProjects.find((p) => p.name === cfg.targetStudyName);
  // Everything else in the workspace stays off-limits for the whole life of this run, whether
  // the target is found or not (EC14).
  armTargetTripwire(world, existing?.id ?? null);
  if (!existing) {
    problems.push(`study "${cfg.targetStudyName}" does not exist in the target workspace — nothing to verify`);
    return { ok: false, found: false, projectId: null, sapId: null, protocolTitle: null, questionCount: null, planTiming: null, planStatus: null, bindingsCount: null, facts, problems };
  }
  const inv = world.investigator;
  const proj = `/api/v1/projects/${existing.id}`;

  // `GET .../study/protocol` returns a `SapProtocolView` (`{record, prefill, lock}`), never a
  // bare record — the title lives at `record.title` (`sap-protocol.contract.ts`).
  const protocol = await inv.get(`${proj}/study/protocol`);
  const protocolTitle = protocol.status === 200 ? (protocol.body?.record?.title ?? null) : null;
  if (protocol.status !== 200) problems.push(`protocol not readable (HTTP ${protocol.status})`);
  else if (!protocolTitle) problems.push('protocol has no saved record (record is null) — provisioning must have saved one');
  facts.push(`protocol: ${protocolTitle ?? 'MISSING'}`);

  const saps = await inv.get(`${proj}/saps?limit=10`);
  const sapRow = Array.isArray(saps.body?.data) && saps.body.data.length > 0 ? saps.body.data[0] : null;
  if (!sapRow) {
    problems.push('no SAP found for the study');
    return { ok: false, found: true, projectId: existing.id, sapId: null, protocolTitle, questionCount: null, planTiming: null, planStatus: null, bindingsCount: null, facts, problems };
  }
  const sapId = String(sapRow.id);
  const latest = await inv.get(`${proj}/saps/${sapId}`);
  const v = latest.status === 200 ? latest.body : null;
  const planStatus = v?.status ?? null;
  const planTiming = v?.planTiming ?? null;
  const questionCount = Array.isArray(v?.plan?.questions) ? v.plan.questions.length : null;
  facts.push(`plan: status ${planStatus ?? 'MISSING'}, version ${v?.version ?? '—'}, planTiming ${planTiming ?? 'MISSING'}, ${questionCount ?? 0} question(s)`);
  if (planStatus !== 'final') problems.push(`plan status "${planStatus}" ≠ final`);
  if (planTiming !== 'before_data') problems.push(`planTiming "${planTiming}" ≠ before_data (FR37)`);

  // ADR-002 removed `SapDataBinding`; FR37's "zero bindings" is read off the project's own
  // linked-dataset list (see `provision.ts#readFr37Facts`'s doc comment).
  const datasets = await inv.get(`${proj}/datasets`);
  const rows = Array.isArray(datasets.body?.data) ? datasets.body.data : Array.isArray(datasets.body) ? datasets.body : null;
  const bindingsCount = rows ? rows.length : null;
  facts.push(`linked datasets: ${bindingsCount ?? `HTTP ${datasets.status}`}`);
  if (bindingsCount !== 0) problems.push(`${bindingsCount ?? datasets.status} dataset(s) linked — a provisioned-only study must have none (FR37)`);

  return { ok: problems.length === 0, found: true, projectId: existing.id, sapId, protocolTitle, questionCount, planTiming, planStatus, bindingsCount, facts, problems };
}
