import { ExitCode, ProvisionError } from './types';

/**
 * FR18 — classifies any thrown error into one of the four declared exit
 * codes. A {@link ProvisionError} carries its own code; anything else
 * defaults to `ContractMismatch` (1) — "a response differs from the
 * contract" is the correct reading of an un-anticipated failure, never a
 * silent 0 and never a crash with no code at all.
 */
export function exitCodeFor(err: unknown): ExitCode {
  if (err instanceof ProvisionError) return err.code;
  return ExitCode.ContractMismatch;
}

export function messageFor(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
