import { expect } from '@playwright/test';
import { apiUrl } from '../../../config/env';
import { ReviewWorld, send, trackFixtureRule, COMPLETE_GUIDANCE, type RuleResponse } from '../../AXI-1762/AXI-1765-rule-review-fixtures';
import type { Api } from '../../AXI-1400/harness/api';
import type { QcScope } from './qc-run-scope';

/**
 * AXI-2760 (RBRC design note AXI-2759 §4) — a SECOND QC rule that reads `min_arm_subjects`, so the
 * rule scope of IMM-QC-12's governed limit can be observed through the run API.
 *
 * No seeded rule other than IMM-QC-12 reads the attribute (the replicate guard the design note
 * names is staged, not seeded), so one is authored here: a WORKSPACE-scope `QC_RULE` with a single
 * leaf `min_arm_subjects >= 2`, authored by the bootstrap admin and approved by a throwaway second
 * user holding `rule:publish` (never self-approved), through the same review routes the product
 * uses (`submit-for-review`, `approve` with the reviewed content hash). It is soft-deleted by the
 * caller's `deleteFixtureRules` in `afterAll`.
 */

export const SCOPED_LIMIT_LITERAL = 2;

const QC_OUTPUT_FIELDS = [
  { key: 'qc_include', type: 'boolean', description: 'Whether this row passes QC' },
  { key: 'qc_fail_reasons', type: 'string[]', description: 'QC failure reason codes' },
];

/** Every `QC_RULE` must declare what a failed guard does (`requiresGuardOutput`); same values as the seeded IMM-QC-12. */
const QC_GUARD_OUTPUT = { confidenceCap: 0.4, requireHumanReview: true };

function ruleDefinition() {
  return {
    attributeEvaluations: [
      {
        id: 'e2e-arm-floor',
        attributeKey: 'min_arm_subjects',
        operator: '>=',
        value: SCOPED_LIMIT_LITERAL,
        valueType: 'number',
        context: 'absolute',
        label: 'At least two subjects in the smallest arm',
      },
    ],
    expression: { type: 'LEAF', evaluationId: 'e2e-arm-floor' },
    outputFields: QC_OUTPUT_FIELDS,
    guardOutput: QC_GUARD_OUTPUT,
    guidance: COMPLETE_GUIDANCE,
  };
}

/** Author, submit and approve the workspace QC rule; returns its id once it is SERVED. */
export async function servedWorkspaceArmRule(api: Api, world: ReviewWorld, scope: QcScope, run: string): Promise<string> {
  const created = await api.post(
    '/api/v1/rules',
    {
      code: `E2E-2760-ARM-${run}`.toUpperCase(),
      title: `AXI-2760 replicate-style arm floor ${run}`,
      question: 'Does every arm hold at least two subjects?',
      scope: 'workspace',
      workspaceId: scope.workspaceId,
      category: 'qc_guard',
      protocolType: 'QC_RULE',
      signals: [],
    },
    scope.headers,
  );
  expect([200, 201], `create workspace QC rule: ${JSON.stringify(created.body)}`).toContain(created.status);
  const ruleId = created.body.id as string;
  trackFixtureRule(ruleId);
  const patched = await api.patch(`/api/v1/rules/${ruleId}`, ruleDefinition(), scope.headers);
  expect(patched.body?.status, `the QC rule must pass the FR9 gate: ${JSON.stringify(patched.body)}`).toBe('checked');
  const submitted = await api.post(`/api/v1/rules/${ruleId}/submit-for-review`, {}, scope.headers);
  expect(submitted.status, JSON.stringify(submitted.body)).toBeLessThan(300);
  await approveAsSecondUser(world, scope, ruleId);
  return ruleId;
}

async function approveAsSecondUser(world: ReviewWorld, scope: QcScope, ruleId: string): Promise<void> {
  const role = await world.role('axi2760-reviewer', ['rule:read', 'rule:publish']);
  const reviewer = await world.actor('axi2760-reviewer', role);
  // AXI-2735: a workspace invite is refused for a user who belongs to no organization.
  await send(world.admin, 'post', `/api/v1/organizations/${scope.orgId}/department-users`, { userId: reviewer.userId });
  await send(world.admin, 'post', `/api/v1/workspaces/${scope.workspaceId}/members`, {
    userId: reviewer.userId,
    organizationId: scope.orgId,
    role: 'admin',
  });
  const detail = (await send(reviewer.api, 'get', `/api/v1/rules/${ruleId}`)) as RuleResponse;
  expect(detail.review?.canApprove, JSON.stringify(detail.review)).toBe(true);
  const res = await reviewer.api.post(apiUrl(`/api/v1/rules/${ruleId}/approve`), {
    data: { note: 'AXI-2760 e2e fixture: a second rule reading min_arm_subjects.', expectedContentHash: detail.review!.contentHash },
  });
  expect(res.status(), await res.text()).toBe(201);
}
