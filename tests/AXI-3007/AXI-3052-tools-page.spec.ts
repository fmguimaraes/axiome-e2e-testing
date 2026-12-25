import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, listOf, read } from '../AXI-3006/harness/runs';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from '../AXI-3019/harness/drawer';
import { AGENT_ROLE, allow, HAS_MANIFESTS, NO_MANIFESTS, roleId, servedTools, skillsWith, type ServedCatalogue } from './harness/tools';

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

  const titlesWith = (toolId: string) => skillsWith(toolId).map(({ title }) => title.en);

  test('AXI-3052: a tool is said to be used by every skill that uses it, also those not suggested to the administrator', async ({ page }) => {
    test.skip(!HAS_MANIFESTS, NO_MANIFESTS);
    const using = (toolId: string) => skillsWith(toolId).map(({ id }) => id).sort();
    for (const { id, skills } of served.tools) expect(skills.map((skill) => skill.id).sort(), id).toEqual(using(id));
    const suggested = (await read<Array<{ id: string }>>(admin.api.get(`${API}/agents/skills`))).map(({ id }) => id);
    const hidden = served.tools.find(({ skills }) => skills.some(({ id }) => !suggested.includes(id)));
    expect(hidden, 'control: a skill the administrator is not offered').toBeTruthy();
    await openAs(page, 'admin', '/agents/tools');
    const [first] = titlesWith(hidden!.id);
    await expect(rowOf(page, hidden!.id).getByRole('cell').nth(4)).toContainText(first);
  });

  test('AXI-3052: a role that may use agents but holds none of the rights a tool asks one of is shown without it, and why', async ({ page }) => {
    const update = served.tools.find(({ id }) => id === 'projects.update')!;
    expect(update.permissionsAny.length).toBeGreaterThan(1);
    const roles = listOf(await read<Array<{ name: string; permissions: string[] }>>(admin.api.get(`${API}/roles?limit=100`)));
    const lacking = roles.find(({ permissions }) => permissions.includes('agents:use') && !update.permissionsAny.some((each) => permissions.includes(each)));
    expect(lacking, 'a role with agents alone').toBeTruthy();
    await openAs(page, 'admin', '/agents/tools');
    const cells = rowOf(page, 'projects.update').getByRole('cell');
    await expect(cells.nth(3)).toContainText(AGENT_ROLE);
    await expect(cells.nth(3)).not.toContainText(lacking!.name);
    await expect(rowOf(page, 'projects.get').getByRole('cell').nth(3), 'control: a tool without such rights').toContainText(lacking!.name);
    await rowOf(page, 'projects.update').click();
    const details = page.getByTestId('agent-tool-details-projects.update');
    await expect(details).toContainText('needs at least one of');
    await expect(details).toContainText('Cannot use it: the role has none of');
  });

  test('AXI-3052: opening, taking away, giving back and exporting are each counted once, with identifiers only', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    await serveWithEvents(page);
    const tracked = trackedOn(page, 'agent_tool_');
    const role = await roleId(admin);
    const organisation = admin.place.organizationId;
    try {
      await openAs(page, 'admin', '/agents/tools');
      await rowOf(page, 'memory.search').click();
      const details = page.getByTestId('agent-tool-details-memory.search');
      await details.getByRole('button', { name: `Take away from ${AGENT_ROLE}` }).click();
      await details.getByRole('button', { name: `Give back to ${AGENT_ROLE}` }).click();
      await expect(details.getByRole('button', { name: `Take away from ${AGENT_ROLE}` })).toBeVisible();
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export catalogue' }).click();
      await downloading;
      await expect.poll(() => tracked.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
      const change = { org_id: organisation, tool_id: 'memory.search', role_id: role };
      expect(tracked.map(({ event, props }) => [event, props])).toEqual([
        ['agent_tool_catalogue_opened', { org_id: organisation }],
        ['agent_tool_allowlist_changed', { ...change, direction: 'removed' }],
        ['agent_tool_allowlist_changed', { ...change, direction: 'restored' }],
        ['agent_tool_catalogue_exported', { org_id: organisation, tool_count: served.tools.length }],
      ]);
      expect(new Set(tracked.map(({ actor_role: by }) => by))).toEqual(new Set(['admin']));
    } finally {
      await read(allow(admin, 'memory.search', role, { allowed: true }));
    }
  });

  test('AXI-3052: the page lists every tool with its version, what it may do, its roles and its skills, and filters them', async ({ page }) => {
    test.skip(!HAS_MANIFESTS, NO_MANIFESTS);
    await openAs(page, 'admin', '/agents/tools');
    const rows = page.getByTestId('agent-tool-row');
    await expect(rows).toHaveCount(served.tools.length);
    const shown = await rows.evaluateAll((all) => all.map((row) => Array.from(row.querySelectorAll('td'), (cell) => (cell as HTMLElement).innerText.trim())));
    expect(shown.map(([name, version, tier]) => [name.split('\n').at(-1), version, tier])).toEqual(served.tools.map(({ id, version, tier }) => [id, String(version), LABELS[tier]]));
    const using = titlesWith('projects.update');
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
    for (const title of titlesWith('projects.update')) expect(text.split('\n').find((line) => line.startsWith('| `projects.update`'))).toContain(title);
  });

  test('AXI-3052: for a person who does not administer agents the page does not exist', async ({ page }) => {
    await openAs(page, 'scientist', '/agents/tools');
    await expect(page.getByText('You cannot open this page')).toBeVisible();
    await expect(page.getByTestId('agent-tool-row')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export catalogue' })).toHaveCount(0);
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Workspaces', exact: true })).toBeVisible(); // the menu is there
    await expect(page.getByRole('link', { name: 'Agents', exact: true }), 'not in his menu').toHaveCount(0);
  });

  test('AXI-3052: control: the administrator has the page in his menu', async ({ page }) => {
    await openAs(page, 'admin', '/');
    await page.getByRole('link', { name: 'Agents', exact: true }).first().click();
    await page.getByRole('button', { name: 'Tools', exact: true }).or(page.getByRole('tab', { name: 'Tools', exact: true })).first().click();
    await expect(page.getByTestId('agent-tool-row')).toHaveCount(served.tools.length);
  });
});
