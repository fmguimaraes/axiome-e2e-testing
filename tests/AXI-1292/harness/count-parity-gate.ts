/**
 * AXI-1305 (epic AXI-1292, Wave 2) — count-parity gate (FR22, NFR3, AC10).
 *
 * Pure function over a caller-supplied `ParityReport`. It takes no database,
 * no file, no clock and no randomness — the migration engine (AXI-1303, not
 * merged yet) will be the thing that PRODUCES the report; this story only
 * defines the shape and the gate function that judges it, so Part B can wire
 * the real engine's report straight into `evaluateCountParityGate` with no
 * further change here.
 *
 * Invariant (owner brief): sources total = Σ tenant copies + quarantine +
 * platform. Any shortfall or surplus against that identity is either a lost
 * row or a silently-migrated orphan, and FR22 requires BOTH "row/object count
 * parity" AND "zero silently migrated orphans" before a tenant may be marked
 * `active` — `orphanCount` is therefore reported and gated separately from
 * the arithmetic identity, so a report that balances by miscounting an
 * orphan as a tenant copy cannot pass silently.
 */

export interface TenantCopyCount {
  /** The tenant's registry id, e.g. `t-test-1305-ab12cd`. */
  tenantId: string;
  /** Rows/objects copied into that tenant's own database/bucket. */
  copiedCount: number;
}

export interface ParityReport {
  /** Total rows/objects read from the source (the shared pre-migration store). */
  sourceTotal: number;
  /** Per-tenant copy counts for every tenant this report covers. */
  tenantCopies: TenantCopyCount[];
  /** Rows quarantined per FR16 (nullable-scope / orphan-parent triage) — kept, not dropped. */
  quarantineCount: number;
  /** Rows kept centrally as genuinely-global platform data (EC4). */
  platformCount: number;
  /**
   * Rows the migration engine could not attribute to any tenant, quarantine
   * or platform bucket — a silently-migrated orphan. MUST be 0 to pass,
   * independently of whether the arithmetic identity happens to balance.
   */
  orphanCount: number;
}

export interface ParityGateResult {
  passed: boolean;
  sourceTotal: number;
  accountedTotal: number;
  orphanCount: number;
  reasons: string[];
}

function negativeCountReasons(report: ParityReport): string[] {
  const reasons: string[] = [];
  if (report.sourceTotal < 0) reasons.push('sourceTotal is negative');
  if (report.quarantineCount < 0) reasons.push('quarantineCount is negative');
  if (report.platformCount < 0) reasons.push('platformCount is negative');
  if (report.orphanCount < 0) reasons.push('orphanCount is negative');
  for (const tenant of report.tenantCopies) {
    if (tenant.copiedCount < 0) {
      reasons.push(`tenant ${tenant.tenantId} reported a negative copiedCount`);
    }
  }
  return reasons;
}

function tenantCopyTotal(report: ParityReport): number {
  return report.tenantCopies.reduce((sum, tenant) => sum + tenant.copiedCount, 0);
}

/**
 * Judges a `ParityReport` against FR22/NFR3. Pure: same input, same output,
 * every time — no I/O, so it is testable with zero fixtures and callable
 * unchanged from the real engine's output once AXI-1303 lands (Part B).
 */
export function evaluateCountParityGate(report: ParityReport): ParityGateResult {
  const reasons = negativeCountReasons(report);
  const accountedTotal = tenantCopyTotal(report) + report.quarantineCount + report.platformCount;

  if (report.orphanCount > 0) {
    reasons.push(`${report.orphanCount} row(s)/object(s) were silently migrated as orphans`);
  }
  if (reasons.length === 0 && accountedTotal !== report.sourceTotal) {
    reasons.push(
      `accounted total ${accountedTotal} does not equal source total ${report.sourceTotal} ` +
        `(Σ tenant copies + quarantine + platform must equal the source)`,
    );
  }

  return {
    passed: reasons.length === 0,
    sourceTotal: report.sourceTotal,
    accountedTotal,
    orphanCount: report.orphanCount,
    reasons,
  };
}

/**
 * FR22's activation rule: a tenant may be marked `active` only when the gate
 * over the report covering it has passed. Kept as a tiny named predicate
 * (rather than inlining `gate.passed` at every call site) so the activation
 * decision has one place to change if a future story adds a second condition.
 */
export function canActivateTenant(gate: ParityGateResult): boolean {
  return gate.passed;
}
