import { approveCarriersFor, approveSeededRules } from '../../AXI-1762/seeded-rule-approval';
import { requireFixtureGovernance } from './fixture-governance';

/**
 * AXI-3194 (epic AXI-2913 — EC30, D15; @SI-042). The ONE way an AXI-2913 scenario gets the
 * boot-seeded carriers of its operations served: the act passes the D15 gate first
 * (`fixture-governance.ts` — throwaway stack only, tagged `e2e-fixture`), then walks the AXI-1809
 * two-identity review.
 *
 * Found on the first isolated run (2026-12-24): the `delta.*` operations run under the FAMILY
 * carrier `DELTA-01`, which carries no `op:<operationId>` tag (AXI-1766), so the tag lookup refused
 * them ("no boot-seeded carrier tagged op:<id> for delta.difference"). They are served by code.
 */

const FAMILY_CARRIERS: ReadonlyArray<{ prefix: string; code: string }> = [{ prefix: 'delta.', code: 'DELTA-01' }];

export interface CarrierSplit {
  tagged: string[];
  familyCodes: string[];
}

/** Split operations into op-tagged carriers and the family carrier codes the rest run under. */
export function splitCarriers(operationIds: readonly string[]): CarrierSplit {
  const family = (op: string) => FAMILY_CARRIERS.find((f) => op.startsWith(f.prefix));
  return {
    tagged: operationIds.filter((op) => !family(op)),
    familyCodes: [...new Set(operationIds.map(family).filter((f) => f !== undefined).map((f) => f!.code))],
  };
}

/** Serve every carrier the operations need, through the D15 gate. */
export async function serveCarriers(operationIds: readonly string[]): Promise<void> {
  await requireFixtureGovernance(`serve the boot-seeded carriers of ${operationIds.join(', ')} through review`);
  const { tagged, familyCodes } = splitCarriers(operationIds);
  if (tagged.length) await approveCarriersFor(tagged);
  if (familyCodes.length) await approveSeededRules(familyCodes);
}
