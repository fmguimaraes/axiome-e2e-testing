import { readFileSync } from 'node:fs';
import type { ParticipantRecordRow } from './types';

/**
 * Minimal CSV reader for the §10.1 file contract: UTF-8, comma, header row,
 * empty cell = missing, LF line endings, no quoted/embedded-comma values
 * (every column is a plain enum/number token — FR2). Pure given `text`
 * (NFR8); {@link readCsv} isolates the one file read.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split('\n').filter((l) => l.length > 0);
  if (lines.length === 0) return [];
  const header = lines[0].split(',');
  return lines.slice(1).map((line) => rowFromLine(header, line.split(',')));
}

function rowFromLine(header: string[], cells: string[]): Record<string, string> {
  const row: Record<string, string> = {};
  header.forEach((col, i) => {
    row[col] = cells[i] ?? '';
  });
  return row;
}

export function readCsv(path: string): Record<string, string>[] {
  return parseCsv(readFileSync(path, 'utf-8'));
}

export function asParticipantRows(rows: Record<string, string>[]): ParticipantRecordRow[] {
  return rows as ParticipantRecordRow[];
}
