import { expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import type { ReportSpace } from '../../AXI-3013/harness/reports';
import { type Checked, sha256 } from './planted';
import { keptByDatabase } from './stack';

/**
 * Signatures and certificates as versions before AXI-3269 made them. No route makes them any more, so they are SEEDED:
 * written straight into the database of the test stack, with the four newer columns empty. The update itself is not tried here: the
 * rows are written after it. That it fills nothing in is read from its text by a unit test of the back (UT-REPORT-3269-004).
 */
type Recorded = Record<'printedName' | 'meaning' | 'confirmationMethod' | 'confirmedAt', string | null>;
export interface Signoff extends Recorded { id: string; signedBy: string }
export interface Section { sectionAnchor: string; path: string[]; contentHash: string; state: string; check: string | null; signoff: Signoff | null }
export interface Content {
  [part: string]: unknown;
  certificateId: string; issuedBy: string; issuedAt: string; scope: string; sectionSignoffs: Array<Record<string, unknown>>;
}
export interface Certificate extends Recorded { id: string; contentHash: string; content: Content; issuedBy: string; isValid: boolean }

export const NOTHING_RECORDED: Recorded = { printedName: null, meaning: null, confirmationMethod: null, confirmedAt: null };

export async function sectionOf(space: ReportSpace, heading: string): Promise<Section> {
  const { sections } = await space.get<{ sections: Section[] }>('/section-signoffs');
  const section = sections.find(({ path }) => path.at(-1) === heading);
  expect(section, `section “${heading}”`).toBeTruthy();
  return section!;
}

/** Text in SQL. */
const text = (value: string) => `'${value.replaceAll("'", "''")}'`;

function insert(table: string, row: Record<string, string>): void {
  keptByDatabase(`INSERT INTO organization_svc.${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).join(', ')});`);
}

const checkedColumns = ({ space, run, report, tables }: Checked) => ({
  space_id: text(space.id),
  run_id: text(run.id),
  document_id: text(report.id),
  document_version: String(report.version),
  delivery_id: text(tables.id),
  delivery_version: String(tables.version),
});

/** A signature of `signedBy` under one section, as an earlier version stored it. */
export async function seedOldSignature(checked: Checked, heading: string, signedBy: string, signedAt: string): Promise<string> {
  const { sectionAnchor, path, contentHash } = await sectionOf(checked.space, heading);
  const id = randomUUID();
  insert('report_section_signoffs', {
    ...checkedColumns(checked),
    id: text(id),
    section_anchor: text(sectionAnchor),
    path: `ARRAY[${path.map(text).join(', ')}]`,
    content_hash: text(contentHash),
    signed_by: text(signedBy),
    signed_at: text(signedAt),
  });
  return id;
}

/** A certificate with this content and this hash, as an earlier version stored it. The application is asked for neither. */
export function seedOldCertificate(checked: Checked, content: Content): { id: string; contentHash: string } {
  const [id, contentHash] = [content.certificateId, hashOf(content)];
  insert('report_certificates', {
    ...checkedColumns(checked),
    id: text(id),
    content: text(canonical(content)),
    content_hash: text(contentHash),
    validity_token: text(randomBytes(32).toString('base64url')),
    issued_by: text(content.issuedBy),
    issued_at: text(content.issuedAt),
  });
  return { id, contentHash };
}

/** Sorted keys and no spaces: the form whose hash a certificate carries. Written again here, so that the hash is not the application's word. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
}

export const hashOf = (content: unknown): string => sha256(canonical(content));

export function without(part: Record<string, unknown>, names: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(part).filter(([name]) => !names.includes(name)));
}

/** What the version just before AXI-3269 wrote for the same facts: no names, no meanings, its own words on the scope, and fewer counts of the passports. */
export function asBefore(content: Content, scope: string): Content {
  const sectionSignoffs = content.sectionSignoffs.map((signoff) => without(signoff, ['printedName', 'meaning']));
  const passportCoverage = without(content.passportCoverage as Record<string, unknown>, ['backedByEvidence', 'exportMismatch', 'methodRecords']);
  const kept = without(content, ['issuerPrintedName', 'issuerMeaning']);
  const { issuedBy, issuedAt } = content;
  return { ...kept, issuedBy, issuedAt, passportCoverage, sectionSignoffs, scope, certificateId: randomUUID() };
}
