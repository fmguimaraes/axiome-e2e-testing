import { expect, type Locator, type Page } from '@playwright/test';
import type { Person } from '../../AXI-3009/harness/agents-local';
import { API, read } from '../../AXI-3006/harness/runs';

/** AXI-3108: the mark on what the assistant made or changed, on a page and by the API. */
export interface OriginMark { id: string; state: string; origins: Array<{ runId: string; approvedBy: string }> }
export interface Origin { runId: string; approver: string }

export const mark = (within: Page | Locator) => within.getByTestId('agent-origin-mark');

export function marksOfKind(person: Person, kind: string, ids: string[], projectId: string): Promise<OriginMark[]> {
  const query = new URLSearchParams({ kind, ids: ids.join(','), projectId });
  return read<OriginMark[]>(person.api.get(`${API}/workspaces/${person.place.workspaceId}/agent-origin-marks?${query}`));
}

/** Icon and words, then the run and the approver behind them. */
export async function saysItsOrigin(page: Page, badge: Locator, { runId, approver }: Origin): Promise<void> {
  await expect(badge).toContainText('From the assistant');
  await expect(badge.locator('svg').first()).toBeVisible();
  // The details of a mark stay open while the pointer rests on them, and may lie over the next mark.
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('agent-origin-details')).toHaveCount(0);
  await badge.hover();
  const details = page.getByTestId('agent-origin-details');
  await expect(details).toContainText(runId);
  await expect(details).toContainText(`Approved by${approver}`);
}

/** Does this, and waits until the page has read the marks of this kind: only then is no mark an answer. */
export async function withMarksRead(page: Page, kind: string, act: () => Promise<unknown>): Promise<void> {
  const answered = page.waitForResponse((answer) => answer.url().includes('agent-origin-marks') && answer.url().includes(`kind=${kind}`) && answer.ok());
  await act();
  await answered;
}
