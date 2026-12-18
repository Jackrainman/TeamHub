import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { MemberSchema, type Member, type SessionIdentity } from '@teamhub/hub-contracts';
import type { SessionManager } from './session-store.js';
import type { SqliteDatabase } from '../store/sqlite-db.js';
import { buildSessionCookie } from '../http/helpers.js';
import { fail } from '../lib/fail.js';

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface FeishuAuthOptions {
  appId: string;
  appSecret: string;
  redirectUri: string;
  tenantKey?: string;
  adminOpenIds?: readonly string[];
  fetcher?: Fetcher;
  now?: () => number;
  stateTtlMs?: number;
}
interface FeishuProfile { openId: string; name: string; avatarUrl?: string; tenantKey: string }
interface IdentityRow {
  appId: string; tenantKey: string; openId: string; memberId: string;
  displayName: string; avatarUrl?: string; linkedAt: string;
}
interface PendingLogin { browserToken: string; returnTo: string; expiresAt: number }

const OAUTH_COOKIE = 'teamhub_oauth';
const OAUTH_COOKIE_SECONDS = 300;
function readOauthCookie(request: FastifyRequest): string | null {
  const raw = request.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === OAUTH_COOKIE && rest.length) return rest.join('=');
  }
  return null;
}
function oauthCookie(value: string, secure?: boolean): string {
  return `${OAUTH_COOKIE}=${value}; HttpOnly; Path=/api/auth/feishu; SameSite=Lax; Max-Age=${value ? OAUTH_COOKIE_SECONDS : 0}${secure ? '; Secure' : ''}`;
}
function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value;
}

export class FeishuOauthStateStore {
  private readonly pending = new Map<string, PendingLogin>();
  constructor(private readonly now: () => number, private readonly ttlMs: number) {}
  issue(returnTo: string): { state: string; browserToken: string } {
    for (const [state, entry] of this.pending) if (entry.expiresAt <= this.now()) this.pending.delete(state);
    const state = randomBytes(32).toString('hex');
    const browserToken = randomBytes(32).toString('hex');
    this.pending.set(state, { browserToken, returnTo, expiresAt: this.now() + this.ttlMs });
    return { state, browserToken };
  }
  consume(state: string, browserToken: string | null): PendingLogin | undefined {
    const entry = this.pending.get(state);
    this.pending.delete(state);
    if (!entry || entry.expiresAt <= this.now() || !browserToken || entry.browserToken !== browserToken) return undefined;
    return entry;
  }
}

