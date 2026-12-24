import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { administrator } from '../AXI-3006/harness/runs';
import { inACopy, MAY_READ_CONTAINERS, NO_CONTAINERS, servedCatalogue } from './harness/registry';
import { allow, roleId, servedTools } from './harness/tools';

interface Said { code: number; says: string }

/**
 * AXI-3038 (epic AXI-3007). A developer changes a copy of the registry of the running image, and runs the
 * commands CI runs. Scenarios: `tests/AXI-3007/SCENARIOS.md`.
 */
test.describe('The catalogue of agent tools', { tag: ['@SI-083', '@SI-002'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_READ_CONTAINERS, NO_CONTAINERS);

  test('AXI-3038: the served catalogue is the one its manifests give, and nothing in it signs, publishes, deletes or manages people', async () => {
    const admin = await administrator();
    const served = await servedTools(admin);
    const rebuilt = inACopy<{ check: Said; version: string }>(`
from src.drafting.files import joined_catalogue
say({"check": registry("check"), "version": joined_catalogue().version})`);
    expect(rebuilt.check).toMatchObject({ code: 0 });
    expect(served.catalogueVersion).toBe(rebuilt.version);
    const generated = servedCatalogue().tools;
    expect(served.tools.map(({ id, version, tier }) => ({ id, version, tier }))).toEqual(generated.map(({ id, version, tier }) => ({ id, version, tier })));
    for (const { id, tier, call } of generated) {
      expect(['read', 'propose', 'write', 'forbidden'], id).toContain(tier);
      if (tier === 'forbidden') continue;
      expect(call.method, id).not.toBe('DELETE');
      expect(`${id} ${call.method === 'GET' ? '' : call.path}`, id).not.toMatch(/\b(sign|publish|unpublish|delete|remove|approve|reject|permissions?|roles?|users|members|invitations)\b/);
      expect(tier === 'read', `${id}: only a read is a GET`).toBe(call.method === 'GET');
    }
    await admin.api.dispose();
  });

  test('AXI-3038: a closed tool, and one that does not exist, cannot be opened by an administrator', async () => {
    const admin = await administrator();
    const role = await roleId(admin);
    const closed = (await servedTools(admin)).tools.filter(({ tier }) => tier === 'forbidden');
    expect(closed.length).toBeGreaterThan(0);
    for (const { id, closedBecause } of closed) {
      expect(closedBecause, id).toBeTruthy();
      const answer = await allow(admin, id, role, { allowed: true });
      expect([answer.status(), ((await answer.json()) as { details: { code: string } }).details.code]).toEqual([409, 'tool_forbidden']);
    }
    expect((await allow(admin, 'projects.delete', role, { allowed: true })).status()).toBe(404);
    expect((await allow(admin, 'projects.get', role, { allowed: true })).status(), 'control: an open tool').toBe(200);
    await admin.api.dispose();
  });

  test('AXI-3038: the build refuses a tool without a tier, with a wrong schema or with internal words, and names it', () => {
    const said = inACopy<Record<string, Said>>(`
said, whole = {}, manifest("projects.get")
def with_change(name, **changes):
    write({**{key: value for key, value in whole.items() if key not in changes or changes[key] is not None}, **{k: v for k, v in changes.items() if v is not None}})
    said[name] = registry("check")
    write(whole)
with_change("no_tier", tier=None)
with_change("unknown_tier", tier="admin")
with_change("wrong_input", input={**whole["input"], "colour": "The colour of the project."})
with_change("wrong_output", output=[*whole["output"], "colour"])
with_change("internal_words", description="Reads the snapshot of a tenant.")
said["control"] = registry("check")
remove("projects.get")
said["no_manifest"] = registry("check")
say(said)`);
    expect(said.control.code, said.control.says).toBe(0);
    const refusals = { no_tier: /tier/, unknown_tier: /tier/, wrong_input: /colour/, wrong_output: /colour/, internal_words: /internal vocabulary/, no_manifest: /no tier/ };
    for (const [name, reason] of Object.entries(refusals)) {
      expect(said[name].code, name).toBe(1);
      expect(said[name].says, name).toContain('projects.get');
      expect(said[name].says, name).toMatch(reason);
    }
  });

  test('AXI-3038 AXI-3042: the build refuses a tool that deletes, and one that changes data without a dry-run', () => {
    const said = inACopy<Record<string, Said>>(`
said, original, at = {}, definition(), "/api/v1/projects/{id}"
changed = json.loads(json.dumps(original))
changed["paths"][at]["patch"]["x-agent-proposal"]["preview"] = {"kind": "unavailable", "reason": "Nobody wrote it."}
redefine(changed)
said["no_dry_run"] = registry("build")
changed = json.loads(json.dumps(original))
changed["paths"][at]["delete"] = {**changed["paths"][at]["patch"], "operationId": "projects.delete"}
redefine(changed)
write({**{k: v for k, v in manifest("projects.update").items() if k != "contract"}, "id": "projects.delete", "operation": "projects.delete"})
said["deletes"] = registry("build")
remove("projects.delete")
redefine(json.loads(json.dumps(original)))
said["control"] = registry("check")
say(said)`);
    expect(said.control.code, said.control.says).toBe(0);
    expect(said.no_dry_run).toMatchObject({ code: 1, says: expect.stringMatching(/projects\.update: .*dry-run/) });
    expect(said.deletes).toMatchObject({ code: 1, says: expect.stringMatching(/projects\.delete: .*closed to agents/) });
  });

  test('AXI-3038: an operation that changes gives its tool the next version, and the difference names it', () => {
    const said = inACopy<{ before: number; check: Said; build: Said; diff: Said }>(`
import shutil
shutil.copy("src/tools/catalogue.json", "/tmp/before.json")
before, changed = manifest("projects.update")["version"], definition()
changed["paths"]["/api/v1/projects/{id}"]["patch"]["x-agent-proposal"]["inputSchema"]["properties"]["body"]["properties"]["name"]["maxLength"] = 150
redefine(changed)
say({"before": before, "check": registry("check"), "build": registry("build"), "diff": registry("diff", "/tmp/before.json", "src/tools/catalogue.json")})`);
    expect(said.check).toMatchObject({ code: 1, says: expect.stringContaining('projects.update') });
    expect(said.build.code, said.build.says).toBe(0);
    expect(said.diff.says).toBe(`changed  projects.update v${said.before} -> v${said.before + 1}: input_schema`);
  });

  test('AXI-3038: one more manifest is one more tool the service can call, with no code changed', () => {
    const said = inACopy<{ build: Said; diff: Said; loaded: Record<string, string>; unknown: string }>(`
import shutil
shutil.copy("src/tools/catalogue.json", "/tmp/before.json")
write({**{k: v for k, v in manifest("projects.get").items() if k != "contract"}, "id": "projects.read_again", "version": 1})
build, diff = registry("build"), registry("diff", "/tmp/before.json", "src/tools/catalogue.json")
from src.tools import load_catalogue
from src.tools.errors import UnknownToolError
catalogue = load_catalogue()
tool = catalogue.callable_tool("projects_read_again")
try: unknown = catalogue.callable_tool("projects_read_twice").id
except UnknownToolError: unknown = "refused"
say({"build": build, "diff": diff, "loaded": {"id": tool.id, "tier": tool.tier, "told": tool.to_spec().name}, "unknown": unknown})`);
    expect(said.build.code, said.build.says).toBe(0);
    expect(said.diff.says).toBe('added    projects.read_again v1');
    expect(said.loaded).toEqual({ id: 'projects.read_again', tier: 'read', told: 'projects_read_again' });
    expect(said.unknown).toBe('refused');
  });
});
