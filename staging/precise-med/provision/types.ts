/**
 * Shared types for AXI-2903 (Area B — PRECISE-MED provisioning over REST).
 * Feature doc: `axiome-docs/05 - product/features/IN-PROGRESS-PRECISE-MED-Demo-Pack.md`
 * §8.B (FR10-FR18), §10.3 (`seed-manifest.json`), §10.7 (env vars).
 */

export type CentreKey = 'krakow' | 'malaga';
export type TenantKey = CentreKey | 'consortium';
export type PartnerKey = 'metabolomics' | 'mrs' | 'pgx';

export interface Credential {
  email: string;
  password: string;
}

/** Resolved §10.7 configuration — no defaults, ever (NFR4). */
export interface ProvisionConfig {
  baseUrl: string;
  dir: string;
  provisioner: Credential;
  lead: Credential;
  investigator: Credential;
  partnerModel: Credential;
}

export type ConfigResult = { ok: true; config: ProvisionConfig } | { ok: false; missingVar: string };

/** FR18 exit codes, shared with area C (FR28). */
export enum ExitCode {
  Done = 0,
  ContractMismatch = 1,
  ConfigRefused = 2,
  StackRefused = 3,
}

export class ProvisionError extends Error {
  constructor(
    public readonly code: ExitCode,
    message: string,
  ) {
    super(message);
    this.name = 'ProvisionError';
  }
}

export interface SubjectSchemaColumn {
  key: string;
  label: string;
  type: string;
  unit?: string;
  min?: number;
  max?: number;
  category?: string;
  required: boolean;
  enumValues?: string[];
}

/**
 * Live-run finding (beyond the original 7) — the real §10.1 fixture
 * (`data/data-dictionary.import.json`) is `{terms: [...]}`, never a bare
 * array, and each row's column key is `column_name` (snake_case), matching
 * `ImportGlossaryTermEntry` (`libs/contracts/src/glossary/glossary.
 * patterns.ts:116-123`) — never the camelCase `columnName` this type
 * previously declared.
 */
export interface GlossaryTermImport {
  column_name: string;
  label: string;
  description: string;
  unit?: string;
  category: string;
}

export interface ParticipantRecordRow {
  subject_id: string;
  timepoint: string;
  [column: string]: string;
}

export interface DataManifest {
  seed: number | string;
  generator: string;
  files: Record<string, string>;
}

/** §10.3 — the output this story's area produces, consumed by C/D/E/G. */
export interface SeedManifest {
  schemaVersion: 1;
  generatedAt: string;
  apiBaseUrl: string;
  appBaseUrl: string;
  dataManifestSha256: string;
  users: Record<'lead' | 'investigator' | 'partnerModel', { id: string; roles: string[] }>;
  organizations: Record<TenantKey, { id: string; name: string; deepLink: string }>;
  workspaces: Record<TenantKey, { id: string; name: string; organizationId: string; deepLink: string }>;
  sites: Record<CentreKey, { centreOrgSiteId: string; consortiumSiteId: string }>;
  collaborations: { id: string; from: string; to: string; status: string }[];
  centres: Record<
    CentreKey,
    {
      subjectSchema: { id: string; version: number };
      timepoints: { baseline: string; week8: string };
      subjectCount: number;
      recordCount: number;
      promotion: { id: string };
      promotedDataset: { id: string; version: number; fileHash: string; deepLink: string };
    }
  >;
  consortium: {
    copies: Record<
      CentreKey,
      {
        datasetId: string;
        version: number;
        fileHash: string;
        origin: {
          organizationId: string;
          workspaceId: string;
          datasetId: string;
          version: number;
          fileHash: string;
          sharedBy: string;
          sharedAt: string;
        };
        deepLink: string;
      }
    >;
    partnerDatasets: Record<PartnerKey, { datasetId: string; fileHash: string; deepLink: string }>;
    glossaryEntries: Record<TenantKey, number>;
  };
  /** EC18 — recorded, never blocking: the consortium org's `type` could not be set over REST. */
  consortiumOrgTypeNote?: string;
}
