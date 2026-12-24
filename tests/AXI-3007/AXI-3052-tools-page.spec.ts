import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, read } from '../AXI-3006/harness/runs';
import { AGENT_ROLE, allow, roleId, servedTools, type ServedCatalogue } from './harness/tools';

const LABELS: Record<string, string> = { read: 'Reads', propose: 'Proposes', write: 'Changes', forbidden: 'Closed' };
const MEANINGS: Record<string, string> = { read: 'Reads only', propose: 'Makes a proposal a person decides on', write: 'Changes data once a person has approved it', forbidden: 'Closed to agents' };

/** AXI-3052 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('Agents > Tools', { tag: ['@SI-031', '@SI-010', '@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 90_000 });
  let admin: Person;
  let served: ServedCatalogue;

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    admin = await administrator();
    served = await servedTools(admin);
  });
  test.afterAll(() => admin?.api.dispose());

  const rowOf = (page: Page, toolId: string) => page.getByTestId('agent-tool-row').filter({ has: page.getByText(toolId, { exact: true }) });

  /** Skill titles by the tool they use, as the platform lists skills to the administrator. */
  async function skillsOf(toolId: string): Promise<string[]> {
    const skills = await read<Array<{ id: string }>>(admin.api.get(`${API}/agents/skills`));
    const details = await Promise.all(skills.map(({ id }) => read<{ title: { en: string }; tools: Array<{ id: string }> }>(admin.api.get(`${API}/agents/skills/${id}`))));
    return details.filter(({ tools }) => tools.some(({ id }) => id === toolId)).map(({ title }) => title.en);
  }

  test('AXI-3052: the page lists every tool with its version, what it may do, its roles and its skills, and filters them', async ({ page }) => {
    await openAs(page, 'admin', '/agents/tools');
    const rows = page.getByTestId('agent-tool-row');
    await expect(rows).toHaveCount(served.tools.length);
    const shown = await rows.evaluateAll((all) => all.map((row) => Array.from(row.querySelectorAll('td'), (cell) => (cell as HTMLElement).innerText.trim())));
    expect(shown.map(([name, version, tier]) => [name.split('\n').at(-1), version, tier])).toEqual(served.tools.map(({ id, version, tier }) => [id, String(version), LABELS[tier]]));
    const using = await skillsOf('projects.update');
    expect(using.length).toBeGreaterThan(0);
    const cells = rowOf(page, 'projects.update').getByRole('cell');
    await expect(cells.nth(3)).toContainText(AGENT_ROLE);
    for (const title of using) await expect(cells.nth(4)).toContainText(title);
    await expect(rowOf(page, served.tools.find(({ tier }) => tier === 'forbidden')!.id)).toContainText('None: closed to agents');
    for (const tier of Object.keys(LABELS)) {
      await page.getByLabel('What it may do').selectOption(tier);
      await expect(rows).toHaveCount(served.tools.filter((tool) => tool.tier === tier).length);
    }
    await page.getByLabel('What it may do').selectOption('');
    await page.getByPlaceholder('Search tools').fill('projects.update');
    await expect(rows).toHaveCount(1);
  });

  test('AXI-3052 AXI-3044: an administrator takes a tool from a role on the page, and gives it back; the tier cannot be changed', async ({ page }) => {
    const role = await roleId(admin);
    const removedFrom = async () => (await servedTools(admin)).tools.find(({ id }) => id === 'memory.search')!.removedFrom.map((each) => each.roleId);
    try {
      await openAs(page, 'admin', '/agents/tools');
      await rowOf(page, 'memory.search').click();
      const details = page.getByTestId('agent-tool-details-memory.search');
      await expect(details).toContainText('Reads only');
      await expect(details.locator('select, input')).toHaveCount(0);
      await details.getByRole('button', { name: `Take away from ${AGENT_ROLE}` }).click();
      await expect(details).toContainText('Taken away in this organization');
      await expect(rowOf(page, 'memory.search').getByRole('cell').nth(3)).not.toContainText(AGENT_ROLE);
      expect(await removedFrom()).toEqual([role]);
      await page.reload();
      await rowOf(page, 'memory.search').click();
      await details.getByRole('button', { name: `Give back to ${AGENT_ROLE}` }).click();
      await expect(details.getByRole('button', { name: `Take away from ${AGENT_ROLE}` })).toBeVisible();
      expect(await removedFrom()).toEqual([]);
    } finally {
      await read(allow(admin, 'memory.search', role, { allowed: true }));
    }
  });

  test('AXI-3052: the export is a document with every tool, its version and what it may do, for this organisation', async ({ page }) => {
    await openAs(page, 'admin', '/agents/tools');
    await page.getByPlaceholder('Search tools').fill('projects.update');
    await expect(page.getByTestId('agent-tool-row')).toHaveCount(1);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export catalogue' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^agent-tools-[0-9a-f]{8}-\d{4}-\d{2}-\d{2}\.md$/);
    const text = await readFile(await download.path(), 'utf8');
    expect(text).toContain(HOME.organization);
    expect(text).toContain(served.catalogueVersion);
    // The whole catalogue, whatever the page is filtered on.
    const lines = text.split('\n').filter((line) => line.startsWith('| `')).map((line) => line.split('|').slice(1, 4).map((cell) => cell.trim()));
    expect(lines).toEqual(served.tools.map(({ id, version, tier }) => [`\`${id}\``, String(version), MEANINGS[tier]]));
    for (const title of await skillsOf('projects.update')) expect(text.split('\n').find((line) => line.startsWith('| `projects.update`'))).toContain(title);
  });

  test('AXI-3052: for a person who does not administer agents the page does not exist', async ({ page }) => {
    await openAs(page, 'scientist', '/agents/tools');
    await expect(page.getByText('You cannot open this page')).toBeVisible();
    await expect(page.getByTestId('agent-tool-row')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export catalogue' })).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Agents', exact: true }), 'not in his menu').toHaveCount(0);
  });

  test('AXI-3052: control: the administrator has the page in his menu', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('link', { name: 'Agents', exact: true }).first().click();
    await page.getByRole('button', { name: 'Tools', exact: true }).or(page.getByRole('tab', { name: 'Tools', exact: true })).first().click();
    await expect(page.getByTestId('agent-tool-row')).toHaveCount(served.tools.length);
  });
});
