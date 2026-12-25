import { test, request as apiRequest } from '@playwright/test';
import { API_BASE_URL, apiUrl } from '../../../config/env';
import { SEED_APPROVAL_OPT_IN } from '../../AXI-1762/seeded-rule-approval';

/**
 * AXI-3194 (epic AXI-2913 — EC30, FR130, decision D15; @SI-042). The ONE place the acceptance
 * suite decides whether it may perform a governance act on a fixture: publish a fixture rule,
 * approve a fixture signal, or serve a boot-seeded carrier through review (proposer ≠ approver,
 * neither Claude — the AXI-1809 two-identity walk).
 *
 * D15 (`Rule-Gaps/decisions.md`) is OPEN, so EC30 applies: every scenario that needs an owner act
 * is skipped (`fixme`) with a `BLOCKED on D15` line naming the act, and nothing is written. The
 * lead recommendation ("yes, on the isolated throwaway stack only") is built and waits behind one
 * value, `D15_RULING` below:
 *   - 'pending' / 'no' → the act is refused and the scenario skipped;
 *   - 'yes'            → the act is performed, on the throwaway stack only.
 *
 * The throwaway proof needs ALL three, so a mis-set variable alone can never unlock an act
 * against a shared or demo database:
 *   1. `AXI2913_THROWAWAY_STACK` names the throwaway compose project (`axi2913acc`, set only by
 *      `stacks/axi2913-acceptance/docker-compose.yml`);
 *   2. the gateway origin is not a protected one (the demo / validation / local-up gateways);
 *   3. the throwaway-only bootstrap identity logs in on that gateway (it exists on no other DB).
 *
 * Every allowed act is recorded on the test as an `e2e-fixture` annotation; the run report lists
 * them (D15: "tag every such act e2e-fixture in the report").
 */

export type D15Ruling = 'pending' | 'yes' | 'no';

/** OWNER RULING D15 — change this one value when the owner rules. */
export const D15_RULING: D15Ruling = 'pending';

export const THROWAWAY_PROJECT = 'axi2913acc';
export const THROWAWAY_ENV = 'AXI2913_THROWAWAY_STACK';
export const THROWAWAY_ADMIN_EMAIL = 'acceptance-admin@axi2913acc.throwaway.invalid';
export const FIXTURE_ACT_ANNOTATION = 'e2e-fixture';

/** Gateways that serve the owner's data or a shared validation stack — never a throwaway. */
const PROTECTED_PORTS = new Set(['3000', '3001', '']);
const PROTECTED_HOSTS = /^(axiome-demo-backend|axiome-w5val-backend|.*\.axiomebio\.com|.*axiome\.ai)$/i;

export interface GovernanceInput {
  ruling: D15Ruling;
  throwawayEnv: string | undefined;
  apiBase: string;
  identityProven: boolean;
}

export type GovernanceDecision = { allowed: true } | { allowed: false; blocked: string };

/** True when the gateway origin is one the suite must never govern on. */
export function isProtectedGateway(apiBase: string): boolean {
  let url: URL;
  try {
    url = new URL(apiBase);
  } catch {
    return true;
  }
  if (PROTECTED_HOSTS.test(url.hostname)) return true;
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return local && PROTECTED_PORTS.has(url.port);
}

/** The pure decision (unit-tested in harness-unit/AXI-3194). `act` names the owner act. */
export function decideFixtureGovernance(input: GovernanceInput, act: string): GovernanceDecision {
  if (input.ruling !== 'yes') {
    const state = input.ruling === 'no' ? 'owner ruled no' : 'owner ruling pending';
    return { allowed: false, blocked: `BLOCKED on D15 (${state}): the owner must ${act}` };
  }
  const refusal = throwawayRefusal(input);
  return refusal ? { allowed: false, blocked: `BLOCKED on D15: ${act} — ${refusal}, the owner performs it` } : { allowed: true };
}

/** Why this is NOT the throwaway stack, or `undefined` when all three proofs hold. */
export function throwawayRefusal(input: Omit<GovernanceInput, 'ruling'>): string | undefined {
  if (input.throwawayEnv !== THROWAWAY_PROJECT) return `not the throwaway stack (${THROWAWAY_ENV} unset)`;
  if (isProtectedGateway(input.apiBase)) return `${input.apiBase} is a protected gateway, never a throwaway`;
  if (!input.identityProven) return `the throwaway-only identity does not log in on ${input.apiBase}`;
  return undefined;
}

let identityProof: Promise<boolean> | undefined;

/** Whether the throwaway-only bootstrap identity logs in on this gateway (cached per worker). */
async function throwawayIdentityProven(): Promise<boolean> {
  identityProof ??= (async () => {
    const password = process.env.E2E_ADMIN_PASSWORD ?? '';
    const ctx = await apiRequest.newContext();
    try {
      const res = await ctx.post(apiUrl('/api/v1/auth/login'), { data: { email: THROWAWAY_ADMIN_EMAIL, password } });
      return res.ok();
    } finally {
      await ctx.dispose();
    }
  })();
  return identityProof;
}

/** The three proofs. The login is only ever attempted once the first two hold. */
async function stackProof(): Promise<Omit<GovernanceInput, 'ruling'>> {
  const proof = { throwawayEnv: process.env[THROWAWAY_ENV], apiBase: API_BASE_URL, identityProven: true };
  if (throwawayRefusal(proof)) return { ...proof, identityProven: false };
  return { ...proof, identityProven: await throwawayIdentityProven() };
}

/** Why the CURRENT target is not the throwaway stack; `undefined` when all three proofs hold. */
export async function throwawayStackRefusal(): Promise<string | undefined> {
  return throwawayRefusal(await stackProof());
}

/** For a spec that WRITES but performs no owner act: skipped anywhere but on the throwaway stack. */
export async function requireThrowawayStack(what: string): Promise<void> {
  const refusal = await throwawayStackRefusal();
  test.skip(refusal !== undefined, `${what} runs on the isolated acceptance stack only — ${refusal}`);
}

/**
 * Gate one governance act. Allowed → records an `e2e-fixture` annotation and returns. Refused →
 * marks the CURRENT test (or, from a hook, the group) `fixme` with its `BLOCKED on` line (EC30);
 * nothing is written. Call it before the first write of the act.
 */
export async function requireFixtureGovernance(act: string): Promise<void> {
  const decision = decideFixtureGovernance({ ruling: D15_RULING, ...(await stackProof()) }, act);
  if (!decision.allowed) {
    test.fixme(true, decision.blocked);
    return;
  }
  process.env[SEED_APPROVAL_OPT_IN] = '1'; // set nowhere else: the approval helper stays shut until D15 is 'yes'
  test.info().annotations.push({ type: FIXTURE_ACT_ANNOTATION, description: `${act} (D15 yes, throwaway ${THROWAWAY_PROJECT})` });
}
