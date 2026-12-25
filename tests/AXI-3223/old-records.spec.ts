import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MAY_STOP, NO_DOCKER } from '../AXI-3006/harness/runs';
import { addressOf, HOME, NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, type Named, read, ReportSpace } from '../AXI-3013/harness/reports';
import { changePassword, inventedPassword, newcomer, removeNewcomers, signatureOf } from '../AXI-3015/harness/signing';
import { asBefore, canonical, type Certificate, hashOf, NOTHING_RECORDED, sectionOf, seedOldCertificate, seedOldSignature, without } from './harness/old-records';
import { wordsOfPdf } from './harness/pdf';
import { check, type Checked } from './harness/planted';
import { issueCertificate, signSection } from './harness/signing';

/**
 * AXI-3363: what happens to signatures and certificates when the account, or the version of Axiome, that made them is gone
 * (Recut-Impact-And-Verification-Certificate EC7, EC9, EC11). Every test makes its own accounts and deletes them.
 */
const SIGNED = '8 Extent of Exposure';
const OLDER = '7.1 Primary Endpoint';
const LATER = '10 Discussion and Conclusions';
const NAME = 'Nora Newcomer';
const NEXT = { firstName: 'Petra', lastName: 'Successor' };
const NEXT_NAME = 'Petra Successor';
const LONG_AGO = '2026-11-19T08:00:00.000Z';
/** A signature whose name and meaning were not kept. `account` is what the page may say instead: the account as it is called today. */
const notRecorded = (account: string, day = '\\d{2}/\\d{2}/\\d{4}') =>
  new RegExp(`^Name: not recorded\\s*Account: ${account}\\s*Meaning: not recorded\\s*${day}, \\d{2}:\\d{2} \\S+$`);
const THAT_DAY = '19/11/2026';
/** Made by the application as it was before AXI-3269: the file its own unit test keeps, with a study that is invented. */
const issuedBefore = JSON.parse(readFileSync(new URL('./files/certificate-before-axi3269.json', import.meta.url), 'utf8')) as Pick<Certificate, 'content' | 'contentHash'>;
const MAILS_URL = process.env.MAILS_URL?.trim() ?? '';

interface Signatory { person: Person; password: string; userId: string }
interface Mail { to: string[]; text: string }

const idOf = async (person: Person) => (await read<Named>(person.api.get(`${API}/auth/me`))).id;

/** A person who may sign, with a password of their own. */
async function signer(name?: typeof NEXT, who?: string): Promise<Signatory> {
  const [given, password] = [inventedPassword(), inventedPassword()];
  const person = await newcomer(given, name, who);
  await changePassword(person.who, given, password);
  return { person, password, userId: await idOf(person) };
}

const markOf = (page: Page, heading: string) => page.getByTestId('signoff-row').filter({ hasText: heading }).getByTestId('signature-mark');
/** The pages look an account up by its id and show the beginning of the id until they know its name, or for good when there is no such account. */
const lookedUp = (page: Page, userId: string) => page.waitForResponse((answer) => answer.url().endsWith(`/users/extended/${userId}`), { timeout: 120_000 });
const beginningOf = (userId: string) => `${userId.slice(0, 8)}…`;
const certificateOf = (space: ReportSpace, id: string) => space.get<Certificate>(`/certificates/${id}`);
const jsonOf = async (space: ReportSpace, id: string) => (await space.person.api.get(space.path(`/certificates/${id}/file?format=json`))).text();

