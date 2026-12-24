import { test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../../AXI-3009/harness/agents-local';
import { makePasswordOwn } from './signing';

/** Runs once before the specs of the report spaces: several of them sign as the seeded scientist. */
test('FR19 EC8 AXI-3270 — the seeded signer chooses a password of their own, by the ordinary route', async () => {
  test.skip(!PASSWORD, NO_STACK);
  await makePasswordOwn('scientist');
});
