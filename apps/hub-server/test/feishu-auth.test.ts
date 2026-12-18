import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, login, startOauth, type TestHub } from './support/build-test-hub-server.js';

let hub: TestHub | undefined;
afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

describe('Feishu OAuth authentication', () => {
  it('requires authentication for business reads and removes PIN login routes', async () => {
    hub = createTestHub();
    expect((await hub.app.inject({ method: 'GET', url: '/api/tasks' })).statusCode).toBe(401);
    const pinLogin = await hub.app.inject({ method: 'POST', url: '/api/session', payload: { username: 'owner', pin: 'obsolete' } });
    expect(pinLogin.statusCode).toBe(404);
    const ownerCookie = await login(hub.app, 'owner');
    expect((await hub.app.inject({ method: 'PUT', url: '/api/members/member-v1-1/pin', headers: { cookie: ownerCookie }, payload: { pin: '12345678' } })).statusCode).toBe(404);
  });

  it('starts OAuth with a short-lived state bound to a pre-login cookie', async () => {
    hub = createTestHub();
    const { response, location } = await startOauth(hub.app, '/settings');
    expect(response.statusCode).toBe(302);
    expect(location.origin).toBe('https://accounts.feishu.cn');
    expect(location.pathname).toBe('/open-apis/authen/v1/authorize');
    expect(location.searchParams.get('client_id')).toBe('cli_test');
    expect(location.searchParams.get('response_type')).toBe('code');
    expect(location.searchParams.get('redirect_uri')).toBe('http://localhost/api/auth/feishu/callback');
    expect(location.searchParams.get('state')).toMatch(/^[a-f0-9]{64}$/);
    expect(location.searchParams.has('scope')).toBe(false);
    expect(response.headers['set-cookie']?.toString()).toContain('teamhub_oauth=');
  });

  it('rejects a state mismatch before exchanging the authorization code', async () => {
    hub = createTestHub();
    const { oauthCookie } = await startOauth(hub.app);
    const response = await hub.app.inject({
      method: 'GET', url: '/api/auth/feishu/callback?code=owner&state=wrong', headers: { cookie: oauthCookie },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('OAUTH_STATE_INVALID');
  });

  it('creates a normal member session only for a bound open_id in the configured tenant', async () => {
    hub = createTestHub();
    const cookie = await login(hub.app, 'owner');
    const session = await hub.app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    expect(session.statusCode).toBe(200);
    expect(session.json().session).toMatchObject({ memberId: 'member-v1-1', displayName: 'owner', readOnly: false });
    expect(session.json().mustSetPin).toBeUndefined();
  });

  it('allows an unbound open_id as a read-only guest without creating a member', async () => {
    hub = createTestHub();
    const before = hub.system.listMembers().length;
    const cookie = await login(hub.app, 'unbound');
    const session = await hub.app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    expect(session.json().session).toMatchObject({ displayName: 'unbound', readOnly: true, projectManager: false });
    expect(hub.system.listMembers()).toHaveLength(before);
    expect((await hub.app.inject({ method: 'GET', url: '/api/tasks', headers: { cookie } })).statusCode).toBe(200);
    const write = await hub.app.inject({ method: 'POST', url: '/api/groups', headers: { cookie }, payload: { name: '禁止写入' } });
    expect(write.statusCode).toBe(403);
    expect(write.json().code).toBe('READ_ONLY_GUEST');
  });

  it('rejects a different tenant and replays of the same state', async () => {
    hub = createTestHub();
    const started = await startOauth(hub.app);
    const url = `/api/auth/feishu/callback?code=other-tenant&state=${started.state}`;
    const rejected = await hub.app.inject({ method: 'GET', url, headers: { cookie: started.oauthCookie } });
    expect(rejected.statusCode).toBe(403);
    expect(rejected.json().code).toBe('FEISHU_TENANT_FORBIDDEN');
    const replay = await hub.app.inject({ method: 'GET', url, headers: { cookie: started.oauthCookie } });
    expect(replay.statusCode).toBe(400);
  });
});
