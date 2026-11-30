import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateMigrationParityGate,
  type TenantMigrationParityReport,
  type TenantMigrationTableParity,
} from '../../tests/AXI-1292/harness/tenant-migration-parity-adapter';

/**
 * UT-TENANT-130510..130517 (epic AXI-1292 — FR22/NFR3, AC10, SI-042). Covers
 * `evaluateMigrationParityGate`, wired to the REAL `axiome-back`
 * `scripts/tenant-migration` engine's report shape (AXI-1303, merged
 * `cb115c0c`) rather than this story's own earlier invented interface. Pure
 * — no database, no fixture beyond the literal JSON shapes below, built
 * field-for-field from `axiome-back/scripts/tenant-migration/parity.ts` and
 * its own `parity.spec.ts` fixture (`UT-ORG-130370..130373`).
 */

function table(over: Partial<TenantMigrationTableParity> = {}): TenantMigrationTableParity {
  return {
    table: 'm',
    sourceCount: 10,
    copied: 5,
    retained: 1,
    platform: 1,
    central: 1,
    quarantined: 2,
    accounted: 10,
    balanced: true,
    ...over,
  };
}

function report(over: Partial<TenantMigrationParityReport> = {}): TenantMigrationParityReport {
  const tables = [table()];
  return {
    balanced: true,
    totals: { sourceCount: 10, copied: 5, retained: 1, platform: 1, central: 1, quarantined: 2, accounted: 10 },
    copiedByTenant: { 'tenant-a': 3, 'tenant-b': 2 },
    quarantinedByReason: { no_scope: 2 },
    unbalancedTables: [],
    tables,
    ...over,
  };
}

test('UT-TENANT-130510: evaluateMigrationParityGate passes a balanced real-shape report with no unbalanced tables', () => {
  const result = evaluateMigrationParityGate(report());
  assert.equal(result.passed, true);
  assert.deepEqual(result.reasons, []);
});

test('UT-TENANT-130511: evaluateMigrationParityGate fails when the engine itself reports balanced=false, even if the totals happen to sum', () => {
  const result = evaluateMigrationParityGate(report({ balanced: false }));
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('balanced=false')));
});

test('UT-TENANT-130512: evaluateMigrationParityGate fails when a table is in unbalancedTables, naming it', () => {
  const result = evaluateMigrationParityGate(
    report({ unbalancedTables: [table({ table: 'n', accounted: 9, balanced: false })] }),
  );
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('n')));
});

test('UT-TENANT-130513: evaluateMigrationParityGate fails when the independently recomputed total disagrees with totals.sourceCount', () => {
  const result = evaluateMigrationParityGate(
    report({ totals: { sourceCount: 11, copied: 5, retained: 1, platform: 1, central: 1, quarantined: 2, accounted: 10 } }),
  );
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('independently recomputed')));
});

test('UT-TENANT-130514: evaluateMigrationParityGate reports dangling_reference-quarantined rows as orphanReasonCounts, never as a failure on its own', () => {
  const result = evaluateMigrationParityGate(
    report({ quarantinedByReason: { no_scope: 1, dangling_reference: 1 } }),
  );
  assert.equal(result.passed, true);
  assert.equal(result.orphanReasonCounts.dangling_reference, 1);
});

test('UT-TENANT-130515: evaluateMigrationParityGate reports zero for dangling_reference when the run quarantined none for that reason', () => {
  const result = evaluateMigrationParityGate(report());
  assert.equal(result.orphanReasonCounts.dangling_reference, 0);
});

test('UT-TENANT-130516: evaluateMigrationParityGate folds copiedByTenant per tenant into the generic accountedTotal (matches the computeParity fixture totals)', () => {
  const result = evaluateMigrationParityGate(report());
  assert.equal(result.accountedTotal, 10);
  assert.equal(result.sourceTotal, 10);
});

test('UT-TENANT-130517: evaluateMigrationParityGate collects every reason at once (unbalanced table AND engine-reported false), never short-circuiting on the first', () => {
  const result = evaluateMigrationParityGate(
    report({ balanced: false, unbalancedTables: [table({ table: 'n', balanced: false })] }),
  );
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((r) => r.includes('balanced=false')));
  assert.ok(result.reasons.some((r) => r.includes('n')));
});