test.describe('Signatures and certificates outlive the account and the version that made them', { tag: ['@SI-010', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  test.afterEach(removeNewcomers);

  test('FR21 EC9 — the address of a deleted account goes to a new one: the new account has none of the old signatures, on the page, in the certificate and in the API', async ({ page }, info) => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const first = await signer();
    const checked = await check(await ReportSpace.open(first.person, 'Address used again'));
    await signSection(checked.space, SIGNED, first.password);
    // Of this one no name was kept, so the page looks the account up. SEEDED in the database.
    await seedOldSignature(checked, OLDER, first.userId, LONG_AGO);
    const { id } = await issueCertificate(checked.space, checked.run.id, first.password);
    const before = { certificate: await certificateOf(checked.space, id), json: await jsonOf(checked.space, id) };

    await removeNewcomers();
    const second = await signer(NEXT, first.person.who);
    expect(second.userId, 'another account').not.toBe(first.userId);
    const space = checked.space.as(second.person);

    // The API.
    expect((await sectionOf(space, SIGNED)).signoff).toMatchObject({ signedBy: first.userId, printedName: NAME, meaning: 'approver' });
    expect((await sectionOf(space, OLDER)).signoff).toMatchObject({ signedBy: first.userId, ...NOTHING_RECORDED });
    // The certificate, in all its forms.
    const { content, contentHash, issuedBy, printedName } = await certificateOf(space, id);
    expect({ content, contentHash }).toEqual({ content: before.certificate.content, contentHash: before.certificate.contentHash });
    expect({ issuedBy, printedName }).toEqual({ issuedBy: first.userId, printedName: NAME });
    const json = await jsonOf(space, id);
    expect(json).toBe(before.json);
    const words = await wordsOfPdf(space, `/certificates/${id}/file?format=pdf`, info.outputPath('certificate.pdf'));
    expect(words).toContain(`NoraNewcomer(${first.userId}),approver`);
    expect(words).toContain(`${first.userId},2026-11-1908:00:00UTC.Nameatsigningandmeaning:notrecorded.`);
    expect(words).not.toContain('PetraSuccessor');

    // The pages. The new account signs a section of its own, so that the pages are seen to tell the two apart.
    await signSection(space, LATER, second.password);
    const onSignoff = lookedUp(page, first.userId);
    await space.open(page, second.person.who, '?tab=signoff', second.password);
    expect((await onSignoff).status(), 'there is no such account any more').toBe(404);
    await expect(markOf(page, LATER)).toHaveText(signatureOf(NEXT_NAME, 'Approver'));
    await expect(markOf(page, SIGNED)).toHaveText(signatureOf(NAME, 'Approver'));
    await expect(markOf(page, OLDER)).toHaveText(notRecorded(beginningOf(first.userId), THAT_DAY));
    const onCertificate = lookedUp(page, first.userId);
    await page.goto(space.page(`/certificates/${id}`));
    await onCertificate;
    const certificate = page.getByTestId('certificate-page');
    await expect(certificate.getByTestId('signature-mark').filter({ hasText: 'Issued by' })).toHaveText(signatureOf(NAME, 'Issued by'));
    const signoffs = certificate.getByTestId('certificate-signoff');
    await expect(signoffs).toHaveCount(2);
    await expect(signoffs.filter({ hasText: SIGNED }).getByTestId('signature-mark')).toHaveText(signatureOf(NAME, 'Approver'));
    await expect(signoffs.filter({ hasText: OLDER }).getByTestId('signature-mark')).toHaveText(notRecorded(beginningOf(first.userId), THAT_DAY));
    await expect(certificate).not.toContainText(NEXT.lastName);
  });

  test('FR21 EC9 — a person who changes their own address keeps their signatures, and signs with the new address', async ({ page }) => {
    test.skip(!MAILS_URL, 'needs a stack that sends its mails to a local catcher: set MAILS_URL');
    const { person, password, userId } = await signer();
    const { space } = await check(await ReportSpace.open(person, 'Address changed'));
    await signSection(space, SIGNED, password);
    const who = `signer-${randomUUID()}`;
    expect((await person.api.patch(`${API}/auth/profile`, { data: { email: addressOf(who), currentPassword: password } })).ok()).toBe(true);
    const link = async () => {
      const mails = (await (await fetch(MAILS_URL)).json()) as Mail[];
      return mails.filter(({ to }) => to.includes(addressOf(who))).map(({ text }) => /confirm-email\?token=(\w+)/.exec(text)?.[1]).find(Boolean);
    };
    await expect.poll(link, { timeout: 15_000 }).toBeTruthy();
    const data = { token: await link() };
    // Another test may just have used up the confirmations that one address has in a minute.
    const confirmed = async () => (await person.api.post(`${API}/auth/confirm-email-change`, { data })).status();
    let status = 429;
    await expect.poll(async () => (status = await confirmed()), { timeout: 90_000, intervals: [1_000, 10_000] }).not.toBe(429);
    expect(status, 'the new address is confirmed').toBe(200);

    const same = await Person.at(who, HOME, password);
    expect(await idOf(same), 'the same account').toBe(userId);
    await signSection(space.as(same), LATER, password);
    await space.as(same).open(page, who, '?tab=signoff', password);
    for (const heading of [SIGNED, LATER]) {
      expect((await sectionOf(space.as(same), heading)).signoff).toMatchObject({ signedBy: userId, printedName: NAME });
      await expect(markOf(page, heading)).toHaveText(signatureOf(NAME, 'Approver'));
    }
  });

  test('FR21 EC7 — a signature from before names and meanings were kept stays valid, says “not recorded”, and is never filled in', async ({ page }) => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const { person, password, userId } = await signer();
    const checked = await check(await ReportSpace.open(person, 'Older signature'));
    const { space, run } = checked;
    // SEEDED in the database: this version makes no such signature any more.
    const id = await seedOldSignature(checked, OLDER, userId, LONG_AGO);
    const isAsItWas = async () => expect(await sectionOf(space, OLDER)).toMatchObject({ state: 'signed', check: 'current', signoff: { id, signedBy: userId, signedAt: LONG_AGO, ...NOTHING_RECORDED } });
    await isAsItWas();
    await space.open(page, person.who, '?tab=signoff', password);
    const row = page.getByTestId('signoff-row').filter({ hasText: OLDER });
    await expect(row).toHaveAttribute('data-state', 'signed');
    await expect(markOf(page, OLDER)).toHaveText(notRecorded(NAME, THAT_DAY));

    // The same person signs again elsewhere, takes another name and issues a certificate: nothing of it reaches the old signature.
    await signSection(space, SIGNED, password);
    expect((await person.api.patch(`${API}/auth/profile`, { data: { lastName: 'Married' } })).ok()).toBe(true);
    const { id: certificateId } = await issueCertificate(space, run.id, password);
    await isAsItWas();
    const { content } = await certificateOf(space, certificateId);
    expect(content.sectionSignoffs.find(({ signedAt }) => signedAt === LONG_AGO)).toMatchObject({ signedBy: userId, printedName: null, meaning: null });
    await page.reload();
    await expect(markOf(page, SIGNED)).toHaveText(signatureOf(NAME, 'Approver'));
    await expect(markOf(page, OLDER), 'the account has its new name, the signature has none').toHaveText(notRecorded('Nora Married', THAT_DAY));
  });

  // EC11 also asks for a line on the page that “verified” then meant found by the rules. It is not built yet (AXI-3325), so nothing here shows it.
  // The PDF is laid out by today's version: it holds the content and the hash as issued, and adds that name and meaning were not recorded.
  test('FR21 EC11 EC7 — a certificate of an earlier version keeps its content, its statement of scope, its hash and its JSON file, and says “not recorded”', async ({ page }, info) => {
    test.skip(!MAY_STOP, NO_DOCKER);
    // A certificate that the earlier version made: the hash the test computes is the one that version printed.
    expect(hashOf(issuedBefore.content)).toBe(issuedBefore.contentHash);
    const { person, password } = await signer();
    const checked: Checked = await check(await ReportSpace.open(person, 'Older certificate'));
    const { space, run } = checked;
    await signSection(space, SIGNED, password);
    const today = await certificateOf(space, (await issueCertificate(space, run.id, password)).id);
    expect(today.content.passportCoverage, 'the version before AXI-3269 counted passports too').toBeTruthy();
    const old = asBefore(today.content, issuedBefore.content.scope);
    expect(old.scope, 'the words have changed since').not.toBe(today.content.scope);
    expect(Object.keys(without(old, ['passportCoverage'])).sort(), 'the parts it had then').toEqual(Object.keys(issuedBefore.content).sort());
    expect(Object.keys(old.sectionSignoffs[0]).sort()).toEqual(Object.keys(issuedBefore.content.sectionSignoffs[0]).sort());
    // SEEDED in the database: this version issues no such certificate any more.
    const { id, contentHash } = seedOldCertificate(checked, old);
    const words = (when: string) => wordsOfPdf(space, `/certificates/${id}/file?format=pdf`, info.outputPath(`${when}.pdf`));
    const isAsIssued = async () => {
      expect(await certificateOf(space, id)).toMatchObject({ content: old, contentHash, ...NOTHING_RECORDED });
      expect(without((await certificateOf(space, id)).content, Object.keys(old)), 'nothing is added').toEqual({});
      expect(await jsonOf(space, id)).toBe(canonical({ content: old, contentHash }));
    };
    await isAsIssued();
    expect((await certificateOf(space, id)).isValid).toBe(true);
    const wordsBefore = await words('before');
    for (const part of [contentHash, old.scope.replace(/\s+/g, ''), 'Nameatsigningandmeaning:notrecorded.']) expect(wordsBefore).toContain(part);

    // Another certificate, and a newer delivery that ends the validity of both: the old one says the same.
    const { id: another } = await issueCertificate(space, run.id, password);
    await space.addTables('tables-delivery-2.zip');
    await expect.poll(async () => (await certificateOf(space, id)).isValid, { timeout: 120_000 }).toBe(false);
    expect((await certificateOf(space, another)).isValid).toBe(false);
    await isAsIssued();
    expect(await words('after')).toBe(wordsBefore);

    await space.open(page, person.who, `/certificates/${id}`, password);
    const certificate = page.getByTestId('certificate-page');
    await expect(certificate).toContainText(old.scope);
    await expect(certificate.getByTitle(`SHA-256 ${contentHash}`)).toBeVisible();
    await expect(certificate.getByTestId('signature-mark')).toHaveText([notRecorded(NAME), notRecorded(NAME)]);
  });
});
