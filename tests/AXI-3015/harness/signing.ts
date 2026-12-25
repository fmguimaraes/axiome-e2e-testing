import { expect, request, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { API_BASE_URL } from '../../../config/env';
import { addressOf, findIn, HOME, inside, PASSWORD, Person, signIn } from '../../AXI-3009/harness/agents-local';
import { API, read, type Claim, type Named, type ReportSpace } from '../../AXI-3013/harness/reports';

/** AXI-3269, AXI-3270: whoever signs types the address and the password of the account, every time. */
export interface Identity { email: string; password: string }
export const identityOf = ({ who }: Pick<Person, 'who'>, password = PASSWORD): Identity => ({ email: addressOf(who), password });

export async function typeIdentity(page: Page, { email, password }: Identity): Promise<void> {
  const fields = page.getByRole('group', { name: 'Confirm your identity' });
  await fields.getByLabel('Email address').fill(email);
  await fields.getByLabel('Password').fill(password);
}

/** What a signature is given on, and what whoever signs has to have seen (AXI-3325, FR24). */
export interface Counts { confirmed: number; unconfirmed: number; open: number }

/** Of the whole report, as the page of the certificate shows them. */
export async function countsOf(space: ReportSpace, runId: string): Promise<Counts> {
  const claims = await space.claims(runId) as Array<Claim & { confirmed?: boolean }>;
  const count = (isCounted: (claim: Claim & { confirmed?: boolean }) => boolean) => claims.filter(isCounted).length;
  return {
    confirmed: count(({ status, confirmed }) => status === 'verified' && Boolean(confirmed)),
    unconfirmed: count(({ status, confirmed }) => status === 'verified' && !confirmed),
    open: count(({ status }) => status === 'mismatch' || status === 'unmatched'),
  };
}

/** A person confirms these numbers of one sentence, by the ordinary route. */
export const confirmNumbers = (space: ReportSpace, runId: string, claims: Claim[]) =>
  space.post(`/verification-runs/${runId}/confirmations`, { numbers: claims.map(shownNumberOf) });

/** What the page shows beside a found number is what it sends. */
function shownNumberOf(claim: Claim) {
  const { likelySource: said, decision } = claim as Claim & {
    likelySource?: { unexplained?: string[]; beside?: string[]; armIsOpen?: boolean; doubts?: object[] } | null; decision: { id?: string } | null;
  };
  return {
    claimId: claim.id, cellId: claim.source!.cellId, decisionId: decision?.id ?? null,
    unexplained: said?.unexplained ?? [], beside: said?.beside ?? [], armIsOpen: said?.armIsOpen ?? false, doubts: said?.doubts ?? [],
  };
}

/** One box for each open finding, and one for the numbers nobody has confirmed. */
export async function acknowledgeAll(page: Page, findings: number): Promise<void> {
  const form = page.getByTestId('certificate-issue-page');
  await expect(form.getByTestId('acknowledge-unconfirmed')).toBeVisible();
  const boxes = form.getByRole('checkbox');
  await expect(boxes, 'one for each open finding, one for the unconfirmed numbers').toHaveCount(findings + 1);
  for (const box of await boxes.all()) await box.check();
}

/** Opens the dialog of one section, fills it in and sends it. What comes of it is for the test to say. */
export async function sendSignature(page: Page, heading: string, identity: Identity, meaning = 'Reviewer') {
  await page.getByRole('button', { name: `Sign ${heading}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign off a section' });
  await expect(dialog).toContainText('report version 1 against tables version 1');
  await dialog.getByRole('radio', { name: meaning }).check();
  await typeIdentity(page, identity);
  const unconfirmed = dialog.getByTestId('acknowledge-unconfirmed');
  if (await unconfirmed.count()) await unconfirmed.check();
  await dialog.getByRole('button', { name: 'Sign this section' }).click();
  return dialog;
}

export async function signOnPage(page: Page, heading: string, identity: Identity, meaning?: string): Promise<void> {
  await expect(await sendSignature(page, heading, identity, meaning)).toHaveCount(0);
}

/** A name, a meaning, and a time with its zone. */
export const signatureOf = (name: string, meaning: string) =>
  new RegExp(`${name}\\s*Meaning: ${meaning}\\s*\\d{2}/\\d{2}/\\d{4}, \\d{2}:\\d{2} \\S+`);

export const inventedPassword = () => `Aa1-${randomUUID()}`;

/** The holder's own act, by the ordinary route. */
export async function changePassword(who: string, currentPassword: string, newPassword: string): Promise<void> {
  const api = await signIn(who, {}, currentPassword);
  const answer = await api.post(`${API}/auth/change-password`, { data: { currentPassword, newPassword } });
  expect(answer.status(), `the password of ${who} is changed`).toBe(200);
  await api.dispose();
}

/**
 * The seed gives every account its password, and nobody signs with a password that someone else gave (EC8).
 * The holder changes it and changes it back: from then on it is the holder's own, and the other tests still know it.
 */
export async function makePasswordOwn(who: string): Promise<void> {
  const between = `Aa1-${createHash('sha256').update(PASSWORD).digest('hex').slice(0, 32)}`;
  if (!(await opensWith(who, between))) await changePassword(who, PASSWORD, between);
  await changePassword(who, between, PASSWORD);
}

/** True when an earlier run stopped between the two changes. */
async function opensWith(who: string, password: string): Promise<boolean> {
  const door = await request.newContext({ baseURL: API_BASE_URL });
  const answer = await door.post(`${API}/auth/login`, { data: { email: addressOf(who), password } });
  await door.dispose();
  return answer.ok();
}

const WORKSPACE_ADMIN = '00000000-0000-0000-0000-000000000104';
/** The seed's role for whoever reads reports; the workspace role beside it holds the right to sign. */
const SCIENTIST = 'Scientist with agents';
export const NEW_NAME = { firstName: 'Nora', lastName: 'Newcomer' };

/** The accounts of this worker that still exist. */
const newcomers: string[] = [];

/** Deletes them, as a platform administrator may. Their reports stay: no route deletes a report space. */
export async function removeNewcomers(): Promise<void> {
  const { place: { workspaceId }, api } = await Person.at('platform', HOME);
  for (const userId of newcomers.splice(0)) {
    expect.soft((await api.delete(`${API}/workspaces/${workspaceId}/members/${userId}`)).ok(), 'the member is removed').toBe(true);
    expect.soft((await api.delete(`${API}/users/${userId}`)).ok(), 'the account is deleted').toBe(true);
  }
  await api.dispose();
}

/** A person with the rights to sign, whose password was given by the administrator. No other test uses the account. */
export async function newcomer(password: string, name: Partial<typeof NEW_NAME> = NEW_NAME): Promise<Person> {
  const who = `signer-${randomUUID()}`;
  const { place: { organizationId, workspaceId }, api } = await Person.at('platform', HOME);
  const post = (path: string, data: object) => api.post(`${API}${path}`, { data });
  const { id: userId } = await read<Named>(post('/users', { email: addressOf(who), password, ...name, organizationId }), 201);
  newcomers.push(userId);
  await read(post(`/workspaces/${workspaceId}/members`, { userId, organizationId, roleId: WORKSPACE_ADMIN }), 201);
  const roleId = await findIn(api, '/roles?includeUnused=true', SCIENTIST);
  expect((await post(`/users/${userId}/roles`, { roleId, organizationId })).status(), 'the role is given').toBe(204);
  await api.dispose();
  return Person.at(who, HOME, password);
}
