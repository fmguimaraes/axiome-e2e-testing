import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateCountParityGate,
  canActivateTenant,
  type ParityReport,
} from '../../tests/AXI-1292/harness/count-parity-gate';

/**
 * UT-TENANT-130500..130509 (epic AXI-1292 — FR22/NFR3, AC10, SI-042). Pure
 * unit coverage for `evaluateCountParityGate`/`canActivateTenant`
 * (`tests/AXI-1292/harness/count-parity-gate.ts`) — no database, no fixture.
 * Lives outside `tests/` like every other `harness-unit/**` spec (Playwright's
 * own `*.spec.ts` glob would otherwise try, and fail, to import a `node:test`
 * file). Run via `npm run harness:unit`. See `UT.md` in this directory.
 */

function baseReport(overrides: Partial<ParityReport> = {}): ParityReport {
  return {
    sourceTotal: 100,
    tenantCopies: [
      { tenantId: 't-test-1305-aaa', copiedCount: 60 },
      { tenantId: 't-test-1305-bbb', copiedCount: 30 },
    ],
    quarantineCount: 5,
    platformCount: 5,
    orphanCount: 0,
    ...overrides,
  };
}

test('UT-TENANT-130500: evaluateCountParityGate passes when Σ tenant copies + quarantine + platform equals the source total and there are no orphans', () => {
  const result = evaluateCountParityGate(baseReport());
  assert.equal(result.passed, true);
  assert.equal(result.accountedTotal, 100);
  assert.deepEqual(result.reasons, []);
});

test('UT-TENANT-130501: evaluateCountParityGate fails when the accounted total is short of the source total', () => {
  const result = evaluateCountParityGate(baseReport({ sourceTotal: 101 }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('does not equal source total')));
});

test('UT-TENANT-130502: evaluateCountParityGate fails when the accounted total exceeds the source total', () => {
  const result = evaluateCountParityGate(baseReport({ sourceTotal: 90 }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('does not equal source total')));
});

test('UT-TENANT-130503: evaluateCountParityGate fails on any silently-migrated orphan, even when the arithmetic identity balances', () => {
  // orphanCount is reported/judged independently of the sum identity — a
  // report that balances only by hiding an orphan inside another bucket
  // must not be representable as a pass via this path either.
  const result = evaluateCountParityGate(baseReport({ orphanCount: 1, platformCount: 4 }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('silently migrated as orphans')));
});

test('UT-TENANT-130504: evaluateCountParityGate rejects a negative tenantCopies.copiedCount rather than letting it offset the sum', () => {
  const result = evaluateCountParityGate(
    baseReport({ tenantCopies: [{ tenantId: 't-test-1305-aaa', copiedCount: -1 }], sourceTotal: 9 }),
  );
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('negative copiedCount')));
});

test('UT-TENANT-130505: evaluateCountParityGate rejects a negative quarantineCount', () => {
  const result = evaluateCountParityGate(baseReport({ quarantineCount: -1 }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('quarantineCount is negative')));
});

test('UT-TENANT-130506: evaluateCountParityGate rejects a negative platformCount', () => {
  const result = evaluateCountParityGate(baseReport({ platformCount: -1 }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('platformCount is negative')));
});

test('UT-TENANT-130507: evaluateCountParityGate rejects a negative sourceTotal', () => {
  const result = evaluateCountParityGate(baseReport({ sourceTotal: -1 }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('sourceTotal is negative')));
});

test('UT-TENANT-130508: evaluateCountParityGate handles zero tenants (platform/quarantine-only migration) without dividing by anything', () => {
  const result = evaluateCountParityGate(
    baseReport({ tenantCopies: [], sourceTotal: 10, quarantineCount: 5, platformCount: 5 }),
  );
  assert.equal(result.passed, true);
  assert.equal(result.accountedTotal, 10);
});

test('UT-TENANT-130509: canActivateTenant mirrors the gate result (FR22 — a tenant activates only when the gate passed)', () => {
  const passing = evaluateCountParityGate(baseReport());
  const failing = evaluateCountParityGate(baseReport({ orphanCount: 1 }));
  assert.equal(canActivateTenant(passing), true);
  assert.equal(canActivateTenant(failing), false);
});
