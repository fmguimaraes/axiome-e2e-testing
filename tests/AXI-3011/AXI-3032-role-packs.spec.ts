import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';
import { administrator, API, runBody } from '../AXI-3006/harness/runs';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from '../AXI-3019/harness/drawer';
import { deletedRoleInPack, keepingPacks, PACK, packsOf, setPack, Writer, WRITER_SKILLS } from './harness/writer';

/** AXI-3032 (epic AXI-3011). Scenarios and how to run them: `tests/AXI-3011/SCENARIOS.md`. */
const EVERYONE = ['ask-about-this-project', 'update-this-project'];

const packOnPage = (page: Page, id = PACK) => page.getByTestId(`agent-role-pack-${id}`);

test.describe('Role packs', { tag: ['@SI-085', '@SI-010', '@SI-011', '@SI-031'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 90_000 });
  let writer: Writer;

  test.beforeAll(async () => {
    if (PASSWORD) writer = await Writer.join();
  });
  test.afterAll(() => writer?.leave());

  const saysPack = async (id = PACK) => {
    const admin = await administrator();
    const found = (await packsOf(admin)).find((pack) => pack.id === id)!;
    await admin.api.dispose();
    return found;
  };

  test('AXI-3032: an administrator gives a pack to a role on the page, and only then the people of that role are offered its skills', async ({ page }) => {
    await keepingPacks(async (_, before) => {
      expect(await writer.skillIds()).toEqual(EVERYONE);
      await openAs(page, 'admin', '/agents/role-packs');
      const box = packOnPage(page).getByRole('checkbox', { name: writer.roleName });
      await expect(box).not.toBeChecked();
      await box.check();
      await packOnPage(page).getByRole('button', { name: 'Save roles' }).click();
      await expect(page.getByText('The roles are saved')).toBeVisible();
      expect(await writer.skillIds()).toEqual(expect.arrayContaining([...EVERYONE, ...WRITER_SKILLS]));
      expect(await writer.skillIds(), 'a skill of a pack given to other roles').not.toContain('run-planned-analyses');
      const others = before.find(({ id }) => id === PACK)!.roleIds;
      expect((await saysPack()).roleIds.sort()).toEqual([...others, writer.roleId].sort());

      await page.reload();
      await expect(box).toBeChecked();
      await box.uncheck();
      await packOnPage(page).getByRole('button', { name: 'Save roles' }).click();
      await expect.poll(writer.skillIds).toEqual(EVERYONE);
    });
  });

  test('AXI-3032: a pack that is turned off offers its skills to nobody and starts no run, and keeps its roles for when it is on again', async ({ page }) => {
    const { api, place } = writer.person;
    const ask = () => api.post(`${API}/agent-runs`, { data: runBody(place.projectId, 'ask', 'verify-report', 'Verify the report') });
    await keepingPacks(async (admin, before) => {
      const pack = before.find(({ id }) => id === PACK)!;
      const roleIds = [...pack.roleIds, writer.roleId];
      await setPack(admin, { id: PACK, enabled: true, roleIds });
      expect(await writer.skillIds()).toContain('verify-report');
      await openAs(page, 'admin', '/agents/role-packs');
      await packOnPage(page).getByRole('button', { name: 'Turn off Medical writer' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Turn off', exact: true }).click();
      await expect(packOnPage(page).getByText('Off', { exact: true })).toBeVisible();
      expect(await writer.skillIds()).toEqual(EVERYONE);
      const refused = await ask();
      expect(refused.status()).toBe(409);
      expect(await refused.json()).toMatchObject({ details: { code: 'skill_unavailable', reason: 'skill_pack_disabled' } });
      expect(await saysPack()).toMatchObject({ enabled: false });

      await packOnPage(page).getByRole('button', { name: 'Turn on Medical writer' }).click();
      await expect(packOnPage(page).getByText('On', { exact: true })).toBeVisible();
      expect(await writer.skillIds()).toEqual(expect.arrayContaining(WRITER_SKILLS));
      expect((await saysPack()).roleIds.sort()).toEqual(roleIds.sort());
      expect((await ask()).status()).toBe(201);
      await writer.endRuns();
    });
  });

  test('AXI-3032: saving the roles of a pack, turning it off and on are counted once each, with a count of roles and never which', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    await serveWithEvents(page);
    const tracked = trackedOn(page, 'role_pack_');
    await keepingPacks(async (admin, before) => {
      const pack = before.find(({ id }) => id === PACK)!;
      await setPack(admin, { ...pack, enabled: true });
      await openAs(page, 'admin', '/agents/role-packs');
      await packOnPage(page).getByRole('checkbox', { name: writer.roleName }).check();
      await packOnPage(page).getByRole('button', { name: 'Save roles' }).click();
      await expect(page.getByText('The roles are saved')).toBeVisible();
      await packOnPage(page).getByRole('button', { name: 'Turn off Medical writer' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Turn off', exact: true }).click();
      await expect(packOnPage(page).getByText('Off', { exact: true })).toBeVisible();
      await packOnPage(page).getByRole('button', { name: 'Turn on Medical writer' }).click();
      await expect(packOnPage(page).getByText('On', { exact: true })).toBeVisible();
      await expect.poll(() => tracked.map(({ event }) => event), { timeout: 30_000 }).toContain('role_pack_enabled');

      const props = { org_id: admin.place.organizationId, pack_id: PACK };
      expect(tracked.map(({ event, actor_role: role, props: said }) => ({ event, role, said }))).toEqual([
        { event: 'role_pack_roles_mapped', role: 'admin', said: { ...props, role_count: pack.roleIds.length + 1 } },
        { event: 'role_pack_disabled', role: 'admin', said: props },
        { event: 'role_pack_enabled', role: 'admin', said: props },
      ]);
      const sent = JSON.stringify(tracked);
      for (const secret of [writer.roleId, writer.roleName, ...pack.roleIds]) expect(sent).not.toContain(secret);
    });
  });

  test('AXI-3032: a pack can still be turned off after one of its roles was deleted', async ({ page }) => {
    await keepingPacks(async (admin) => {
      await openAs(page, 'admin', '/agents/role-packs');
      const turnOff = async () => {
        await packOnPage(page).getByRole('button', { name: 'Turn off Medical writer' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Turn off', exact: true }).click();
        await expect(packOnPage(page).getByText('Off', { exact: true })).toBeVisible();
      };
      await turnOff();
      await packOnPage(page).getByRole('button', { name: 'Turn on Medical writer' }).click();
      await expect(packOnPage(page).getByText('On', { exact: true })).toBeVisible();
      await deletedRoleInPack(admin);
      await page.reload();
      await turnOff();
    });
  });

  test('AXI-3032: the pack for everyone needs no role and takes none, and an unknown pack or role is refused', async () => {
    await keepingPacks(async ({ api }) => {
      const at = (id: string) => `${API}/agents/role-packs/${id}`;
      const withRole = await api.put(at('everyone'), { data: { enabled: true, roleIds: [writer.roleId] } });
      expect(withRole.status()).toBe(409);
      expect(await writer.skillIds()).toEqual(EVERYONE);
      expect((await api.put(at('everyone'), { data: { enabled: false, roleIds: [] } })).status()).toBe(200);
      expect(await writer.skillIds()).toEqual([]);
      expect((await api.put(at('everyone'), { data: { enabled: true, roleIds: [] } })).status()).toBe(200);
      expect(await writer.skillIds()).toEqual(EVERYONE);
      expect((await api.put(at('no-such-pack'), { data: { enabled: true, roleIds: [] } })).status()).toBe(404);
      const nobody = '00000000-0000-4000-8000-000000000000';
      expect((await api.put(at(PACK), { data: { enabled: true, roleIds: [nobody] } })).status()).toBe(400);
      expect((await saysPack()).roleIds).not.toContain(nobody);
    });
  });

  test('AXI-3032: a person who uses agents and does not administer them neither reads nor sets the packs', async ({ page }) => {
    const { api } = writer.person;
    const before = await saysPack();
    expect((await api.get(`${API}/agents/skills`)).status()).toBe(200);
    expect((await api.get(`${API}/agents/role-packs`)).status()).toBe(403);
    expect((await api.put(`${API}/agents/role-packs/${PACK}`, { data: { enabled: false, roleIds: [] } })).status()).toBe(403);
    expect(await saysPack()).toEqual(before);
    await openAs(page, writer.who, '/agents/role-packs');
    await expect(page.getByTestId('assistant-toggle')).toBeVisible();
    await expect(packOnPage(page)).toHaveCount(0);
  });
});
