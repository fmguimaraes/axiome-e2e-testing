import { expect, test } from '@playwright/test';
import { Units, UnitsAlone } from './harness/units';

/** Epic AXI-3013, AC7: reading and checking need no model. Scenarios: `tests/AXI-3013/SCENARIOS.md`. */
interface Checked { claims: Array<{ claim_id: string; text: string }>; results: Array<{ claim_id: string; status: string }> }
const { AGENTS_SRC } = process.env;
const PORT = Number(process.env.UNITS_ALONE_PORT ?? 8619);

test.describe('The units without any model library', { tag: ['@SI-087', '@SI-088'] }, () => {
  test.skip(!AGENTS_SRC, 'set AGENTS_SRC to a checkout of axiome-agents; `uv` must be installed');

  test('AXI-3123 AXI-3056 — reading and checking start, pass their tests and check a report where no model library is installed', async ({ playwright }) => {
    test.setTimeout(900_000);
    const alone = new UnitsAlone(AGENTS_SRC!);
    try {
      expect(alone.python('-m', 'tests.ingestion.no_model_sdk')).toEqual({ code: 0, said: '' });
      for (const args of [['-c', 'pytest.ingestion.ini'], ['--confcutdir=tests/verifier', 'tests/verifier']]) {
        const { code, said } = alone.python('-m', 'pytest', ...args);
        expect(code, said.slice(-3000)).toBe(0);
        expect(said).toMatch(/\d+ passed/);
      }

      alone.serve(PORT, 'units-alone');
      const units = await Units.at(playwright, `http://127.0.0.1:${PORT}`, 'units-alone');
      await expect.poll(units.isUp, { timeout: 30_000 }).toBe(true);
      const documents = [await units.readDocument('report-draft-1.docx')];
      const { claims, results } = await units.verify<Checked>(documents, await units.readTables('tables-delivery-1.zip'));
      const textsWith = (status: string) => results.filter((result) => result.status === status).map((result) => claims.find((claim) => claim.claim_id === result.claim_id)!.text);
      expect(textsWith('mismatch')).toContain('63.1');
      expect(textsWith('verified').length).toBeGreaterThan(50);
      await units.close();
    } finally {
      alone.remove();
    }
  });
});
