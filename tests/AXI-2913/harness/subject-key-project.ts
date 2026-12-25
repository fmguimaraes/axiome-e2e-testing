import { expect } from '@playwright/test';
import type { Api } from '../../AXI-1400/harness/api';
import type { Tenant } from '../../AXI-1400/harness/seed';

/**
 * AXI-3194 (epic AXI-2913 — FR102, FR130; @SI-042). A project whose organization semantic profile
 * maps a named column to the platform's subject key (`patient_id`), the way B11's own refusal tells
 * the user to ("map 'sample_id' as the subject key first").
 *
 * Found on the first isolated run (2026-12-24): NO shipped semantic profile maps a `sample_id`
 * header to `patient_id` (it is an alias of the separate `sample_id` field, or of none), and a new
 * project selects no profile, so the B11 specs' precondition never held on a clean database. The
 * mapping is made through the product's routes, in a project of its own: the shared tenant project
 * keeps no profile, so no other spec's column mappings move.
 */

const PROFILES = '/api/v1/semantic-profiles';
const SUBJECT_KEY = 'patient_id';

export interface SubjectKeyProject {
  tenant: Tenant;
  profileKey: string;
}

/** A fresh project in `base`'s workspace, on a fresh, empty organization profile. */
export async function createSubjectKeyProject(api: Api, base: Tenant, label: string): Promise<SubjectKeyProject> {
  const profileKey = `${label}_${Date.now().toString(36)}`;
  const profile = await api.post(PROFILES, { key: profileKey, displayName: `E2E subject key ${profileKey}` }, base.headers);
  expect(profile.status, JSON.stringify(profile.body)).toBe(201);
  const project = await api.post(
    '/api/v1/projects',
    { name: `E2E ${profileKey}`, workspaceId: base.workspaceId, semanticProfileIds: [profileKey] },
    base.headers,
  );
  expect(project.status, JSON.stringify(project.body)).toBe(201);
  return { tenant: { ...base, projectId: project.body.id }, profileKey };
}

/** Declare `column` as the subject key, re-match the linked datasets, and prove each mapping. */
export async function mapSubjectKey(api: Api, p: SubjectKeyProject, column: string, datasetIds: readonly string[]): Promise<void> {
  const changed = await api.post(
    `${PROFILES}/projects/${p.tenant.projectId}/variables`,
    { profileId: p.profileKey, changes: [{ action: 'add', field: SUBJECT_KEY, label: 'Patient ID', aliases: [column] }] },
    p.tenant.headers,
  );
  expect(changed.status, JSON.stringify(changed.body)).toBe(200);
  const rematched = await api.post(`${PROFILES}/projects/${p.tenant.projectId}/normalize`, {}, p.tenant.headers);
  expect(rematched.status, JSON.stringify(rematched.body)).toBe(200);
  for (const datasetId of datasetIds) {
    await expect
      .poll(() => mappedSubjectKey(api, p.tenant, datasetId), { timeout: 60_000, intervals: [1_000] })
      .toBe(column);
  }
}

async function mappedSubjectKey(api: Api, t: Tenant, datasetId: string): Promise<string | null> {
  const res = await api.get(`/api/v1/projects/${t.projectId}/datasets/${datasetId}/field-mappings`, t.headers);
  const mappings: any[] = Array.isArray(res.body) ? res.body : [];
  return mappings.find((m) => m.canonicalField === SUBJECT_KEY && m.status === 'matched')?.sourceField ?? null;
}
