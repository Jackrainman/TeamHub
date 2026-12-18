import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { GroupSchema, MemberSchema } from '@teamhub/hub-contracts';
import { FixedClock } from '../../src/clock.js';
import { buildHubServer } from '../../src/server.js';
import { openV1Database, type V1Database } from '../../src/store/v1-database.js';
import { createSystemModule, type SystemPublicApi } from '../../src/modules/system/public.js';

export interface TestHub {
  app: FastifyInstance;
  database: V1Database;
  system: SystemPublicApi;
  root: string;
  close: () => Promise<void>;
}

function feishuTestFetcher(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url === 'https://accounts.feishu.cn/oauth/v3/token') {
    const body = new URLSearchParams(String(init?.body));
    const code = body.get('code') ?? '';
    return Promise.resolve(Response.json({ access_token: `uat_${code}`, token_type: 'Bearer' }));
  }
  if (url === 'https://open.feishu.cn/open-apis/authen/v1/user_info') {
    const authorization = init?.headers as Record<string, string>;
    const username = authorization.authorization.replace('Bearer uat_', '');
    return Promise.resolve(Response.json({ data: {
      open_id: `ou_${username}`, name: username, avatar_url: 'https://example.invalid/avatar.png',
      tenant_key: username === 'other-tenant' ? 'tenant_other' : 'tenant_test',
    } }));
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}

export function createTestHub(now = '2026-11-17T04:00:00.000Z', options: {
  aiFetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  reimburseRemote?: {
    createReimburseRecord(fields: Record<string, unknown>): Promise<string>;
    updateReimburseRecord(recordId: string, fields: Record<string, unknown>): Promise<void>;
    getReimburseRecord(recordId: string): Promise<{ record_id: string; fields: Record<string, unknown> }>;
    uploadReimburseAttachment(file: { name: string; content: Buffer }): Promise<string>;
  };
} = {}): TestHub {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'teamhub-v1-server-'));
  const database = openV1Database(path.join(root, 'teamhub.sqlite'));
  database.initialize({ dataMode: 'real', identityMode: 'identity' }, new Date(now));
  const group = GroupSchema.parse({ id: 'grp-v1-1', name: '电路', kind: 'custom' });
  const members = [
    { id: 'member-v1-1', displayName: 'owner', grade: 'junior' as const, projectManager: false },
    { id: 'member-v1-2', displayName: 'reviewer', grade: 'senior' as const, projectManager: false },
    { id: 'member-v1-3', displayName: 'admin', grade: 'senior' as const, projectManager: true },
  ].map((member) => MemberSchema.parse({
    ...member,
    role: 'member',
    groupId: group.id,
    updatedAt: new Date(now).toISOString(),
  }));
  database.db.tx(() => {
    database.db.insertRow('groups', group.id, group);
    for (const member of members) {
      database.db.insertRow('members', member.id, member);
      database.db.insertRow('feishu_identity', `cli_test:ou_${member.displayName}`, {
        appId: 'cli_test', tenantKey: 'tenant_test', openId: `ou_${member.displayName}`,
        memberId: member.id, displayName: member.displayName, linkedAt: new Date(now).toISOString(),
      });
    }
  });
  const system = createSystemModule(database.db).publicApi;
  const evidenceDir = path.join(root, 'evidence');
  process.env.TEAMHUB_EVIDENCE_FILES_DIR = evidenceDir;
  let testRecordSequence = 0;
  const remoteFields = new Map<string, Record<string, unknown>>();
  const defaultReimburseRemote = {
    async createReimburseRecord(fields: Record<string, unknown>) {
      testRecordSequence += 1;
      const recordId = `rec-test-${testRecordSequence}`;
      remoteFields.set(recordId, { ...fields });
      return recordId;
    },
    async updateReimburseRecord(recordId: string, fields: Record<string, unknown>) { remoteFields.set(recordId, { ...fields }); },
    async getReimburseRecord(recordId: string) {
      const fields = remoteFields.get(recordId);
      if (!fields) throw new Error('missing test record');
      return { record_id: recordId, fields };
    },
    async uploadReimburseAttachment(file: { name: string; content: Buffer }) { return `token-${file.name}`; },
  };
  const app = buildHubServer({
    database,
    clock: new FixedClock(new Date(now)),
    feishuAuth: {
      appId: 'cli_test', appSecret: 'test-only-secret',
      redirectUri: 'http://localhost/api/auth/feishu/callback', tenantKey: 'tenant_test',
      adminOpenIds: ['ou_admin'], fetcher: feishuTestFetcher,
    },
    ai: options.aiFetcher ? { fetcher: options.aiFetcher } : undefined,
    reimburse: { remote: options.reimburseRemote ?? defaultReimburseRemote },
  });
  return {
    app, database, system, root,
    close: async () => {
      await app.close();
      database.close();
      delete process.env.TEAMHUB_EVIDENCE_FILES_DIR;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

export async function startOauth(app: FastifyInstance, returnTo = '/') {
  const response = await app.inject({ method: 'GET', url: `/api/auth/feishu/start?returnTo=${encodeURIComponent(returnTo)}` });
  const location = new URL(response.headers.location ?? 'http://invalid.local');
  const state = location.searchParams.get('state') ?? '';
  const cookies = Array.isArray(response.headers['set-cookie']) ? response.headers['set-cookie'] : [response.headers['set-cookie'] ?? ''];
  const oauthCookie = cookies.find((cookie) => cookie.startsWith('teamhub_oauth='))?.split(';')[0] ?? '';
  return { response, location, state, oauthCookie };
}

export async function login(app: FastifyInstance, username: string): Promise<string> {
  const { state, oauthCookie } = await startOauth(app);
  const response = await app.inject({
    method: 'GET', url: `/api/auth/feishu/callback?code=${encodeURIComponent(username)}&state=${state}`,
    headers: { cookie: oauthCookie },
  });
  if (response.statusCode !== 302) throw new Error(`login failed: ${response.statusCode} ${response.body}`);
  const cookies = Array.isArray(response.headers['set-cookie']) ? response.headers['set-cookie'] : [response.headers['set-cookie'] ?? ''];
  const cookie = cookies.find((item) => item.startsWith('teamhub_session='))?.split(';')[0];
  if (!cookie) throw new Error(`login returned no session: ${response.body}`);
  return cookie;
}
export function memberId(hub: TestHub, displayName: string): string {
  const member = hub.system.listMembers().find(item => item.displayName === displayName);
  if (!member) throw new Error(`missing fixture member ${displayName}`);
  return member.id;
}
