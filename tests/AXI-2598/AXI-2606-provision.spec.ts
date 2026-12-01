/**
 * AXI-2606 (epic AXI-2598 — requirement (2): `provision` mode). Creates the client's study from
 * the AXI-2648 preset with zero binding, mapping or run (FR37, `planTiming: before_data`).
 * Idempotent: a second run against the same `HANDOVER_TARGET_STUDY_NAME` verifies instead of
 * re-creating. Fail-closed tripwire: refuses anything other than the explicitly named target
 * (`target-world.ts`), and structurally cannot bind data or start a run (`write-guard.ts`).
 *
 * Configuration is env only (FR2) — see `harness/target-config.ts`. No trace/video/screenshot,
 * no LLM call, no token in any output (NFR4, NFR5).
 */
import { expect, test } from '@playwright/test';
import { provisionStudy } from './harness/provision';
import { buildTargetReport, writeTargetReport } from './harness/target-report';
import { readTargetConfig, type TargetConfig } from './harness/target-config';

test.describe.configure({ timeout: 10 * 60_000 });

test.describe('AXI-2606 handover suite — provision @SI-042 @SI-044', () => {
  test('FR37 AC18 EC14 — provision: the named study exists before data, with zero bindings', async () => {
    const res = readTargetConfig(process.env);
    expect(res.ok, `FR2: provision configuration (env only) — missing ${res.ok ? '' : res.missing.join(', ')}`).toBe(true);
    if (!res.ok) return;
    const cfg: TargetConfig = res.config;
    const startedAt = new Date().toISOString();
    const result = await provisionStudy(cfg, process.cwd());
    const report = await buildTargetReport(
      { mode: 'provision', targetLabel: cfg.targetLabel, startedAt, ok: result.ok, facts: result.facts, problems: result.problems, result: { ...result } },
      cfg.apiBaseUrl,
    );
    const dir = writeTargetReport(cfg.reportRoot, cfg.runDate, report);
    console.log(`[AXI-2606] provision report written to ${dir}`);
    expect(result.problems, `FR37: provisioning problems — ${result.problems.join('; ')}`).toEqual([]);
    expect(result.projectId, 'a project id is recorded').not.toBeNull();
    expect(result.planTiming, 'FR37: planTiming').toBe('before_data');
    expect(result.bindingsCount, 'FR37: zero data bindings before data').toBe(0);
  });
});
