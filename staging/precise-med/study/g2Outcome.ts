/**
 * AXI-2904 (§10.6, FR20/FR26, W1 decision "until F finishes, C treats the outcome as per_centre").
 * PURE: `findings/g2-verification.md`'s first line decides the outcome; `PRECISE_MED_G2` overrides
 * it for rehearsal only (§10.6); anything else — file missing, malformed first line — defaults to
 * `per_centre`, never `adjusted` by accident. AXI-2907 (the covariate fix, if it lands) is what
 * eventually flips the committed file, not this reader.
 */
import type { G2Outcome } from './types';

const FIRST_LINE = /^G2-OUTCOME:\s*(adjusted|per_centre)\s*$/;

/** PURE — parses only the first line, per §10.6's contract. */
export function g2OutcomeFromFile(fileText: string | undefined): G2Outcome {
  const firstLine = fileText?.split('\n', 1)[0]?.trim();
  const match = firstLine ? FIRST_LINE.exec(firstLine) : null;
  return (match?.[1] as G2Outcome) ?? 'per_centre';
}

/** `override` (read from `PRECISE_MED_G2` by `config.ts`) wins when set; otherwise the file decides. */
export function resolveG2Outcome(fileText: string | undefined, override: G2Outcome | null): G2Outcome {
  return override ?? g2OutcomeFromFile(fileText);
}
