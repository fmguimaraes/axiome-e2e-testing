import { RestClient } from '../../client/RestClient';
import { isRecordedLlmTransport, resolveProvisionConfig } from './config';
import { loadFixtures } from './fixtureLoader';
import { ensureTenants, ensureIdentitiesAndMemberships } from './tenants';
import { provisionCentre } from './runCentre';
import { importDictionary } from './glossary';
import { copyPromotedDatasetToConsortium } from './rung2Copy';
import { uploadPartnerFile } from './partnerFiles';
import { buildSeedManifest } from './buildSeedManifest';
import { writeSeedManifest } from './seedManifest';
import { withReauth, type ActingClient } from './httpActor';
import { exitCodeFor, messageFor } from './exitCodes';
import { CENTRE_KEYS, TENANT_KEYS, WORKSPACE_NAMES } from './naming';
import { ExitCode, ProvisionError } from './types';

/** FR10 — "leave `reproduce:mag4`'s port guard unchanged"; this entrypoint
 *  never imports or edits `tests/AXI-2630/reproduction/**`. */
export async function main(env: NodeJS.ProcessEnv, argv: string[]): Promise<number> {
  const dryRun = argv.includes('--dry-run');
  try {
    return await run(env, dryRun);
  } catch (err) {
    console.error(`[precise-med:provision] ${messageFor(err)}`);
    return exitCodeFor(err);
  }
}

async function run(env: NodeJS.ProcessEnv, dryRun: boolean): Promise<number> {
  const configResult = resolveProvisionConfig(env);
  if (!configResult.ok) {
    throw new ProvisionError(ExitCode.ConfigRefused, `missing required environment variable "${configResult.missingVar}" (EC7) — nothing was called`);
  }
  if (!isRecordedLlmTransport(env)) {
    throw new ProvisionError(ExitCode.ConfigRefused, 'GUIDED_ANALYSIS_LLM_TRANSPORT must be "recorded" (NFR3) — nothing was called');
  }
  const { config } = configResult;
  if (dryRun) return printDryRunPlan(config.dir);

  const fixtures = loadFixtures(config.dir);
  const client = new RestClient({ baseUrl: config.baseUrl });
  await client.login('provisioner', config.provisioner.email, config.provisioner.password);
  const reauth = withReauth(client, new Map());

  const tenants = await ensureTenants(reauth);
  const identities = await ensureIdentitiesAndMemberships(reauth, tenants, {
    lead: config.lead,
    investigator: config.investigator,
    partnerModel: config.partnerModel,
  });
  const scopedReauth = withReauth(client, identities.credentialsByHandle);

  const centreResults = await provisionBothCentres(scopedReauth, tenants.workspaceIds, fixtures);
  await importDictionaryEverywhere(scopedReauth, tenants.workspaceIds, fixtures.dictionaryTerms);
  const copies = await copyEveryCentreToConsortium(scopedReauth, tenants, centreResults);
  const partnerDatasets = await uploadEveryPartnerFile(scopedReauth, tenants.workspaceIds.consortium, config.dir);

  const manifest = buildSeedManifest({ config, fixtures, tenants, identities, centreResults, copies, partnerDatasets });
  const path = writeSeedManifest(config.dir, manifest);
  console.log(`[precise-med:provision] done — wrote ${path}`);
  return ExitCode.Done;
}

async function provisionBothCentres(client: ActingClient, workspaceIds: Record<'krakow' | 'malaga' | 'consortium', string>, fixtures: ReturnType<typeof loadFixtures>) {
  const krakow = await provisionCentre(client, 'lead', 'krakow', workspaceIds.krakow, fixtures.schemaColumns, fixtures.participantRows.krakow);
  const malaga = await provisionCentre(client, 'lead', 'malaga', workspaceIds.malaga, fixtures.schemaColumns, fixtures.participantRows.malaga);
  return { krakow, malaga };
}

async function importDictionaryEverywhere(client: ActingClient, workspaceIds: Record<'krakow' | 'malaga' | 'consortium', string>, terms: Parameters<typeof importDictionary>[3]) {
  for (const tenant of TENANT_KEYS) {
    await importDictionary(client, 'lead', workspaceIds[tenant], terms);
  }
}

async function copyEveryCentreToConsortium(
  client: ActingClient,
  tenants: Awaited<ReturnType<typeof ensureTenants>>,
  centreResults: Awaited<ReturnType<typeof provisionBothCentres>>,
) {
  const copies: Record<'krakow' | 'malaga', Awaited<ReturnType<typeof copyPromotedDatasetToConsortium>>> = {} as never;
  for (const centre of CENTRE_KEYS) {
    const centreResult = centreResults[centre];
    const origin = {
      organizationId: tenants.orgIds[centre],
      workspaceId: tenants.workspaceIds[centre],
      datasetId: centreResult.promotion.datasetId,
      version: centreResult.promotion.version,
      fileHash: centreResult.promotion.fileHash,
      sharedBy: 'lead',
      sharedAt: new Date().toISOString(),
    };
    copies[centre] = await copyPromotedDatasetToConsortium(
      client,
      'lead',
      centre,
      tenants.workspaceIds.consortium,
      origin,
      `${centre}-promoted-v${centreResult.promotion.version}.csv`,
      tenants.siteIds[centre].consortiumSiteId,
    );
  }
  return copies;
}

async function uploadEveryPartnerFile(client: ActingClient, consortiumWorkspaceId: string, dir: string) {
  return {
    metabolomics: await uploadPartnerFile(client, 'lead', consortiumWorkspaceId, dir, 'metabolomics'),
    mrs: await uploadPartnerFile(client, 'lead', consortiumWorkspaceId, dir, 'mrs'),
    pgx: await uploadPartnerFile(client, 'lead', consortiumWorkspaceId, dir, 'pgx'),
  };
}

function printDryRunPlan(dir: string): number {
  console.log('[precise-med:provision] --dry-run — planned calls, nothing sent:');
  console.log(`  verify data/manifest.json under ${dir}`);
  console.log('  POST /api/v1/organizations x3, /api/v1/workspaces x3, /api/v1/sites x4, /api/v1/organizations/:id/collaborations x2');
  console.log('  POST /api/v1/users x3, /api/v1/workspaces/:id/members x3, /api/v1/users/:id/roles x1');
  for (const tenant of TENANT_KEYS) console.log(`  workspace "${WORKSPACE_NAMES[tenant]}": glossary import`);
  console.log('  per centre: PUT subject-schema/draft, POST publish, POST subject-timepoints x2, POST subjects x40, PUT rows x80, POST subjects/promotions');
  console.log('  rung-2: GET + presigned PUT + PATCH finalize x2, PATCH :id/site x2');
  console.log('  partner files: POST + presigned PUT + PATCH finalize x3');
  console.log('  write run/seed-manifest.json');
  return ExitCode.Done;
}

/* eslint-disable no-void */
if (process.argv[1]?.endsWith('main.ts')) {
  void main(process.env, process.argv.slice(2)).then((code) => process.exit(code));
}
