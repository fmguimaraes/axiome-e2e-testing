import { expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { containerOf, rows, sqlIn } from '../../AXI-3008/harness/records';

/** AXI-3093: where the memory of a project is kept: one database for each organisation, and the files of its papers. */
export interface Store { organizationId: string; database: string }

export const stores = () => rows<Store>('SELECT organization_id AS "organizationId", database_name AS database FROM project_memory_stores');

export const storeOf = (organizationId: string): string => {
  const found = stores().find((store) => store.organizationId === organizationId);
  expect(found, 'the organisation has a memory database').toBeTruthy();
  return found!.database;
};

const lines = (text: string) => text.split('\n').filter(Boolean);

/** Every database of the server whose name is that of a memory database, whether the platform still knows it or not. */
export const memoryDatabases = () => lines(sqlIn('postgres', String.raw`SELECT datname FROM pg_database WHERE datname LIKE 'axiome\_memory\_%'`));

const HOLDS_PROJECTS = "SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'project_id' ORDER BY table_name";
export const tablesOf = (database: string) => lines(sqlIn(database, HOLDS_PROJECTS));

/** The projects that any table of this database holds something of. */
export function projectsIn(database: string): string[] {
  const each = tablesOf(database).map((table) => `SELECT project_id FROM "${table}"`);
  return lines(sqlIn(database, `${each.join(' UNION ')};`));
}

/** Of one project, by table: how many rows. */
export function rowsOf(database: string, projectId: string): Record<string, number> {
  const each = tablesOf(database).map((table) => `SELECT '${table}', count(*) FROM "${table}" WHERE project_id = '${projectId}'`);
  return Object.fromEntries(lines(sqlIn(database, `${each.join(' UNION ALL ')};`)).map((line) => [line.split('|')[0], Number(line.split('|')[1])]));
}

/** Where the file of this paper is kept. Asked before the paper is removed. */
export const fileOf = (database: string, paperId: string) => sqlIn(database, `SELECT object_key FROM memory_papers WHERE id = '${paperId}';`);

/** Runs in a container of the platform, which has the address and the key of the file store, and says neither. */
const LIST = `
const { S3Client, ListObjectVersionsCommand } = require('@aws-sdk/client-s3');
const { S3_ENDPOINT: endpoint, S3_REGION: region = 'eu-west-3', S3_BUCKET: Bucket, S3_ACCESS_KEY: accessKeyId, S3_SECRET_KEY: secretAccessKey } = process.env;
const store = new S3Client({ endpoint, region, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } });
store.send(new ListObjectVersionsCommand({ Bucket, Prefix: process.argv[1] })).then(({ Versions = [], DeleteMarkers = [] }) => {
  console.log(JSON.stringify([...Versions, ...DeleteMarkers].map(({ Key }) => Key)));
});`;

/** Every version of the files whose name starts so, and what is left of a deleted one. */
export const versionsAt = (key: string): string[] =>
  JSON.parse(execFileSync('docker', ['exec', containerOf('organization-service'), 'node', '-e', LIST, key], { encoding: 'utf8' })) as string[];
