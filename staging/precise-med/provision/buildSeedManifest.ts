import { datasetDeepLink, organizationDeepLink, workspaceDeepLink } from './deepLink';
import { ORG_NAMES, WORKSPACE_NAMES } from './naming';
import type { loadFixtures } from './fixtureLoader';
import type { ensureTenants, ensureIdentitiesAndMemberships } from './tenants';
import type { provisionCentre } from './runCentre';
import type { copyPromotedDatasetToConsortium } from './rung2Copy';
import type { uploadPartnerFile } from './partnerFiles';
import type { CentreKey, ProvisionConfig, SeedManifest, TenantKey } from './types';

const APP_BASE_URL = process.env.BASE_URL?.trim().replace(/\/+$/, '') || 'http://localhost:5173';

export interface BuildSeedManifestInput {
  config: ProvisionConfig;
  fixtures: ReturnType<typeof loadFixtures>;
  tenants: Awaited<ReturnType<typeof ensureTenants>>;
  identities: Awaited<ReturnType<typeof ensureIdentitiesAndMemberships>>;
  centreResults: Record<CentreKey, Awaited<ReturnType<typeof provisionCentre>>>;
  copies: Record<CentreKey, Awaited<ReturnType<typeof copyPromotedDatasetToConsortium>>>;
  partnerDatasets: Record<'metabolomics' | 'mrs' | 'pgx', Awaited<ReturnType<typeof uploadPartnerFile>>>;
}

/** §10.3 — pure assembly of `seed-manifest.json` from every step's result. */
export function buildSeedManifest(input: BuildSeedManifestInput): SeedManifest {
  const { config, tenants, identities, centreResults, copies, partnerDatasets } = input;
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    apiBaseUrl: config.baseUrl,
    appBaseUrl: APP_BASE_URL,
    dataManifestSha256: input.fixtures.dataManifestSha256,
    users: {
      lead: { id: identities.leadId, roles: ['admin'] },
      investigator: { id: identities.investigatorId, roles: ['Investigator'] },
      partnerModel: { id: identities.partnerModelId, roles: [identities.partnerModelRole] },
    },
    organizations: buildTenantMap(tenants, (key, id) => ({ id, name: ORG_NAMES[key], deepLink: organizationDeepLink(APP_BASE_URL, id) })),
    workspaces: buildWorkspaceMap(tenants),
    sites: tenants.siteIds,
    collaborations: tenants.collaborations,
    centres: {
      krakow: buildCentreEntry(centreResults.krakow, APP_BASE_URL, tenants.workspaceIds.krakow),
      malaga: buildCentreEntry(centreResults.malaga, APP_BASE_URL, tenants.workspaceIds.malaga),
    },
    consortium: {
      copies: {
        krakow: buildCopyEntry(copies.krakow, tenants, 'krakow', centreResults.krakow, identities.leadId),
        malaga: buildCopyEntry(copies.malaga, tenants, 'malaga', centreResults.malaga, identities.leadId),
      },
      partnerDatasets: {
        metabolomics: { ...partnerDatasets.metabolomics, deepLink: datasetDeepLink(APP_BASE_URL, tenants.workspaceIds.consortium, partnerDatasets.metabolomics.datasetId) },
        mrs: { ...partnerDatasets.mrs, deepLink: datasetDeepLink(APP_BASE_URL, tenants.workspaceIds.consortium, partnerDatasets.mrs.datasetId) },
        pgx: { ...partnerDatasets.pgx, deepLink: datasetDeepLink(APP_BASE_URL, tenants.workspaceIds.consortium, partnerDatasets.pgx.datasetId) },
      },
      glossaryEntries: { krakow: input.fixtures.dictionaryTerms.length, malaga: input.fixtures.dictionaryTerms.length, consortium: input.fixtures.dictionaryTerms.length },
    },
    ...(tenants.consortiumOrgTypeMatched ? {} : { consortiumOrgTypeNote: "EC18 — the consortium organization's type was not served as 'consortium' over REST." }),
  };
}

function buildTenantMap<T>(tenants: Awaited<ReturnType<typeof ensureTenants>>, make: (key: TenantKey, id: string) => T): Record<TenantKey, T> {
  return {
    krakow: make('krakow', tenants.orgIds.krakow),
    malaga: make('malaga', tenants.orgIds.malaga),
    consortium: make('consortium', tenants.orgIds.consortium),
  };
}

function buildWorkspaceMap(tenants: Awaited<ReturnType<typeof ensureTenants>>): SeedManifest['workspaces'] {
  const entry = (key: TenantKey) => ({
    id: tenants.workspaceIds[key],
    name: WORKSPACE_NAMES[key],
    organizationId: tenants.orgIds[key],
    deepLink: workspaceDeepLink(APP_BASE_URL, tenants.workspaceIds[key]),
  });
  return { krakow: entry('krakow'), malaga: entry('malaga'), consortium: entry('consortium') };
}

function buildCentreEntry(result: Awaited<ReturnType<typeof provisionCentre>>, appBaseUrl: string, workspaceId: string): SeedManifest['centres']['krakow'] {
  return {
    subjectSchema: result.schema,
    timepoints: result.timepoints,
    subjectCount: result.subjectCount,
    recordCount: result.recordCount,
    promotion: { id: result.promotion.promotionId },
    promotedDataset: {
      id: result.promotion.datasetId,
      version: result.promotion.version,
      fileHash: result.promotion.fileHash,
      deepLink: datasetDeepLink(appBaseUrl, workspaceId, result.promotion.datasetId),
    },
  };
}

function buildCopyEntry(
  copy: Awaited<ReturnType<typeof copyPromotedDatasetToConsortium>>,
  tenants: Awaited<ReturnType<typeof ensureTenants>>,
  centre: CentreKey,
  centreResult: Awaited<ReturnType<typeof provisionCentre>>,
  sharedBy: string,
): SeedManifest['consortium']['copies']['krakow'] {
  return {
    datasetId: copy.datasetId,
    version: 1,
    fileHash: copy.fileHash,
    origin: {
      organizationId: tenants.orgIds[centre],
      workspaceId: tenants.workspaceIds[centre],
      datasetId: centreResult.promotion.datasetId,
      version: centreResult.promotion.version,
      fileHash: centreResult.promotion.fileHash,
      sharedBy,
      sharedAt: new Date().toISOString(),
    },
    deepLink: datasetDeepLink(APP_BASE_URL, tenants.workspaceIds.consortium, copy.datasetId),
  };
}
