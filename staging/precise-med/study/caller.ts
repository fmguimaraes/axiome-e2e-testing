/**
 * AXI-2904 (FR19, NFR4, NFR5). Two `Caller` implementations over `staging/client/RestClient.ts`
 * (the W1-decided reuse target), both logging in both actors up front:
 *
 *  - `RestLiveCaller`: every call goes to the configured base URL. This is the path the live run
 *    (story G, AXI-2908) uses — never exercised against the shared demo stack by this story's own
 *    tests (NFR5: this story performs no write against it; `*.spec.ts` uses `FakeCaller` instead).
 *  - `DryRunCaller`: GETs pass through to the real base URL (read-only route/shape probes are
 *    allowed — see the epic's common rules); every write (POST/PUT/PATCH/DELETE) is a no-op that returns
 *    a synthesised 200 and records what it would have sent, never reaching the network.
 */
import { RestClient } from '../../client/RestClient';
import type { Actor, Caller, CallResult } from './types';

export interface LiveCallerOptions {
  baseUrl: string;
  workspaceId: string;
  lead: { email: string; password: string };
  investigator: { email: string; password: string };
}

async function loggedInClient(opts: LiveCallerOptions): Promise<RestClient> {
  const client = new RestClient({ baseUrl: opts.baseUrl });
  await client.login('lead', opts.lead.email, opts.lead.password);
  await client.login('investigator', opts.investigator.email, opts.investigator.password);
  return client;
}

/** `X-Workspace-Id` is required by every `/projects/**` and most `/semantic-profiles/**` routes. */
function withWorkspaceHeader(client: RestClient, workspaceId: string, actor: Actor) {
  return (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
    client.as(actor, method, path, body, { 'X-Workspace-Id': workspaceId });
}

export class RestLiveCaller implements Caller {
  readonly dryRun = false;
  private constructor(
    private readonly client: RestClient,
    private readonly workspaceId: string,
  ) {}

  static async create(opts: LiveCallerOptions): Promise<RestLiveCaller> {
    return new RestLiveCaller(await loggedInClient(opts), opts.workspaceId);
  }

  private call<T>(actor: Actor, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<CallResult<T>> {
    return withWorkspaceHeader(this.client, this.workspaceId, actor)(method, path, body) as Promise<CallResult<T>>;
  }

  get<T>(actor: Actor, path: string) {
    return this.call<T>(actor, 'GET', path);
  }
  post<T>(actor: Actor, path: string, body?: unknown) {
    return this.call<T>(actor, 'POST', path, body);
  }
  put<T>(actor: Actor, path: string, body?: unknown) {
    return this.call<T>(actor, 'PUT', path, body);
  }
  patch<T>(actor: Actor, path: string, body?: unknown) {
    return this.call<T>(actor, 'PATCH', path, body);
  }
  delete<T>(actor: Actor, path: string) {
    return this.call<T>(actor, 'DELETE', path);
  }
}

export interface DryRunWrite {
  actor: Actor;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: unknown;
}

/** Never performs a write. GETs delegate to the given `reader` (a `RestLiveCaller` or a fake). */
export class DryRunCaller implements Caller {
  readonly dryRun = true;
  readonly wouldHaveWritten: DryRunWrite[] = [];

  constructor(private readonly reader: Pick<Caller, 'get'>) {}

  get<T>(actor: Actor, path: string) {
    return this.reader.get<T>(actor, path);
  }

  private noop<T>(actor: Actor, method: DryRunWrite['method'], path: string, body: unknown): Promise<CallResult<T>> {
    this.wouldHaveWritten.push({ actor, method, path, body });
    return Promise.resolve({ status: 200, body: undefined });
  }

  post<T>(actor: Actor, path: string, body?: unknown) {
    return this.noop<T>(actor, 'POST', path, body);
  }
  put<T>(actor: Actor, path: string, body?: unknown) {
    return this.noop<T>(actor, 'PUT', path, body);
  }
  patch<T>(actor: Actor, path: string, body?: unknown) {
    return this.noop<T>(actor, 'PATCH', path, body);
  }
  delete<T>(actor: Actor, path: string) {
    return this.noop<T>(actor, 'DELETE', path, undefined);
  }
}
