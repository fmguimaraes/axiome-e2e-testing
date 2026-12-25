import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { apiUrl } from '../../../config/env';
import { seedAdminEmail, seedAdminPassword } from '../../../preflight/preflight';

const ADMIN = { email: seedAdminEmail(), password: seedAdminPassword() };

export interface Person {
  email: string;
  password: string;
}

export interface Answer<Body = never> {
  status: number;
  body: Body;
}

/** One signed-in person at the gateway. */
export class ApiCaller {
  private constructor(
    private readonly token: string,
    private readonly workspaceId: string | null,
  ) {}

  static async signIn(person: Person, workspaceId: string | null = null): Promise<ApiCaller> {
    const signedOut = new ApiCaller('', null);
    const { accessToken } = await signedOut.expectOk<{ accessToken: string }>('POST', '/auth/login', person);
    return new ApiCaller(accessToken, workspaceId);
  }

  in(workspaceId: string): ApiCaller {
    return new ApiCaller(this.token, workspaceId);
  }

  async send<Body>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer<Body>> {
    const isFile = body instanceof Uint8Array;
    const response = await fetch(apiUrl(`/api/v1${path}`), {
      method,
      headers: {
        'content-type': isFile ? 'application/octet-stream' : 'application/json',
        ...(this.token && { authorization: `Bearer ${this.token}` }),
        ...(this.workspaceId && { 'x-workspace-id': this.workspaceId }),
        ...headers,
      },
      body: isFile ? Buffer.from(body) : body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as Body };
  }

  async expectOk<Body>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Body> {
    const answer = await this.send<Body>(method, path, body, headers);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  }
}

/** A project of its own, with a writer who can edit it and a person who cannot open it. */
export interface Study {
  projectId: string;
  projectName: string;
  workspaceId: string;
  organizationId: string;
  writer: Person;
  outsider: Person;
  /** The writer, in the project's workspace. */
  api: ApiCaller;
}

async function register(name: string): Promise<{ person: Person; id: string }> {
  const person = { email: `${name}.${randomUUID().slice(0, 8)}@axiome.local`, password: 'Local-user-1!' };
  const body = { ...person, firstName: name, lastName: 'E2E' };
  await (await ApiCaller.signIn(ADMIN)).expectOk('POST', '/auth/register', body);
  const { id } = await (await ApiCaller.signIn(person)).expectOk<{ id: string }>('GET', '/auth/me');
  return { person, id };
}

async function join(workspaceId: string, organizationId: string, userId: string, role: 'editor' | 'admin' | 'viewer'): Promise<void> {
  const admin = await ApiCaller.signIn(ADMIN, workspaceId);
  await admin.expectOk('POST', `/organizations/${organizationId}/department-users`, { userId });
  await admin.expectOk('POST', `/workspaces/${workspaceId}/members`, { userId, organizationId, role });
}

export async function createStudy(): Promise<Study> {
  const admin = await ApiCaller.signIn(ADMIN);
  const label = `AXI-3016 ${randomUUID().slice(0, 8)}`;
  const org = await admin.expectOk<{ id: string }>('POST', '/organizations', { name: label, type: 'biotech' });
  const workspace = { name: label, description: 'E2E', type: 'internal', ownerOrganizationId: org.id };
  const { id: workspaceId } = await admin.expectOk<{ id: string }>('POST', '/workspaces', workspace);
  const [writer, outsider] = [await register('writer'), await register('outsider')];
  await join(workspaceId, org.id, writer.id, 'editor');
  const project = { name: `Study ${label}`, workspaceId };
  const { id: projectId } = await admin.in(workspaceId).expectOk<{ id: string }>('POST', '/projects', project);
  const api = await ApiCaller.signIn(writer.person, workspaceId);
  const place = { projectId, projectName: project.name, workspaceId, organizationId: org.id };
  return { ...place, writer: writer.person, outsider: outsider.person, api };
}

/** The platform administrator, in the study's workspace. */
export function administrator({ workspaceId }: Study): Promise<ApiCaller> {
  return ApiCaller.signIn(ADMIN, workspaceId);
}

/** Another member of the study's workspace, who may approve what the writer wrote. */
export async function addApprover({ workspaceId, organizationId }: Study): Promise<ApiCaller> {
  const { person, id } = await register('approver');
  await join(workspaceId, organizationId, id, 'admin');
  return ApiCaller.signIn(person, workspaceId);
}

/** A member of the study's workspace who may read its projects and write nothing. */
export async function addReader({ workspaceId, organizationId }: Study): Promise<Person> {
  const { person, id } = await register('reader');
  await join(workspaceId, organizationId, id, 'viewer');
  return person;
}

/** Another project of the same workspace, which the writer can open too. */
export async function createSecondProject(study: Study, projectName = `Other ${study.projectName}`): Promise<Study> {
  const project = { name: projectName, workspaceId: study.workspaceId };
  const { id: projectId } = await (await administrator(study)).expectOk<{ id: string }>('POST', '/projects', project);
  return { ...study, projectId, projectName };
}

/** A report space of the project, and its root path. */
export async function createReport(study: Study, name: string): Promise<string> {
  const root = `/projects/${study.projectId}/report-spaces`;
  const { id } = await study.api.expectOk<{ id: string }>('POST', root, { name });
  return `${root}/${id}`;
}

/** Uploads a table package to a report space, and waits until the server has read it. */
export async function deliverTables({ api }: Study, root: string, tables: string | Uint8Array): Promise<string> {
  const file = typeof tables === 'string' ? readFileSync(tables) : tables;
  const { delivery } = await api.expectOk<{ delivery: { id: string } }>('POST', `${root}/deliveries`, file, {
    'x-file-name': 'tables.zip',
  });
  await expect
    .poll(
      async () => (await api.expectOk<{ ingestionStatus: string }>('GET', `${root}/deliveries/${delivery.id}`)).ingestionStatus,
      { timeout: 60_000 },
    )
    .toBe('ingested');
  return delivery.id;
}
