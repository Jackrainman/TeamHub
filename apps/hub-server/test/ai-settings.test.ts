import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, login, type TestHub } from './support/build-test-hub-server.js';

let hub: TestHub | undefined;
afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

describe('administrator AI settings', () => {
  it('requires authentication and administrator permission', async () => {
    hub = createTestHub();
    expect((await hub.app.inject({ method: 'GET', url: '/api/system/ai-settings' })).statusCode).toBe(401);
    const owner = await login(hub.app, 'owner');
    expect((await hub.app.inject({ method: 'GET', url: '/api/system/ai-settings', headers: { cookie: owner } })).statusCode).toBe(403);
    const admin = await login(hub.app, 'admin');
    const response = await hub.app.inject({ method: 'GET', url: '/api/system/ai-settings', headers: { cookie: admin } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ baseUrl: 'http://127.0.0.1:3001', hasApiKey: false });
  });

  it('stores keys outside app_settings and returns only a mask', async () => {
    hub = createTestHub();
    const admin = await login(hub.app, 'admin');
    const secret = 'test-api-key-never-return';
    const saved = await hub.app.inject({ method: 'PUT', url: '/api/system/ai-settings', headers: { cookie: admin },
      payload: { baseUrl: 'http://127.0.0.1:3001', model: 'model-a', apiKey: secret } });
    expect(saved.statusCode).toBe(200);
    expect(saved.body).not.toContain(secret);
    expect(saved.json()).toMatchObject({ hasApiKey: true, model: 'model-a' });
    expect(saved.json().apiKey).not.toBe(secret);
    const read = await hub.app.inject({ method: 'GET', url: '/api/system/ai-settings', headers: { cookie: admin } });
    expect(read.body).not.toContain(secret);
    const setup = await hub.app.inject({ method: 'GET', url: '/api/setup/state' });
    expect(setup.body).not.toContain(secret);
    expect(setup.body).not.toContain('ai_settings');
    expect(hub.database.db.getRow<Record<string, unknown>>('app_settings', 'singleton')).not.toHaveProperty('apiKey');
    const kept = await hub.app.inject({ method: 'PUT', url: '/api/system/ai-settings', headers: { cookie: admin },
      payload: { baseUrl: 'http://127.0.0.1:3001', model: 'model-b' } });
    expect(kept.json().hasApiKey).toBe(true);
    const cleared = await hub.app.inject({ method: 'PUT', url: '/api/system/ai-settings', headers: { cookie: admin },
      payload: { baseUrl: 'http://127.0.0.1:3001', model: 'model-b', apiKey: '' } });
    expect(cleared.json().hasApiKey).toBe(false);
  });

  it('tests the connection from the server and lists models without leaking secrets', async () => {
    const seen: { url: string; authorization?: string }[] = [];
    hub = createTestHub(undefined, { aiFetcher: async (input, init) => {
      const url = String(input);
      seen.push({ url, authorization: (init?.headers as Record<string, string>)?.authorization });
      return Response.json({ data: [{ id: 'model-a' }, { id: 'model-b' }] });
    } });
    const admin = await login(hub.app, 'admin');
    const secret = 'test-connection-key';
    await hub.app.inject({ method: 'PUT', url: '/api/system/ai-settings', headers: { cookie: admin },
      payload: { baseUrl: 'http://127.0.0.1:3001', model: 'model-a', apiKey: secret } });
    const response = await hub.app.inject({ method: 'POST', url: '/api/system/ai-settings/test', headers: { cookie: admin }, payload: {} });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, models: ['model-a', 'model-b'] });
    expect(response.body).not.toContain(secret);
    expect(seen).toEqual([{ url: 'http://127.0.0.1:3001/v1/models', authorization: `Bearer ${secret}` }]);
  });
});
