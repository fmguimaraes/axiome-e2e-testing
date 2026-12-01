/**
 * AXI-2606 (epic AXI-2598 — requirement (3): `verify` mode). READ-ONLY checks on the study
 * `provision` created: present, protocol saved, plan finalised `before_data`, zero data bindings.
 * Never binds data or starts a run — every call is a GET. Fail-closed tripwire: refuses anything
 * other than the explicitly named target (`target-world.ts`).
 */
import { expect, test } from '@playwright/test';
import { verifyStudy } from './harness/verify';
import { buildTargetReport, writeTargetReport } from './harness/target-report';
import { readTargetConfig, type TargetConfig } from './harness/target-config';

test.describe.configure({ timeout: 5 * 60_000 });

test.describe('AXI-2606 handover suite — verify @SI-042 @SI-044', () => {
  test('FR37 AC18 EC14 — verify: the named study is found, final, before_data, zero bindings', async () => {
    const res = readTargetConfig(process.env);
    expect(res.ok, `FR2: verify configuration (env only) — missing ${res.ok ? '' : res.missing.join(', ')}`).toBe(true);
    if (!res.ok) return;
    const cfg: TargetConfig = res.config;
    const startedAt = new Date().toISOString();
    const result = await verifyStudy(cfg);
    const report = await buildTargetReport(
      { mode: 'verify', targetLabel: cfg.targetLabel, startedAt, ok: result.ok, facts: result.facts, problems: result.problems, result: { ...result } },
      cfg.apiBaseUrl,
    );
    const dir = writeTargetReport(cfg.reportRoot, cfg.runDate, report);
    console.log(`[AXI-2606] verify report written to ${dir}`);
    expect(result.found, `study "${cfg.targetStudyName}" exists`).toBe(true);
    expect(result.problems, `verify problems — ${result.problems.join('; ')}`).toEqual([]);
    expect(result.planTiming, 'FR37: planTiming').toBe('before_data');
    expect(result.bindingsCount, 'FR37: zero data bindings').toBe(0);
  });
});
