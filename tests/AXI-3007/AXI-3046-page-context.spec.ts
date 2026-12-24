import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, endOpenRuns, eventsOf, reach, runBody } from '../AXI-3006/harness/runs';
import { knownIds, type Known } from './harness/reads';
import { callsOf } from './harness/tools';

interface Ref { type: string; id: string }
interface Context { version: number; route: string | null; scope: { projectId: string | null }; entities: Ref[]; selection: Ref[]; mentions: Ref[]; tools: string[] }
interface Sent { userMessage: string; pageContext: Context }

/** Pages outside a project open with no workspace chosen, and the assistant needs one. */
const WORKSPACE = '/harbour-test-institute/harbour-workspace';
const QUESTION = 'Which datasets does this project hold?';

/** AXI-3046 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('What a page tells the assistant', { tag: ['@SI-030', '@SI-002'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 170_000 });
  let scientist: Person;
  let known: Known;

  test.beforeAll(async () => {
    test.setTimeout(170_000);
    if (!PASSWORD) return;
    scientist = await Person.scientist();
    known = await knownIds(scientist);
  });
  test.beforeEach(() => endOpenRuns(scientist));
  test.afterAll(async () => {
    if (!scientist) return;
    await endOpenRuns(scientist);
    await scientist.api.dispose();
  });

  /** Asks the assistant of the page that is open, and returns what the browser sent. The run is ended. */
  async function asked(page: Page, chips = 1): Promise<Sent> {
    // A page that is opened again may bring the drawer back by itself, a moment after its button.
    await expect(async () => {
      const message = page.getByTestId('assistant-message');
      if (!(await message.isVisible())) await page.getByTestId('assistant-toggle').click();
      await expect(message).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    // The page says what it is about once it has loaded it, and the drawer shows that.
    await expect(page.getByTestId('assistant-context').getByRole('button', { name: /^Remove/ })).toHaveCount(chips);
    await page.getByTestId('assistant-message').fill(QUESTION);
    const answered = page.waitForResponse((each) => each.request().method() === 'POST' && each.url().endsWith('/agent-runs'));
    await page.getByTestId('assistant-send').click();
    const answer = await answered;
    expect(answer.status(), 'the platform takes the context of this page').toBe(201);
    await endOpenRuns(scientist);
    return answer.request().postDataJSON() as Sent;
  }

  /** The contract of FR9: identifiers and kinds, and nothing else a page shows. */
  function expectOnlyIdentifiers(context: Context): void {
    expect(Object.keys(context).sort()).toEqual(['entities', 'mentions', 'route', 'scope', 'selection', 'tools', 'version']);
    expect(Object.keys(context.scope)).toEqual(['projectId']);
    for (const ref of [...context.entities, ...context.selection, ...context.mentions]) {
      expect(Object.keys(ref).sort()).toEqual(['id', 'type']);
      expect(ref.id).toMatch(/^([0-9a-f-]{36}|GR-[0-9a-f]{8}|[a-z][a-z0-9_]*)$/);
    }
    for (const tool of context.tools) expect(tool).toMatch(/^[a-z_]+(\.[a-z_]+)+$/);
  }

  type Shown = { page: string; path: () => string; inProject: boolean; about: () => Ref[]; tool: string };
  const PAGES: Shown[] = [
    { page: 'project', path: () => `/projects/${known.projectId}`, inProject: true, about: () => [], tool: 'projects.get' },
    { page: 'study', path: () => `/projects/${known.projectId}/sap`, inProject: true, about: () => [{ type: 'study', id: known.sapId }], tool: 'studies.get' },
    { page: 'dataset', path: () => `/projects/${known.projectId}/datasets/${known.datasetId}`, inProject: true, about: () => [{ type: 'dataset', id: known.datasetId }], tool: 'datasets.get' },
    { page: 'analysis', path: () => `/projects/${known.projectId}/view-analyses/${known.analysisId}`, inProject: true, about: () => [{ type: 'analysis', id: known.analysisId }], tool: 'analyses.get' },
    { page: 'workflow', path: () => `${WORKSPACE}/arm-comparison-study/analysis-templates/${known.templateId}`, inProject: false, about: () => [{ type: 'template', id: known.templateId }], tool: 'templates.get' },
    { page: 'data dictionary', path: () => `${WORKSPACE}/admin/semantic-profiles/${known.profileId}`, inProject: false, about: () => [{ type: 'semantic_profile', id: known.profileId }], tool: 'semantic_profiles.get' },
    { page: 'published report', path: () => `${WORKSPACE}/sponsor-review/questions/${known.publishedId}`, inProject: true, about: () => [{ type: 'report', id: known.publishedId }, { type: 'analysis', id: known.analysisId }], tool: 'reports.get_published' },
  ];
  for (const { page: name, path, inProject, about, tool } of PAGES) {
    test(`AXI-3046: the ${name} page sends what it is about, by identifier only`, async ({ page }) => {
      await openAs(page, 'scientist', path());
      const { pageContext } = await asked(page, 1 + (inProject ? 1 : 0) + about().length);
      expectOnlyIdentifiers(pageContext);
      expect(pageContext.route).toBeTruthy();
      expect(pageContext.scope.projectId).toBe(inProject ? known.projectId : null);
      for (const ref of about()) expect(pageContext.entities).toContainEqual(ref);
      expect(pageContext.tools).toContain(tool);
    });
  }

  test('AXI-3046: the context follows the selection on the page, and the next page forgets it', async ({ page }) => {
    await openAs(page, 'scientist', `${WORKSPACE}/datasets`);
    const boxes = page.locator('tbody').getByRole('checkbox');
    await boxes.first().check();
    const one = (await asked(page, 2)).pageContext;
    expectOnlyIdentifiers(one);
    expect(one.selection).toHaveLength(1);
    expect(one.selection[0].type).toBe('dataset');
    await boxes.nth(1).check();
    const two = (await asked(page, 3)).pageContext;
    expect(two.selection).toHaveLength(2);
    expect(two.selection).toContainEqual(one.selection[0]);
    await page.goto(`${WORKSPACE}/arm-comparison-study/projects/${known.projectId}`);
    expect((await asked(page, 2)).pageContext.selection).toEqual([]);
  });

  test('AXI-3046: a kind of page the agent service has never seen works with its context alone', async () => {
    const body = runBody(known.projectId);
    const entities = [{ type: 'dataset', id: known.datasetId }];
    const data = { ...body, pageContext: { ...body.pageContext, route: 'a-page-added-tomorrow/detail', entities, tools: ['datasets.get'] } };
    const { id } = (await (await scientist.api.post(`${API}/agent-runs`, { data })).json()) as { id: string };
    expect((await reach(scientist, id)).state).toBe('completed');
    expect(callsOf(await eventsOf(scientist, id)).filter(({ tool, status }) => tool === 'datasets.get' && status === 'ok').length).toBeGreaterThan(0);
  });

  test('AXI-3046: a context that carries more than identifiers starts nothing', async () => {
    const body = runBody(known.projectId);
    const send = (context: object) => scientist.api.post(`${API}/agent-runs`, { data: { ...body, pageContext: { ...body.pageContext, ...context } } });
    const refused = [
      { entities: [{ type: 'dataset', id: known.datasetId, name: 'Scores by arm' }] },
      { entities: [{ type: 'dataset', id: 'Scores by arm' }] },
      { rows: [[1, 2]] },
    ];
    for (const context of refused) {
      const answer = await send(context);
      expect(answer.status(), JSON.stringify(context)).toBe(400);
      expect(((await answer.json()) as { details: { code: string } }).details.code).toBe('page_context_invalid');
    }
    const control = await send({ entities: [{ type: 'dataset', id: known.datasetId }] });
    expect(control.status(), 'control: the same item by its identifier').toBe(201);
  });
});
