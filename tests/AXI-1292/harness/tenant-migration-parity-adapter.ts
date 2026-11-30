/**
 * AXI-1305 Part B (epic AXI-1292 — FR22, NFR3, AC10) — wires the count-parity
 * gate to the REAL migration engine's report shape.
 *
 * AXI-1303 (the migration engine) merged to `axiome-back` main (`cb115c0c`)
 * before this story's own `ParityReport` interface (`count-parity-gate.ts`)
 * had a real producer to match against. Per the lead's instruction, this
 * adapter reads the real shape from `axiome-back/scripts/tenant-migration/
 * {parity,report}.ts` and judges it directly, rather than lossily squeezing
 * it through this story's own earlier, invented interface.
 *
 * `TenantMigrationParityReport`/`TenantMigrationTableParity` below are a
 * STRUCTURAL MIRROR of `axiome-back`'s `ParityReport`/`TableParity`
 * (`scripts/tenant-migration/parity.ts`) — the same cross-repo "mirror the
 * JSON shape, document the source of truth" pattern this repo already uses
 * for `GuidedTemplate`/`GuidedMethod` mirroring axiome-knowledge's schema
 * (axiome-back's `libs/contracts/src/guided-analysis/template-provenance.ts`).
 * There is no shared TS package between the two repos to import from
 * instead; if the two shapes ever drift, the fixtures in this file's sibling
 * spec (`harness-unit/AXI-1305/tenant-migration-parity-adapter.spec.ts`) are
 * built from literal field names and a type error here is the drift alarm.
 *
 * What this judges, independently of the engine's own `balanced` flag
 * (verification means not just trusting the producer):
 *  - the IDENTITY FR22 states: source count = Σ copied + retained + platform
 *    + central + quarantined, recomputed from the totals this report
 *    carries, not read off `report.balanced` alone;
 *  - every individual table the engine itself flagged `unbalanced`;
 *  - `report.balanced` itself, as a THIRD independent signal — a report
 *    that disagrees with its own totals is refused even if the arithmetic
 *    above happens to balance (a report that lies about one field while the
 *    rest sums correctly is not "verified").
 *
 * "Zero silently migrated orphans" (FR22) is NOT the same question as "zero
 * quarantined-for-a-dangling-reference rows" — a dangling-reference row that
 * gets QUARANTINED is the orphan case working correctly (FR16): it was never
 * migrated. An orphan becomes "silently migrated" only if it slips past
 * quarantine into a `copied` bucket uncounted — which is exactly what an
 * identity mismatch (accounted ≠ source) would expose. `orphanReasonCounts`
 * is therefore reported for visibility (so a reviewer can see how many
 * dangling-reference rows this run caught), never read as a pass/fail signal
 * on its own.
 */
import { evaluateCountParityGate, type ParityGateResult } from './count-parity-gate';

export interface TenantMigrationParityTotals {
  sourceCount: number;
  copied: number;
  retained: number;
  platform: number;
  central: number;
  quarantined: number;
  accounted: number;
}

export interface TenantMigrationTableParity {
  table: string;
  sourceCount: number;
  copied: number;
  retained: number;
  platform: number;
  central: number;
  quarantined: number;
  accounted: number;
  balanced: boolean;
}

export interface TenantMigrationParityReport {
  balanced: boolean;
  totals: TenantMigrationParityTotals;
  copiedByTenant: Record<string, number>;
  quarantinedByReason: Record<string, number>;
  unbalancedTables: TenantMigrationTableParity[];
  tables: TenantMigrationTableParity[];
}

/**
 * Quarantine reasons (`scripts/tenant-migration/classify.ts`'s
 * `QuarantineReason`) that mean "this row's parent is gone" — FR16's orphan
 * case. Reported, never a failure on its own (see module header).
 */
export const ORPHAN_QUARANTINE_REASONS = ['dangling_reference'] as const;

export interface MigrationParityGateResult extends ParityGateResult {
  /** Per-reason counts for visibility; `dangling_reference` is the FR16 orphan case. */
  orphanReasonCounts: Record<string, number>;
}

function sumAccounted(totals: TenantMigrationParityTotals): number {
  return totals.copied + totals.retained + totals.platform + totals.central + totals.quarantined;
}

/**
 * Judges the real engine's dry-run report. Pure — the report is a plain JSON
 * value already written to disk by `tenant-migration/cli.ts dry-run`.
 */
export function evaluateMigrationParityGate(report: TenantMigrationParityReport): MigrationParityGateResult {
  const reasons: string[] = [];
  const independentlyAccounted = sumAccounted(report.totals);

  if (independentlyAccounted !== report.totals.sourceCount) {
    reasons.push(
      `independently recomputed accounted total ${independentlyAccounted} does not equal source total ${report.totals.sourceCount}`,
    );
  }
  if (report.unbalancedTables.length > 0) {
    reasons.push(
      `${report.unbalancedTables.length} table(s) the engine itself flagged unbalanced: ` +
        report.unbalancedTables.map((t) => t.table).join(', '),
    );
  }
  if (!report.balanced) {
    reasons.push('the migration engine itself reported balanced=false');
  }

  const orphanReasonCounts: Record<string, number> = {};
  for (const reason of ORPHAN_QUARANTINE_REASONS) {
    orphanReasonCounts[reason] = report.quarantinedByReason[reason] ?? 0;
  }

  // Delegate to the generic gate for a byte-identical pass/fail shape (same
  // `accountedTotal`/`sourceTotal`/`reasons` contract every caller already
  // reads), feeding it the already-independently-verified totals rather than
  // re-deriving a second, parallel pass/fail decision.
  const generic = evaluateCountParityGate({
    sourceTotal: report.totals.sourceCount,
    tenantCopies: Object.entries(report.copiedByTenant).map(([tenantId, copiedCount]) => ({ tenantId, copiedCount })),
    quarantineCount: report.totals.quarantined,
    platformCount: report.totals.retained + report.totals.platform + report.totals.central,
    orphanCount: 0, // orphans are reported via orphanReasonCounts, never folded into this generic field (see header)
  });

  return {
    passed: generic.passed && reasons.length === 0,
    sourceTotal: generic.sourceTotal,
    accountedTotal: generic.accountedTotal,
    orphanCount: generic.orphanCount,
    reasons: [...generic.reasons, ...reasons],
    orphanReasonCounts,
  };
}
