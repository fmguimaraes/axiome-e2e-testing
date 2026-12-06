/**
 * AXI-2904 (FR28, FR38, EC1-EC2, EC9-EC10, EC13, EC17). The run stops loudly at the first
 * differing response or value and never retries with changed parameters (FR28). `StopRun` carries
 * the exit code the brief's rules fix: 1 a response/value differs, 2 configuration missing, 3 the
 * stack refuses a step the script has no substitute for.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EXIT } from './types';

export class StopRun extends Error {
  constructor(
    readonly exitCode: 1 | 2 | 3,
    message: string,
  ) {
    super(message);
  }
}

export const stopMismatch = (step: string, message: string): StopRun => new StopRun(EXIT.MISMATCH, `${step}: ${message}`);
export const stopBlocked = (step: string, message: string): StopRun => new StopRun(EXIT.BLOCKED, `${step}: ${message}`);

/** A 410 from a retired semantic-profile route (EC13): stop naming it, unless `successor` is given. */
export function stopIfRetired(step: string, status: number, routeName: string, successor?: string): void {
  if (status !== 410) return;
  if (successor) return;
  throw stopBlocked(step, `route "${routeName}" answered 410 and has no configured successor`);
}

/** FR38: every blocker not already an FR of the feature doc is appended to `gaps.md` as G22+. */
export interface GapRecord {
  id: string;
  shortName: string;
  originItem: string;
  evidence: string;
}

const GAP_TABLE_MARKER = '| G21 |';

/** PURE — the markdown row this gap appends; the next free id is the caller's to track (`nextGapId`). */
export function gapRow(gap: GapRecord): string {
  return `| ${gap.id} | ${gap.shortName} | ${gap.originItem} | — | ${gap.evidence} |`;
}

/** Next free G-id after the fixed G1-G21 table (FR38 says "G22+"). Pure given the current file text. */
export function nextGapId(gapsMarkdown: string): string {
  const matches = [...gapsMarkdown.matchAll(/\|\s*G(\d+)\s*\|/g)].map((m) => Number(m[1]));
  const highest = matches.length > 0 ? Math.max(...matches) : 21;
  return `G${Math.max(highest + 1, 22)}`;
}

/** PURE — the new file text with one gap row inserted right after the G21 row, never reordering. */
export function withGapInserted(gapsMarkdown: string, gap: Omit<GapRecord, 'id'>): { text: string; id: string } {
  const id = nextGapId(gapsMarkdown);
  const row = gapRow({ ...gap, id });
  const markerIndex = gapsMarkdown.indexOf(GAP_TABLE_MARKER);
  const insertAt = markerIndex === -1 ? gapsMarkdown.length : gapsMarkdown.indexOf('\n', markerIndex) + 1;
  return { text: `${gapsMarkdown.slice(0, insertAt)}${row}\n${gapsMarkdown.slice(insertAt)}`, id };
}

/** IO wrapper: reads and rewrites `<preciseMedDir>/gaps.md` in place (FR38). Never used in `*.spec.ts`. */
export function appendGapToFile(preciseMedDir: string, gap: Omit<GapRecord, 'id'>): string {
  const file = path.join(preciseMedDir, 'gaps.md');
  const { text, id } = withGapInserted(readFileSync(file, 'utf8'), gap);
  writeFileSync(file, text);
  return id;
}

export interface StopRunOutcome {
  exitCode: 1 | 2 | 3;
  gapId: string | null;
  message: string;
}

/**
 * FR38: an unexpected platform refusal (a `StopRun` with exit 3) is recorded in `gaps.md` as G22+
 * BEFORE the run exits — the run never works around it. A value stop (exit 1) or a config stop
 * (exit 2) records no gap: it names a difference the run already reports, not a new platform gap.
 * PURE given `recordGap` — in production the IO wrapper `appendGapToFile`, in `*.spec.ts` a fake.
 */
export function recordStopRunGap(error: StopRun, recordGap: (gap: Omit<GapRecord, 'id'>) => string): StopRunOutcome {
  if (error.exitCode !== EXIT.BLOCKED) return { exitCode: error.exitCode, gapId: null, message: error.message };
  const gapId = recordGap({ shortName: 'Unexpected platform refusal (AXI-2904 area C run)', originItem: 'AXI-2904', evidence: error.message });
  return { exitCode: error.exitCode, gapId, message: error.message };
}
