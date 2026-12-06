import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitCodeFor, messageFor } from './exitCodes';
import { ExitCode, ProvisionError } from './types';

// UT-STAGE-327
test('exitCodeFor reads a ProvisionError\'s own declared code', () => {
  assert.equal(exitCodeFor(new ProvisionError(ExitCode.StackRefused, 'x')), ExitCode.StackRefused);
});

// UT-STAGE-328
test('exitCodeFor defaults an un-typed error to ContractMismatch (1)', () => {
  assert.equal(exitCodeFor(new Error('boom')), ExitCode.ContractMismatch);
});

// UT-STAGE-329
test('exitCodeFor defaults a non-Error throw to ContractMismatch (1)', () => {
  assert.equal(exitCodeFor('boom'), ExitCode.ContractMismatch);
});

// UT-STAGE-330
test('messageFor reads an Error message, else stringifies the value', () => {
  assert.equal(messageFor(new Error('boom')), 'boom');
  assert.equal(messageFor('plain'), 'plain');
});
