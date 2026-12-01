/**
 * AXI-2605/AXI-2606 (epic AXI-2598 — FR7, NFR4) — the one report writer shared by `provision`
 * and `verify`: a dated JSON + Markdown pair under `reports/AXI-2598/<date>-<slug>/`, refused if
 * it carries a token/credential shape (`findSecretShapes`, the same scan `trace.ts` and the
 * daily prod suite already use — never a second implementation of it).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findSecretShapes } from '../../AXI-2309/harness/prod-suite/publish';
import { fetchPlatformVersion, type PlatformVersionFacts } from './platform-version';

export interface TargetReportInput {
  mode: 'provision' | 'verify';
  targetLabel: string;
  startedAt: string;
  ok: boolean;
  facts: string[];
  problems: string[];
  result: Record<string, unknown>;
}

export interface TargetReport extends TargetReportInput {
  platformVersion: PlatformVersionFacts;
}

export async function buildTargetReport(input: TargetReportInput, apiBaseUrl: string): Promise<TargetReport> {
  return { ...input, platformVersion: await fetchPlatformVersion(apiBaseUrl) };
}

function renderMarkdown(r: TargetReport): string {
  return [
    `# AXI-2598 ${r.mode} — ${r.targetLabel}`,
    '',
    `Verdict: **${r.ok ? 'OK' : 'PROBLEMS'}** — started ${r.startedAt}`,
    '',
    `Platform version (FR33/AC16): ${r.platformVersion.ok ? `\`${r.platformVersion.platformVersion}\` (hash ${r.platformVersion.platformHash})` : `NOT RECORDED — ${r.platformVersion.reason}`}`,
    `_${r.platformVersion.note}_`,
    '',
    '## Facts',
    '',
    ...r.facts.map((f) => `- ${f}`),
    '',
    '## Problems',
    '',
    ...(r.problems.length > 0 ? r.problems.map((p) => `- ${p}`) : ['none']),
    '',
  ].join('\n');
}

export function writeTargetReport(reportRoot: string, runDate: string, r: TargetReport): string {
  const dir = path.join(reportRoot, `${runDate}-${r.mode}`);
  const json = JSON.stringify(r, null, 2);
  const markdown = renderMarkdown(r);
  const shapes = [...findSecretShapes(json), ...findSecretShapes(markdown)];
  if (shapes.length > 0) throw new Error(`report refused: it holds secret-shaped text (${shapes.join(', ')})`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'report.json'), json);
  writeFileSync(path.join(dir, 'REPORT.md'), markdown);
  return dir;
}