class FeishuOauthClient {
  private readonly fetcher: Fetcher;
  constructor(private readonly options: FeishuAuthOptions) { this.fetcher = options.fetcher ?? fetch; }
  async profile(code: string): Promise<FeishuProfile> {
    let tokenResponse: Response;
    try {
      tokenResponse = await this.fetcher('https://accounts.feishu.cn/oauth/v3/token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', client_id: this.options.appId, client_secret: this.options.appSecret,
          code, redirect_uri: this.options.redirectUri,
        }).toString(), signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error('FEISHU_OAUTH_EXCHANGE_FAILED');
    }
    const tokenBody = await tokenResponse.json().catch(() => null) as { access_token?: string } | null;
    if (!tokenResponse.ok || !tokenBody?.access_token) throw new Error('FEISHU_OAUTH_EXCHANGE_FAILED');
    let userResponse: Response;
    try {
      userResponse = await this.fetcher('https://open.feishu.cn/open-apis/authen/v1/user_info', {
        headers: { authorization: `Bearer ${tokenBody.access_token}` }, signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error('FEISHU_USER_INFO_FAILED');
    }
    const body = await userResponse.json().catch(() => null) as { data?: {
      open_id?: string; name?: string; avatar_url?: string; tenant_key?: string;
    } } | null;
    const profile = body?.data;
    if (!userResponse.ok || !profile?.open_id || !profile.name || !profile.tenant_key) throw new Error('FEISHU_USER_INFO_FAILED');
    return { openId: profile.open_id, name: profile.name, avatarUrl: profile.avatar_url, tenantKey: profile.tenant_key };
  }
}

export class SqliteFeishuIdentityStore {
  constructor(private readonly db: SqliteDatabase) {}
  assertTenant(tenantKey: string, configuredTenant?: string): void {
    if (configuredTenant && configuredTenant !== tenantKey) throw new Error('FEISHU_TENANT_FORBIDDEN');
    const state = this.db.getRow<{ tenantKey: string }>('feishu_auth_state', 'singleton');
    if (state && state.tenantKey !== tenantKey) throw new Error('FEISHU_TENANT_FORBIDDEN');
    if (!state) this.db.insertRow('feishu_auth_state', 'singleton', { tenantKey, recordedAt: new Date().toISOString() });
  }
  resolve(appId: string, profile: FeishuProfile, adminOpenIds: readonly string[]): Member | null {
    const id = `${appId}:${profile.openId}`;
    let identity = this.db.getRow<IdentityRow>('feishu_identity', id);
    if (!identity && adminOpenIds.includes(profile.openId)) {
      const admins = this.db.allRows<Member>('members').map((row) => MemberSchema.parse(row)).filter((member) => member.projectManager);
      if (admins.length === 1 && !this.db.allRows<IdentityRow>('feishu_identity').some((row) => row.memberId === admins[0].id)) {
        identity = {
          appId, tenantKey: profile.tenantKey, openId: profile.openId, memberId: admins[0].id,
          displayName: profile.name, avatarUrl: profile.avatarUrl, linkedAt: new Date().toISOString(),
        };
        this.db.insertRow('feishu_identity', id, identity);
      }
    }
    if (!identity && adminOpenIds.length === 0 && !this.db.allRows<IdentityRow>('feishu_identity').length) {
      // 首登引导：尚未配置 FEISHU_ADMIN_OPEN_IDS 且库里没有任何绑定时，
      // 若登录者的飞书姓名唯一对应一名项目管理成员，则自动绑定为管理员。
      const candidates = this.db.allRows<Member>('members').map((row) => MemberSchema.parse(row))
        .filter((member) => member.projectManager && member.displayName === profile.name);
      if (candidates.length === 1) {
        identity = {
          appId, tenantKey: profile.tenantKey, openId: profile.openId, memberId: candidates[0].id,
          displayName: profile.name, avatarUrl: profile.avatarUrl, linkedAt: new Date().toISOString(),
        };
        this.db.insertRow('feishu_identity', id, identity);
      }
    }
    if (!identity) return null;
    const bindingsForMember = this.db.allRows<IdentityRow>('feishu_identity').filter((row) => row.memberId === identity.memberId);
    if (bindingsForMember.length !== 1) return null;
    const member = this.db.getRow<Member>('members', identity.memberId);
    return member ? MemberSchema.parse(member) : null;
  }
}

function sessionForMember(member: Member): SessionIdentity {
  return {
    memberId: member.id, displayName: member.displayName, groupId: member.groupId,
    role: member.role, projectManager: member.projectManager ?? false, readOnly: false,
  };
}
function guestSession(appId: string, profile: FeishuProfile): SessionIdentity {
  const digest = createHash('sha256').update(`${appId}:${profile.openId}`).digest('hex').slice(0, 24);
  return {
    memberId: `feishu-guest:${digest}`, displayName: profile.name, groupId: 'unassigned',
    role: 'member', projectManager: false, readOnly: true,
  };
}

export function registerFeishuAuthRoutes(app: FastifyInstance, deps: {
  options: FeishuAuthOptions; sessions: SessionManager; db: SqliteDatabase; cookieSecure?: boolean;
}): void {
  const states = new FeishuOauthStateStore(deps.options.now ?? Date.now, deps.options.stateTtlMs ?? 5 * 60_000);
  const client = new FeishuOauthClient(deps.options);
  const identities = new SqliteFeishuIdentityStore(deps.db);
  app.get('/api/auth/feishu/start', async (request, reply) => {
    const query = request.query as { returnTo?: string };
    const pending = states.issue(safeReturnTo(query.returnTo));
    const authorize = new URL('https://accounts.feishu.cn/open-apis/authen/v1/authorize');
    authorize.searchParams.set('client_id', deps.options.appId);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('redirect_uri', deps.options.redirectUri);
    authorize.searchParams.set('state', pending.state);
    void reply.header('set-cookie', oauthCookie(pending.browserToken, deps.cookieSecure));
    return reply.redirect(authorize.toString());
  });
  app.get('/api/auth/feishu/callback', async (request, reply) => {
    const query = request.query as { code?: string; state?: string };
    const pending = query.state ? states.consume(query.state, readOauthCookie(request)) : undefined;
    void reply.header('set-cookie', oauthCookie('', deps.cookieSecure));
    if (!pending || !query.code) return fail(reply, 'OAUTH_STATE_INVALID', { status: 400, detail: 'OAuth state 无效或已过期' });
    let profile: FeishuProfile;
    try { profile = await client.profile(query.code); }
    catch { return fail(reply, 'FEISHU_OAUTH_FAILED', { status: 502, detail: '飞书登录失败，请重试' }); }
    try { identities.assertTenant(profile.tenantKey, deps.options.tenantKey); }
    catch { return fail(reply, 'FEISHU_TENANT_FORBIDDEN', { status: 403, detail: '该飞书账号不属于本团队' }); }
    const member = identities.resolve(deps.options.appId, profile, deps.options.adminOpenIds ?? []);
    const identity = member ? sessionForMember(member) : guestSession(deps.options.appId, profile);
    const token = deps.sessions.create(identity);
    void reply.header('set-cookie', [oauthCookie('', deps.cookieSecure), buildSessionCookie(token, { secure: deps.cookieSecure })]);
    return reply.redirect(pending.returnTo);
  });
}
