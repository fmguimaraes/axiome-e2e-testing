import { expect, test, type APIResponse } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { addressOf, NO_STACK, openAs, PASSWORD, signIn, type Person } from '../AXI-3009/harness/agents-local';
import { API, read, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { changePassword, identityOf, inventedPassword, NEW_NAME, newcomer, removeNewcomers, sendSignature, signatureOf, signOnPage, type Counts, type Identity } from './harness/signing';

/**
 * AXI-3269, AXI-3270, AXI-3273: a signature is given by the holder of the account and by nobody else who is at its session.
 * Every test makes an account of its own, and deletes it: refused passwords pause the account they are tried with.
 */
const HEADING = '8 Extent of Exposure';
const NAME = 'Nora Newcomer';
interface Section { sectionAnchor: string; path: string[]; contentHash: string; counts: Counts | null; state: string; signoff: { printedName: string; meaning: string } | null }
interface Refusal { message: string; details: { code: string; pausedUntil?: string } }

test.describe('Who signs is confirmed for every signature', { tag: ['@SI-010', '@SI-011', '@SI-088', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  test.afterEach(removeNewcomers);

  /** A checked report of a new person. `isOwn`: the person has replaced the password the administrator gave. */
  async function toSign(title: string, { isOwn = true, name = NEW_NAME as Partial<typeof NEW_NAME> } = {}): Promise<{ space: ReportSpace; person: Person; password: string }> {
    const given = inventedPassword();
    const person = await newcomer(given, name);
    const password = isOwn ? inventedPassword() : given;
    if (isOwn) await changePassword(person.who, given, password);
    const space = await ReportSpace.open(person, title);
    const [report, tables] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    await space.verify(report.id, tables.id);
    return { space, person, password };
  }

  const overview = (space: ReportSpace) => space.get<{ signableRunId: string; sections: Section[] }>('/section-signoffs');
  const sectionOf = async (space: ReportSpace) => (await overview(space)).sections.find(({ path }) => path.at(-1) === HEADING)!;
  async function attempt(space: ReportSpace, typed: Partial<Identity>): Promise<APIResponse> {
    const { signableRunId } = await overview(space);
    const { sectionAnchor, contentHash, counts } = await sectionOf(space);
    return space.person.api.post(space.path('/section-signoffs'), { data: { runId: signableRunId, sectionAnchor, contentHash, acknowledgedCounts: counts, meaning: 'reviewer', ...typed } });
  }
  const refusalOf = async (answer: APIResponse, status = 403) => (await read<Refusal>(Promise.resolve(answer), status)).details;

  test('FR19 EC8 AXI-3270 — a password that someone else gave does not sign; the person is sent to change it, and then signs', async ({ page }) => {
    const { space, person, password: given } = await toSign('Given password', { isOwn: false });
    await space.open(page, person.who, '?tab=signoff', given);
    const signing = page.url();
    const dialog = await sendSignature(page, HEADING, identityOf(person, given));
    await expect(dialog).toContainText('We do not know that you chose this password yourself.');
    expect((await sectionOf(space)).state).toBe('unsigned');

    await dialog.getByRole('link', { name: 'Change your password' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    const own = inventedPassword();
    await page.getByPlaceholder('Enter current password').fill(given);
    await page.getByPlaceholder('Enter new password').fill(own);
    await page.getByPlaceholder('Confirm new password').fill(own);
    await page.getByRole('button', { name: 'Change Password' }).click();
    await expect(page.getByText('Password changed successfully!')).toBeVisible();

    await page.goto(signing);
    await signOnPage(page, HEADING, identityOf(person, own));
    await expect(page.getByTestId('signoff-row').filter({ hasText: HEADING }).getByTestId('signature-mark')).toHaveText(signatureOf(NAME, 'Reviewer'));
  });

  test('AC10 FR19 AXI-3270 — a wrong password signs nothing and logs nobody out, and nothing typed is kept', async ({ page }) => {
    const { space, person, password } = await toSign('Wrong password');
    await space.open(page, person.who, '?tab=signoff', password);
    const dialog = await sendSignature(page, HEADING, identityOf(person, inventedPassword()));
    await expect(dialog).toContainText('The email address or the password is not right.');
    await expect(dialog.getByLabel('Password'), 'the dialog stays open and forgets the password').toHaveValue('');
    expect((await sectionOf(space)).state).toBe('unsigned');

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await signOnPage(page, HEADING, identityOf(person, password));
    await page.getByRole('button', { name: 'Sign 7.1 Primary Endpoint' }).click();
    for (const label of ['Email address', 'Password']) await expect(dialog.getByLabel(label), 'asked for again, never filled in').toHaveValue('');
    await expect(dialog.getByRole('radio', { checked: true }), 'no meaning is chosen for the person').toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Sign this section' })).toBeDisabled();
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(kept.includes(password), 'the browser keeps no password').toBe(false);
  });

  test('FR19 AC10 AXI-3269 — without both, or with the address of someone else, nothing is signed', async () => {
    const { space, person, password } = await toSign('Not the holder');
    expect((await refusalOf(await attempt(space, {}), 400)).code).toBe('SIGNING_CONFIRMATION_MISSING');
    expect((await refusalOf(await attempt(space, { email: addressOf(person.who) }), 400)).code).toBe('SIGNING_CONFIRMATION_MISSING');
    expect((await refusalOf(await attempt(space, { email: addressOf('scientist'), password: PASSWORD }))).code, 'the right password of another account').toBe('SIGNING_OTHER_ADDRESS');
    expect((await sectionOf(space)).state).toBe('unsigned');
    expect((await attempt(space, identityOf(person, password))).status()).toBe(201);
  });

  test('FR22 AXI-3269 AXI-3270 — five refusals pause signing for the account; it can still read, and the administrators are told', async ({ page }) => {
    const { space, person, password } = await toSign('Paused');
    const administrator = await signatory();
    for (let refused = 1; refused <= 5; refused += 1)
      expect((await refusalOf(await attempt(space, identityOf(person, inventedPassword())))).code, `refusal ${refused}`).toBe('SIGNING_WRONG_CREDENTIALS');

    const fifth = Date.now();
    const { code, pausedUntil } = await refusalOf(await attempt(space, identityOf(person, password)));
    expect(code, 'the right password comes too late').toBe('SIGNING_PAUSED');
    const seconds = (Date.parse(pausedUntil!) - fifth) / 1000;
    expect(Math.abs(seconds - 15 * 60), `the pause ends 15 minutes after the fifth refusal, not ${seconds} seconds`).toBeLessThan(20);

    // Signing in and reading go on.
    await space.open(page, person.who, '?tab=signoff', password);
    const dialog = await sendSignature(page, HEADING, identityOf(person, password));
    await expect(dialog).toContainText(/Signing is paused for your account until .*\d{2}:\d{2}/);
    expect((await sectionOf(space)).state).toBe('unsigned');

    const { id } = await read<{ id: string }>(person.api.get(`${API}/auth/me`));
    const notices = async () => (await read<{ items: Array<{ kind: string; actorId: string }> }>(administrator.api.get(`${API}/notifications?limit=20`))).items
      .filter(({ kind, actorId }) => kind === 'signing_paused' && actorId === id);
    await expect.poll(async () => (await notices()).length, { timeout: 30_000 }).toBe(1);
    await administrator.api.dispose();
  });

  test('FR22 AXI-3269 AXI-3270 — wrong passwords on the profile page count with those of signing; the page says until when, and the rest goes on', async ({ page }) => {
    const { space, person, password } = await toSign('Paused on the profile');
    const guess = () => ({ currentPassword: inventedPassword() });
    const attempts = [
      () => person.api.post(`${API}/auth/change-password`, { data: { ...guess(), newPassword: inventedPassword() } }),
      () => person.api.patch(`${API}/auth/profile`, { data: { ...guess(), email: `taken-${randomUUID()}@agents.local` } }),
    ];
    for (const send of [...attempts, ...attempts]) expect((await send()).status(), 'a wrong password').toBe(400);

    await openAs(page, person.who, '/profile', password);
    const own = inventedPassword();
    const change = async (current: string) => {
      await page.getByPlaceholder('Enter current password').fill(current);
      await page.getByPlaceholder('Enter new password').fill(own);
      await page.getByPlaceholder('Confirm new password').fill(own);
      await page.getByRole('button', { name: 'Change Password' }).click();
    };
    const until = /You cannot change your password or email address, or sign, until .*\d{2}:\d{2}/;
    const reason = page.getByText('Too many wrong passwords were typed.');
    await change(inventedPassword());
    await expect(reason, 'the fifth').toContainText('Current password is incorrect.');
    await expect(reason).toContainText(until);
    await change(password);
    await expect(reason, 'the right password comes too late').not.toContainText('incorrect');
    await expect(reason).toContainText(until);

    await page.getByLabel('Email', { exact: true }).fill(`other-${randomUUID()}@agents.local`);
    await page.getByLabel(/Current password, to change your email/).fill(password);
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(reason, 'said for the address as well').toHaveCount(2);
    expect((await refusalOf(await attempt(space, identityOf(person, password)))).code).toBe('SIGNING_PAUSED');

    // Signing in, reading and asking for a reset link go on; the password is still the old one.
    await (await signIn(person.who, {}, password)).dispose();
    expect((await sectionOf(space)).state).toBe('unsigned');
    expect((await person.api.post(`${API}/auth/request-password-reset`, { data: { email: addressOf(person.who) } })).ok()).toBe(true);
  });

  test('FR19 AC10 AXI-3273 — whoever finds a session open cannot make the account theirs and sign with it', async () => {
    const { space, person, password } = await toSign('Open session');
    const session = person.api;
    const theirs = `taken-${randomUUID()}@agents.local`;
    for (const guess of [{}, { currentPassword: inventedPassword() }]) {
      const answer = await session.patch(`${API}/auth/profile`, { data: { email: theirs, ...guess } });
      expect(answer.status(), 'another address needs the password').toBe(400);
    }
    expect((await read<{ email: string }>(session.get(`${API}/auth/me`))).email).toBe(addressOf(person.who));

    // Asking for a reset link says the same for every address. It goes to no address that is not the account's.
    const reset = await session.post(`${API}/auth/request-password-reset`, { data: { email: theirs } });
    expect(await read<{ message: string }>(Promise.resolve(reset))).toMatchObject({ message: expect.stringMatching(/if the email exists/i) });
    const chosen = inventedPassword();
    const change = await session.post(`${API}/auth/change-password`, { data: { currentPassword: inventedPassword(), newPassword: chosen } });
    expect(change.status(), 'another password needs the present one').toBe(400);

    expect((await refusalOf(await attempt(space, { email: theirs, password: chosen }))).code).toBe('SIGNING_OTHER_ADDRESS');
    expect((await refusalOf(await attempt(space, identityOf(person, chosen)))).code).toBe('SIGNING_WRONG_CREDENTIALS');
    expect((await sectionOf(space)).state).toBe('unsigned');

    await (await signIn(person.who, {}, password)).dispose();
    expect((await attempt(space, identityOf(person, password))).status(), 'the holder still signs').toBe(201);

    // The refusals above were about the password: with the right one the holder may ask for another address.
    const asked = await session.patch(`${API}/auth/profile`, { data: { email: theirs, currentPassword: password } });
    expect(asked.status(), 'the right password is accepted').toBe(200);
    expect((await read<{ email: string }>(session.get(`${API}/auth/me`))).email, 'the new address must be confirmed first').toBe(addressOf(person.who));
  });

  test('FR19 EC6 AXI-3269 AXI-3270 — an account without a last name is told so, and signs once the profile has one', async ({ page }) => {
    const { space, person, password } = await toSign('No last name', { name: { firstName: NEW_NAME.firstName } });
    await space.open(page, person.who, '?tab=signoff', password);
    const dialog = await sendSignature(page, HEADING, identityOf(person, password));
    await expect(dialog).toContainText('Your account lacks a first or a last name.');
    await expect(dialog.getByRole('link', { name: 'Open your profile' })).toHaveAttribute('href', /\/profile$/);
    expect((await sectionOf(space)).state).toBe('unsigned');
    expect((await person.api.patch(`${API}/auth/profile`, { data: NEW_NAME })).ok()).toBe(true);
    expect((await attempt(space, identityOf(person, password))).status()).toBe(201);
    expect((await sectionOf(space)).signoff).toMatchObject({ printedName: NAME });
  });

  test('AC11 FR21 AXI-3269 — a signature keeps the name the person had when they signed', async ({ page }) => {
    const { space, person, password } = await toSign('Name at signing');
    expect((await attempt(space, identityOf(person, password))).status()).toBe(201);
    const renamed = await person.api.patch(`${API}/auth/profile`, { data: { firstName: 'Nora', lastName: 'Married' } });
    expect(renamed.ok()).toBe(true);
    expect((await sectionOf(space)).signoff).toMatchObject({ printedName: NAME, meaning: 'reviewer' });
    await space.open(page, person.who, '?tab=signoff', password);
    await expect(page.getByTestId('signoff-row').filter({ hasText: HEADING }).getByTestId('signature-mark')).toHaveText(signatureOf(NAME, 'Reviewer'));
  });
});
