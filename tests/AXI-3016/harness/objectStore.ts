import { createHash, createHmac } from 'node:crypto';

/**
 * The file store behind Axiome, for what goes wrong there: a stored file that is gone or was
 * altered. Only for a throwaway stack, and only below the workspace of the test's own study.
 * Signed by hand (SigV4), as in `AXI-2320-report-store.ts`: this repository has no S3 client.
 */
const { E2E_STORAGE_S3_ENDPOINT: ENDPOINT = '', E2E_STORAGE_S3_BUCKET: BUCKET = '' } = process.env;
const { E2E_STORAGE_S3_ACCESS_KEY: ACCESS_KEY = '', E2E_STORAGE_S3_SECRET_KEY: SECRET_KEY = '' } = process.env;
const REGION = process.env.E2E_STORAGE_S3_REGION?.trim() || 'us-east-1';

export const HAS_OBJECT_STORE = Boolean(ENDPOINT && BUCKET && ACCESS_KEY && SECRET_KEY);
export const OBJECT_STORE_SKIP_REASON =
  'no file store to break — set E2E_STORAGE_S3_ENDPOINT/_BUCKET/_ACCESS_KEY/_SECRET_KEY of a throwaway stack';

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

async function send(method: string, key: string, query: Record<string, string> = {}, body: Uint8Array = new Uint8Array()): Promise<Buffer> {
  const url = new URL(ENDPOINT);
  const path = `/${[BUCKET, ...key.split('/')].filter(Boolean).map(encode).join('/')}`;
  const search = Object.keys(query).sort().map((name) => `${name}=${encode(query[name]!)}`).join('&');
  const time = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const headers = { host: url.host, 'x-amz-content-sha256': sha256(body), 'x-amz-date': time };
  const names = Object.keys(headers).join(';');
  const lines = Object.entries(headers).map(([name, value]) => `${name}:${value}`);
  const request = [method, path, search, ...lines, '', names, sha256(body)].join('\n');
  const scope = `${time.slice(0, 8)}/${REGION}/s3/aws4_request`;
  const signingKey = scope.split('/').reduce<string | Buffer>(hmac, `AWS4${SECRET_KEY}`);
  const signature = hmac(signingKey as Buffer, ['AWS4-HMAC-SHA256', time, scope, sha256(request)].join('\n')).toString('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${ACCESS_KEY}/${scope}, SignedHeaders=${names}, Signature=${signature}`;
  const { host: _host, ...sent } = headers;
  const answer = await fetch(`${url.origin}${path}${search && `?${search}`}`, {
    method,
    headers: { ...sent, authorization },
    body: method === 'PUT' ? Buffer.from(body) : undefined,
  });
  if (!answer.ok) throw new Error(`File store: ${method} answered ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
}

/** Files Axiome stored. */
export interface StoredFiles {
  remove(): Promise<void>;
  /** Other bytes of the same length: no longer the files that were uploaded. */
  alter(): Promise<void>;
  putBack(): Promise<void>;
}

/** The stored files of the workspace whose key fits: at least one. */
export async function storedFiles(workspaceId: string, fits: (key: string) => boolean): Promise<StoredFiles> {
  const list = await send('GET', '', { 'list-type': '2', 'max-keys': '1000', prefix: `workspaces/${workspaceId}/` });
  const all = [...list.toString().matchAll(/<Key>([^<]+)<\/Key>/g)].map(([, key]) => key!);
  const files = await Promise.all(all.filter(fits).map(async (key) => ({ key, bytes: await send('GET', key) })));
  if (files.length === 0) throw new Error(`None of the ${all.length} stored files fits`);
  const forEach = async (act: (file: { key: string; bytes: Buffer }) => Promise<unknown>) => void (await Promise.all(files.map(act)));
  return {
    remove: () => forEach(({ key }) => send('DELETE', key)),
    alter: () => forEach(({ key, bytes }) => send('PUT', key, {}, bytes.map((byte) => byte ^ 1))),
    putBack: () => forEach(({ key, bytes }) => send('PUT', key, {}, bytes)),
  };
}
