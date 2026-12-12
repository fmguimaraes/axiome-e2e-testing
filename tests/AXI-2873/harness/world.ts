import { request as apiRequest, expect, type APIRequestContext, type Page } from '@playwright/test';
import { apiUrl } from '../../../config/env';
import { adminApi, asList, type Api } from '../../AXI-1400/harness/api';

/**
 * Shared fixtures for the Rule Studio epic spec (epic AXI-2873).
 *
 * Seeded SYSTEM rules (read-only, never mutated) cover view-state scenarios.
 * Every scenario that WRITES uses a throwaway WORKSPACE-scope draft rule created here
 * (the Studio offers Edit only on non-system, non-in-review rules). All fixtures carry
 * the run id in their code and are archived/deleted in `dispose()` (best effort).
 * Payload shapes follow `axiome-front/src/lib/api/rules.ts` (`CreateRuleData`, `UpdateRuleData`).
 */

export const RUN = Date.now().toString(36);

export interface RuleRow {
  id: string;
  code: string;
  protocolType: string;
  status: string;
  version?: number;
}

export interface FixtureRule extends RuleRow {
  title: string;
}

export class RuleStudioWorld {
  readonly created: string[] = [];
  private constructor(readonly api: Api, readonly workspaceId: string | undefined) {}

  static async create(): Promise<RuleStudioWorld> {
    const api = await adminApi();
    const fromEnv = process.env.E2E_RULE_STUDIO_WORKSPACE_ID?.trim();
    const workspaceId = fromEnv || (await RuleStudioWorld.firstWorkspaceId(api));
    return new RuleStudioWorld(api, workspaceId);
  }

  private static async firstWorkspaceId(api: Api): Promise<string | undefined> {
    const res = await api.get('/api/v1/workspaces');
    return res.status === 200 ? asList<{ id: string }>(res.body)[0]?.id : undefined;
  }

  /** A seeded rule by exact code, or undefined when the stack has not seeded it. */
  async findSeeded(code: string): Promise<RuleRow | undefined> {
    const res = await this.api.get(`/api/v1/rules?search=${encodeURIComponent(code)}`);
    if (res.status !== 200) return undefined;
    return asList<RuleRow>(res.body).find((r) => r.code === code);
  }

  async rule(id: string): Promise<any> {
    const res = await this.api.get(`/api/v1/rules/${id}`);
    expect(res.status, `GET rule ${id}`).toBe(200);
    return res.body;
  }

  /** Workspace-scope INTERPRET_RULE draft with the given definition (POST then PATCH, as the classic form does). */
  async draftRule(slug: string, definition: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Promise<FixtureRule> {
    const code = `ETW-INT-${RUN}-${slug}`.toUpperCase();
    const title = `E2E Rule Studio ${slug} ${RUN}`;
    const created = await this.api.post('/api/v1/rules', {
      code,
      title,
      question: 'E2E question?',
      scope: 'workspace',
      workspaceId: this.workspaceId,
      category: 'phenotype_detection',
      protocolType: 'INTERPRET_RULE',
      signals: [],
      ...extra,
    });
    expect([200, 201], `create ${code}: ${JSON.stringify(created.body)}`).toContain(created.status);
    this.created.push(created.body.id);
    if (Object.keys(definition).length > 0) {
      const patched = await this.api.patch(`/api/v1/rules/${created.body.id}`, definition);
      expect(patched.status, `patch ${code}: ${JSON.stringify(patched.body)}`).toBeLessThan(300);
    }
    return { id: created.body.id, code, title, protocolType: 'INTERPRET_RULE', status: 'draft' };
  }

  async dispose(): Promise<void> {
    for (const id of this.created) {
      await this.api.ctx.delete(apiUrl(`/api/v1/rules/${id}`)).catch(() => undefined);
    }
    await this.api.ctx.dispose();
  }
}

/**
 * Seeded, APPROVED numeric signals. The server refuses a condition that reads an unregistered signal
 * (AXI-2103), so every condition in these fixtures reads one of these. No seeded rule outputs them.
 */
export const SIGNAL = {
  a: 'containment_excess',
  b: 'batch_variance_explained',
  added: 'comparable_point_count',
  upstream: 'parse_failure_count',
  orphan: 'min_arm_subjects',
} as const;

/** Two numeric conditions over two standalone signals, AND root. */
export function twoConditionDefinition(): Record<string, unknown> {
  return {
    signals: [`summary_metric:${SIGNAL.a}`, `feature:${SIGNAL.b}`],
    attributeEvaluations: [
      { id: 'c1', attributeKey: SIGNAL.a, operator: '>=', value: 1, valueType: 'number', label: 'A high' },
      { id: 'c2', attributeKey: SIGNAL.b, operator: '>=', value: 2, valueType: 'number', label: 'B high' },
    ],
    expression: {
      type: 'AND',
      children: [
        { type: 'LEAF', evaluationId: 'c1' },
        { type: 'LEAF', evaluationId: 'c2' },
      ],
    },
    outputFields: [{ key: 'e2e_verdict', type: 'boolean', description: 'E2E verdict' }],
  };
}

/** The same logic with every output the Interpretation protocol requires, so the server marks the rule `checked`. */
export function reviewableDefinition(): Record<string, unknown> {
  return {
    ...twoConditionDefinition(),
    outputFields: [
      { key: 'output_type', type: 'string', description: 'state_label' },
      { key: 'confidence', type: 'number', description: 'Confidence (0-1)' },
      { key: 'evidence_refs', type: 'string[]', description: 'Upstream references' },
      { key: 'scoring_schema', type: 'string', description: 'Scoring schema' },
    ],
  };
}

/** Self-registered, permission-less caller (no rule rights, no approval capability). */
export async function bareActor(label: string): Promise<{ accessToken: string; refreshToken: string }> {
  const ctx: APIRequestContext = await apiRequest.newContext();
  const email = `etw-${label}-${RUN}@axiome.local`;
  const body = { email, password: 'ETW-e2e-pw-1!', firstName: 'ETW', lastName: label };
  const reg = await ctx.post(apiUrl('/api/v1/auth/register'), { data: body });
  expect(reg.ok(), 'register bare actor').toBeTruthy();
  const tokens = await reg.json();
  await ctx.dispose();
  return tokens;
}

/** Seed a bearer session into the page (same shape as the AXI-1684 spec). */
export async function seedSession(page: Page, tokens: { accessToken: string; refreshToken: string }): Promise<void> {
  await page.addInitScript(([access, refresh]) => {
    localStorage.setItem('access_token', access as string);
    localStorage.setItem('refresh_token', refresh as string);
  }, [tokens.accessToken, tokens.refreshToken] as const);
}

export const canvasNode = (page: Page, kind: 'input' | 'frame' | 'condition' | 'logic' | 'outputs') =>
  page.getByTestId('rule-canvas').locator(`[data-node-kind="${kind}"]`);
