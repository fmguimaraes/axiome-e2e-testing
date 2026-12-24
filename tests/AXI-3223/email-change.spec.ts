import { type APIRequestContext, expect, type Locator, type Page, request, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { API_BASE_URL } from '../../config/env';
import { API } from '../AXI-3013/harness/reports';

/**
 * AXI-3273: a new email address needs the password and a confirmation from that address (Authentication FR17 to FR24).
 * The mails go to a local catcher (`MAILS_URL`), never to a real address. `SQL_COMMAND` runs one statement in the user
 * database of the stack: the only way to make a link one hour old.
 */
const MAILS_URL = process.env.MAILS_URL?.trim() ?? '';
const SQL_COMMAND = process.env.SQL_COMMAND?.trim() ?? '';
const ADMIN = { email: process.env.E2E_ADMIN_EMAIL ?? '', password: process.env.E2E_ADMIN_PASSWORD ?? '' };
const NO_MAILS = 'needs a stack that sends its mails to a local catcher: set MAILS_URL';
const SOON = { timeout: 15_000 };

interface Mail { to: string[]; subject: string; text: string }
interface Account { id: string; email: string; password: string; name: string }
type Sent = Awaited<ReturnType<APIRequestContext['post']>>;

const address = () => `mail-${randomUUID()}@agents.local`;
const secret = () => `Pass-${randomUUID()}`;
const LINK = /confirm-email\?token=(\w+)/;
const RESET = /forgot-password\?token=(\w+)|reset-password\?token=(\w+)/;

/**
 * Opens a page and waits until it shows `ready`. A development server sends the pages as thousands of files; when one of
 * them is lost on a busy machine, the page stays empty until it is loaded again. So it is loaded up to three times.
 */
async function open(page: Page, path: string, ready: Locator): Promise<void> {
  let loads = 0;
  await expect(async () => {
    loads += 1;
    if (loads > 1) console.warn(`${path.split('?')[0]} stayed blank and was loaded again: load ${loads}`);
    await page.goto(path);
    await expect(ready).toBeVisible({ timeout: 60_000 });
  }).toPass({ timeout: 180_000 });
}

test.describe('Changing the email address of an account', () => {
  test.skip(!MAILS_URL, NO_MAILS);
  let door: APIRequestContext;
  let administrator: string;

  test.beforeAll(async () => {
    if (!MAILS_URL) return;
    door = await request.newContext({ baseURL: API_BASE_URL });
    administrator = (await tokens(ADMIN)).accessToken;
  });
  test.afterAll(() => door?.dispose());

  const post = (path: string, data: object) => door.post(`${API}/auth/${path}`, { data });
  const signIn = (who: { email: string; password: string }) => post('login', { email: who.email, password: who.password });
  const saveProfile = (token: string, data: object) =>
    door.patch(`${API}/auth/profile`, { data, headers: { Authorization: `Bearer ${token}` } });
  const confirm = (token: string) => post('confirm-email-change', { token });
  const answerOf = async (sent: Sent) => ({ status: sent.status(), body: withoutTime((await sent.json()) as object) });

  async function tokens(who: { email: string; password: string }) {
    const sent = await signIn(who);
    expect(sent.ok(), `sign-in: ${sent.status()}`).toBe(true);
    return (await sent.json()) as { accessToken: string; refreshToken: string };
  }

  async function newAccount(): Promise<Account> {
    const made = { email: address(), password: secret(), name: `Ada ${randomUUID().slice(0, 8)}` };
    const headers = { Authorization: `Bearer ${administrator}` };
    const data = { email: made.email, password: made.password, firstName: made.name, lastName: 'Test' };
    const sent = await door.post(`${API}/users`, { data, headers });
    expect(sent.status(), await sent.text()).toBe(201);
    return { ...made, id: ((await sent.json()) as { id: string }).id };
  }

  async function mailsTo(to: string, about: RegExp): Promise<Mail[]> {
    const all = (await (await fetch(MAILS_URL)).json()) as Mail[];
    return all.filter((mail) => mail.to.includes(to) && `${mail.subject}\n${mail.text}`.search(about) >= 0);
  }
  async function tokenSentTo(to: string, link: RegExp): Promise<string> {
    await expect.poll(async () => (await mailsTo(to, link)).length, SOON).toBeGreaterThan(0);
    const [, first, second] = link.exec((await mailsTo(to, link)).at(-1)!.text)!;
    return first ?? second;
  }

  /** The person asks for a new address, with their password; gives the address and the secret of its link. */
  async function asked(who: Account): Promise<{ email: string; link: string; session: { accessToken: string; refreshToken: string } }> {
    const [session, email] = [await tokens(who), address()];
    const sent = await saveProfile(session.accessToken, { email, currentPassword: who.password });
    expect(sent.status(), await sent.text()).toBe(200);
    return { email, link: await tokenSentTo(email, LINK), session };
  }

  test('AC1, FR17 — an open session without the password cannot take the account over', async () => {
    const owner = await newAccount();
    const { accessToken } = await tokens(owner);
    const theirs = address();
    for (const currentPassword of [undefined, '', secret()]) {
      const sent = await saveProfile(accessToken, { email: theirs, firstName: 'Taken', currentPassword });
      expect(sent.status()).toBe(400);
    }
    expect((await post('request-password-reset', { email: theirs })).ok()).toBe(true);
    // The owner's own reset mail, asked for later, has arrived: one for the other address would have too.
    await post('request-password-reset', { email: owner.email });
    await tokenSentTo(owner.email, RESET);
    expect(await mailsTo(theirs, /./)).toEqual([]);
    const me = await door.get(`${API}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
    expect(await me.json()).toMatchObject({ email: owner.email, firstName: owner.name });
  });

  test('AC2, FR18 — until it is confirmed the old address signs in and gets reset links, and the new one does neither', async () => {
    const owner = await newAccount();
    const { email } = await asked(owner);
    expect((await signIn(owner)).ok()).toBe(true);
    expect((await signIn({ ...owner, email })).status()).toBe(401);
    expect((await post('request-password-reset', { email })).ok()).toBe(true);
    await post('request-password-reset', { email: owner.email });
    await tokenSentTo(owner.email, RESET);
    expect(await mailsTo(email, RESET)).toEqual([]);
  });

  test('FR18, FR20 — of a reset link and a confirmation at the same moment one counts and the other is refused', async () => {
    const owner = await newAccount();
    const { email, link } = await asked(owner);
    await post('request-password-reset', { email: owner.email });
    const reset = await tokenSentTo(owner.email, RESET);
    const password = secret();

    const [used, confirmed] = await Promise.all([
      post('reset-password', { token: reset, newPassword: password }),
      confirm(link),
    ]);

    // Mostly the confirmation wins, since the new password is hashed first.
    const reached = [used.status(), confirmed.status()];
    expect([[400, 200], [200, 400]], await used.text()).toContainEqual(reached);
    const kept = used.ok() ? { email: owner.email, password } : { email, password: owner.password };
    expect((await signIn(kept)).ok()).toBe(true);
    expect((await signIn({ ...kept, password: used.ok() ? owner.password : password })).ok()).toBe(false);
  });

  test('AC3, FR18, FR20 — confirmed, the new address counts, and old reset links, sessions and the link itself do not', async () => {
    const owner = await newAccount();
    await post('request-password-reset', { email: owner.email });
    const reset = await tokenSentTo(owner.email, RESET);
    const { email, link, session } = await asked(owner);
    expect((await confirm(link)).status()).toBe(200);
    expect((await signIn({ ...owner, email })).ok()).toBe(true);
    expect((await signIn(owner)).status()).toBe(401);
    expect((await post('reset-password', { token: reset, newPassword: secret() })).status()).toBe(400);
    expect((await post('refresh', { refreshToken: session.refreshToken })).status()).toBe(401);
    expect((await confirm(link)).status()).toBe(400);
  });

  test('AC3, EC5 — an access token from before the change still answers, cannot be renewed, and names its end within 15 minutes', async () => {
    const owner = await newAccount();
    const { link, session } = await asked(owner);
    expect((await confirm(link)).status()).toBe(200);
    const me = await door.get(`${API}/auth/me`, { headers: { Authorization: `Bearer ${session.accessToken}` } });
    expect(me.status()).toBe(200);
    expect((await post('refresh', { refreshToken: session.refreshToken })).status()).toBe(401);
    const { iat, exp } = JSON.parse(Buffer.from(session.accessToken.split('.')[1], 'base64url').toString()) as { iat: number; exp: number };
    expect(exp - iat).toBe(15 * 60);
  });

  test('AC4, FR19 — the old address is told, without the new one and without a link', async () => {
    const owner = await newAccount();
    const { email } = await asked(owner);
    await expect.poll(async () => (await mailsTo(owner.email, /was requested/)).length, SOON).toBe(1);
    const [notice] = await mailsTo(owner.email, /was requested/);
    expect(notice.text).toContain('change your password');
    expect(notice.text).not.toContain(email);
    expect(notice.text).not.toMatch(/token=/);
  });

  test('AC5, FR21 — an address of another account gets the same answer, and no mail', async () => {
    const [owner, other] = [await newAccount(), await newAccount()];
    const { accessToken } = await tokens(owner);
    const ask = async (email: string) => answerOf(await saveProfile(accessToken, { email, currentPassword: owner.password }));
    const taken = await ask(other.email);
    const free = await ask(address());
    expect(withoutTimestamps(taken)).toEqual(withoutTimestamps(free));
    // Both notices have arrived; a mail to the other account would have been sent with the first.
    await expect.poll(async () => (await mailsTo(owner.email, /was requested/)).length, SOON).toBe(2);
    const theirs = (await mailsTo(other.email, /./)).map(({ subject }) => subject);
    expect(theirs, 'only the mail of the day the account was made').toEqual(['Welcome to Axiome']);
    expect((await signIn(other)).ok()).toBe(true);
  });

  test('AC6, FR22 — the audit log has the request and the change, by account id, without an address', async () => {
    const owner = await newAccount();
    const { email, link } = await asked(owner);
    const headers = { Authorization: `Bearer ${administrator}` };
    const entries = async () => {
      const sent = await door.get(`${API}/audit-logs/admin/cross-tenant?resourceId=${owner.id}&limit=100`, { headers });
      expect(sent.status(), await sent.text()).toBe(200);
      const { logs } = (await sent.json()) as { logs: Array<Record<string, unknown>> };
      return logs.filter(({ action }) => String(action).startsWith('account.email_change'));
    };
    const actions = async () => (await entries()).map(({ action }) => action).sort();
    await expect.poll(actions, SOON).toEqual(['account.email_change_requested']);
    expect((await confirm(link)).status()).toBe(200);
    await expect.poll(actions, SOON).toEqual(['account.email_change_requested', 'account.email_changed']);
    for (const entry of await entries()) {
      expect(entry).toMatchObject({ resource: 'user_account', resourceId: owner.id, userId: owner.id });
      expect(Date.now() - Date.parse(String(entry.timestamp ?? entry.createdAt))).toBeLessThan(120_000);
      expect(JSON.stringify(entry)).not.toMatch(/@/);
    }
  });

  test('AC2, AC3, AC7 — on the pages: the profile asks for the password, and the link asks for a click', async ({ page }) => {
    test.skip(!process.env.BASE_URL, 'needs the pages: set BASE_URL');
    test.setTimeout(420_000);
    const [owner, email] = [await newAccount(), address()];
    await open(page, '/login', page.getByPlaceholder('your-email@company.com'));
    await page.getByPlaceholder('your-email@company.com').fill(owner.email);
    await page.getByPlaceholder('••••••••••••').fill(owner.password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).not.toHaveURL(/login/);
    await open(page, '/profile', page.getByPlaceholder('John'));

    const password = page.getByLabel(/Current password, to change your email/);
    await page.getByPlaceholder('John').fill('Grace');
    await expect(password).toHaveCount(0);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Profile updated successfully!')).toBeVisible();

    await page.getByLabel('Email', { exact: true }).fill(email);
    await password.fill(owner.password);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByRole('status')).toContainText(`you keep signing in with ${owner.email}`);

    const button = page.getByRole('button', { name: 'Confirm this address' });
    const link = `/confirm-email?token=${await tokenSentTo(email, LINK)}`;
    await open(page, link, button);
    expect((await signIn(owner)).ok(), 'opening the link changes nothing').toBe(true);
    await button.click();
    await expect(page.getByRole('status')).toContainText('Your email address has changed');
    expect((await signIn({ ...owner, email })).ok()).toBe(true);
    expect((await signIn(owner)).status()).toBe(401);

    await open(page, link, button);
    await button.click();
    await expect(page.getByRole('alert')).toContainText('invalid or has expired');
  });

  test('AC7, FR23 — a new name alone needs no password', async () => {
    const owner = await newAccount();
    const { accessToken } = await tokens(owner);
    // The Profile page sends the unchanged address too, also the one built before this change.
    for (const data of [{ firstName: 'Grace' }, { firstName: 'Joan', lastName: 'Test', email: owner.email }]) {
      const sent = await saveProfile(accessToken, data);
      expect(sent.status()).toBe(200);
      expect(await sent.json()).toMatchObject({ firstName: data.firstName, email: owner.email });
    }
    expect((await post('refresh', { refreshToken: (await tokens(owner)).refreshToken })).ok()).toBe(true);
  });

  test('AC8, EC1, FR18 — an unknown, a used, a replaced, a cancelled and an expired link get one answer', async () => {
    test.skip(!SQL_COMMAND, 'an expired link needs SQL_COMMAND: nobody waits an hour');
    const answers = { unknown: await answerOf(await confirm('0'.repeat(64))) } as Record<string, object>;

    const used = await asked(await newAccount());
    expect((await confirm(used.link)).status()).toBe(200);
    answers.used = await answerOf(await confirm(used.link));

    const twice = await newAccount();
    const replaced = await asked(twice);
    await asked(twice);
    answers.replaced = await answerOf(await confirm(replaced.link));

    const changes = await newAccount();
    const cancelled = await asked(changes);
    const password = { currentPassword: changes.password, newPassword: secret() };
    const headers = { Authorization: `Bearer ${cancelled.session.accessToken}` };
    expect((await door.post(`${API}/auth/change-password`, { data: password, headers })).ok()).toBe(true);
    answers.cancelled = await answerOf(await confirm(cancelled.link));

    const late = await newAccount();
    const expired = await asked(late);
    sql(`UPDATE email_change_requests SET expires_at = now() - interval '1 second' WHERE user_id = '${late.id}'`);
    answers.expired = await answerOf(await confirm(expired.link));
    expect((await signIn(late)).ok(), 'the address has not changed').toBe(true);

    expect(answers.unknown).toMatchObject({ status: 400 });
    for (const [which, answer] of Object.entries(answers)) expect(answer, which).toEqual(answers.unknown);
  });

  test('FR18 — a request sent while the password is being changed does not survive the change', async () => {
    test.skip(!SQL_COMMAND, 'needs SQL_COMMAND to see that no request is left');
    for (let round = 0; round < 4; round += 1) {
      const owner = await newAccount();
      const { accessToken } = await tokens(owner);
      // Somebody at an open session who knows the old password asks without a pause.
      // Six at a time: each one compares a password, which is slow by design, so more would only wait in line.
      const asking: Array<Promise<number>> = [];
      let open = 0;
      const ask = async () => {
        open += 1;
        const sent = await saveProfile(accessToken, { email: address(), currentPassword: owner.password });
        open -= 1;
        return sent.status();
      };
      const timer = setInterval(() => { if (open < 6) asking.push(ask()); }, 40);
      const data = { currentPassword: owner.password, newPassword: secret() };
      const changed = await door.post(`${API}/auth/change-password`, { data, headers: { Authorization: `Bearer ${accessToken}` } });
      clearInterval(timer);
      asking.push(ask());
      expect(changed.status()).toBe(200);
      const statuses = await Promise.all(asking);
      expect(statuses, 'some were on their way when the password changed').toContain(400);
      expect(statuses.filter((status) => ![200, 400].includes(status)), 'none broke off').toEqual([]);
      expect(sql(`SELECT count(*) FROM email_change_requests WHERE user_id = '${owner.id}'`)).toBe('0');
      expect((await signIn({ ...owner, password: data.newPassword })).ok(), 'the owner keeps the account').toBe(true);
    }
  });

  test('AC5, FR21 — the address of another account in capitals gets the same answer, and no link', async () => {
    const [owner, other] = [await newAccount(), await newAccount()];
    const { accessToken } = await tokens(owner);
    const capitals = other.email.toUpperCase();
    expect((await saveProfile(accessToken, { email: capitals, currentPassword: owner.password })).status()).toBe(200);
    // The link to a free address, asked for later, has arrived: one for the capitals would have too.
    await asked(owner);
    expect(await mailsTo(capitals, LINK)).toEqual([]);
  });

  test('FR18, EC2 — two people ask for the same free address: the first to confirm has it, the other keeps the old one', async () => {
    const [first, second] = [await newAccount(), await newAccount()];
    const email = address();
    const links: string[] = [];
    for (const who of [first, second]) {
      const { accessToken } = await tokens(who);
      expect((await saveProfile(accessToken, { email, currentPassword: who.password })).status()).toBe(200);
      await expect.poll(async () => (await mailsTo(email, LINK)).length, SOON).toBe(links.length + 1);
      links.push(LINK.exec((await mailsTo(email, LINK)).at(-1)!.text)![1]);
    }
    expect((await confirm(links[0])).status()).toBe(200);
    expect((await confirm(links[1])).status()).toBe(400);
    expect((await signIn({ ...first, email })).ok()).toBe(true);
    expect((await signIn(second)).ok()).toBe(true);
  });

  test('FR18, EC3 — the link of an account that was suspended in the meantime is refused', async () => {
    test.skip(!SQL_COMMAND, 'needs SQL_COMMAND to suspend the account and to read its address');
    const owner = await newAccount();
    const { link } = await asked(owner);
    sql(`UPDATE users SET status = 'SUSPENDED' WHERE id = '${owner.id}'`);
    expect((await confirm(link)).status()).toBe(400);
    expect(sql(`SELECT email FROM users WHERE id = '${owner.id}'`)).toBe(owner.email);
  });

  test('FR18, EC4 — a confirmation mail that cannot be sent changes nothing, and the failure is recorded', async () => {
    test.skip(!SQL_COMMAND, 'needs SQL_COMMAND to read what was recorded');
    const owner = await newAccount();
    const { accessToken } = await tokens(owner);
    // The local catcher refuses mails to addresses that start with “refused-”.
    const sent = await saveProfile(accessToken, { email: `refused-${address()}`, currentPassword: owner.password });
    expect(sent.status(), 'the answer does not show it').toBe(200);
    const recorded = () => sql(`SELECT email_dispatched || ' ' || (email_dispatch_error <> '') FROM email_change_requests WHERE user_id = '${owner.id}'`);
    await expect.poll(recorded, SOON).toBe('false true');
    expect(sql(`SELECT email_dispatch_error FROM email_change_requests WHERE user_id = '${owner.id}'`)).not.toMatch(/token=\w{8}/);
    expect((await signIn(owner)).ok()).toBe(true);
  });

  test('NFR9 — the database holds the link of nobody', async () => {
    test.skip(!SQL_COMMAND, 'needs SQL_COMMAND to read the stored row');
    const owner = await newAccount();
    const { link } = await asked(owner);
    const row = sql(`SELECT row_to_json(r) FROM email_change_requests r WHERE user_id = '${owner.id}'`);
    expect(row).toContain(owner.id);
    expect(row).not.toContain(link);
  });

  // Last: it uses up the minute's confirmations of this address.
  test('AC9, FR24 — many confirmations in a minute are refused, and other routes still answer', async () => {
    const statuses: number[] = [];
    for (let call = 0; call < 40; call += 1) statuses.push((await confirm(`guess-${call}`)).status());
    expect(new Set(statuses)).toEqual(new Set([400, 429]));
    expect(statuses.at(-1)).toBe(429);
    expect((await signIn(ADMIN)).ok()).toBe(true);
  });
});

/** One statement in the database of the users, in its own schema. */
function sql(statement: string): string {
  const [command, ...args] = SQL_COMMAND.split(' ');
  return execFileSync(command, [...args, statement], { encoding: 'utf8' }).trim();
}

/** The error body carries its time and path; neither says anything about the link. */
function withoutTime(body: object): object {
  return Object.fromEntries(Object.entries(body).filter(([key]) => !['timestamp', 'requestId', 'correlationId'].includes(key)));
}
function withoutTimestamps(answer: { status: number; body: object }): object {
  return { ...answer, body: Object.fromEntries(Object.entries(answer.body).filter(([key]) => key !== 'updatedAt')) };
}
