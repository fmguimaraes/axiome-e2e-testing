import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API } from '../AXI-3006/harness/runs';
import { addressOf, knownIds, NOTHING_TO_READ } from './harness/reads';
import { definitionOfTools, liveDefinition, MAY_READ_CONTAINERS, misfits, NO_CONTAINERS, servedCatalogue, toolDefinition } from './harness/registry';
import { withProject } from './harness/tools';

/** AXI-3036 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('The API definition of the gateway', { tag: ['@SI-010', '@SI-002'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_READ_CONTAINERS, NO_CONTAINERS);
  test.describe.configure({ timeout: 120_000 });

  test('AXI-3036 AXI-3038: the running gateway serves every operation the tools were generated from', () => {
    const live = liveDefinition();
    const { source, paths } = toolDefinition();
    expect(live.openapi).toMatch(/^3\./);
    expect(definitionOfTools()).toBe(source.digest);
    const operations = Object.entries(paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ path, method, operation })));
    expect(operations.length).toBeGreaterThan(50);
    for (const { path, method, operation } of operations) {
      const served = live.paths[path]?.[method];
      expect(served, `${operation.operationId}: ${method} ${path} is not served`).toBeTruthy();
      // The inputs of a change are in its proposal schema, those of a read in its parameters.
      if (method !== 'get') continue;
      const inputs = (from: typeof operation) => (from.parameters ?? []).filter((each) => each.in !== 'header').map((each) => `${each.in} ${each.name}`).sort();
      expect(inputs(served), `inputs of ${operation.operationId}`).toEqual(inputs(operation));
    }
    const known = new Map(operations.map(({ path, method, operation }) => [operation.operationId, `${method.toUpperCase()} ${path}`]));
    for (const { id, operation, call } of servedCatalogue().tools) expect(known.get(operation), id).toBe(`${call.method} ${call.path}`);
  });

  test('AXI-3036 AXI-3049: what the gateway answers to each read tool is what its definition says', async () => {
    const scientist = await Person.scientist();
    const known = await knownIds(scientist);
    const reads = servedCatalogue().tools.filter(({ tier }) => tier === 'read');
    expect(reads.length).toBeGreaterThan(30);
    for (const tool of reads) {
      const answer = await scientist.api.get(addressOf(tool, known));
      if (NOTHING_TO_READ.includes(tool.id)) continue;
      expect(answer.status(), `${tool.id}: ${await answer.text()}`.slice(0, 300)).toBe(200);
      expect(misfits(await answer.json(), tool.output_schema), tool.id).toEqual([]);
    }
    await scientist.api.dispose();
  });

  test('AXI-3036: a field the definition does not describe is refused', async () => {
    const scientist = await Person.scientist();
    await withProject(scientist, async (id) => {
      const change = (data: object) => scientist.api.patch(`${API}/projects/${id}`, { data });
      expect((await change({ colour: 'blue' })).status()).toBe(400);
      expect((await change({ description: 'Described' })).status(), 'control: a field it describes').toBe(200);
    });
    await scientist.api.dispose();
  });
});
