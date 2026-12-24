import { expect, test } from '@playwright/test';
import { fixture } from '../AXI-3013/harness/reports';
import { unzip } from '../AXI-3013/harness/zip';

/**
 * AXI-3072 — the same result quoted differently in two documents. The product checks one document at a time, so the
 * check of several is asked of the running verifier unit itself, over HTTP, as the organisation service does.
 */
const UNITS = process.env.UNIT_HOST_URL ?? '';
const KEY = process.env.UNIT_HOST_KEY ?? '';

test.describe('One result in two documents', { tag: ['@SI-088'] }, () => {
  test.skip(!UNITS, 'set UNIT_HOST_URL and UNIT_HOST_KEY to a running unit host');

  test('AXI-3072 — a synopsis and a report that disagree are reported together, with both places', async ({ playwright }) => {
    const units = await playwright.request.newContext({ baseURL: UNITS, extraHTTPHeaders: { 'X-Unit-Host-Key': KEY } });
    const readDocument = async (name: string) => {
      const headers = { 'X-Source-File': name, 'Content-Type': 'application/octet-stream' };
      const answer = await units.post('/units/ingestion/report', { data: fixture(name), headers });
      expect(answer.ok(), await answer.text()).toBe(true);
      return { key: name, document: ((await answer.json()) as { document: object }).document };
    };
    const form = new FormData();
    form.set('options', JSON.stringify({}));
    for (const [name, data] of Object.entries(unzip(fixture('tables-delivery-1.zip'))))
      if (!name.startsWith('l_')) form.append('files', new File([new Uint8Array(data)], name));
    const delivery = await units.post('/units/ingestion/delivery', { multipart: form, timeout: 60_000 });
    expect(delivery.ok(), await delivery.text()).toBe(true);
    const { tables } = (await delivery.json()) as { tables: object[] };

    const documents = [await readDocument('report-draft-1.docx'), await readDocument('synopsis.docx')];
    const answer = await units.post('/units/verifier/verify', { data: { documents, tables, conventions: {} } });
    expect(answer.ok(), await answer.text()).toBe(true);
    const { consistency } = (await answer.json()) as { consistency: object[] };
    const serious = consistency.map((finding) => JSON.stringify(finding)).filter((finding) => finding.includes('"7.3"'));
    expect(serious).toHaveLength(1);
    for (const { key } of documents) expect(serious[0]).toContain(key);
    await units.dispose();
  });
});
