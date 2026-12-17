import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, login, memberId, TEST_PASSWORDS, type TestHub } from './support/build-test-hub-server.js';
import { feishuTaskRecord, seedFeishuMirror } from './support/feishu-mirror.js';
import { SqliteTaskMirrorRepository } from '../src/modules/integrations/public.js';

let hub: TestHub | undefined;
afterEach(async () => {
  if (hub) await hub.close();
  hub = undefined;
  delete process.env.FEISHU_APP_SECRET;
});

describe('read-only Feishu tasks API', () => {
  it('serves mirror tasks, filters and source metadata without exposing credentials', async () => {
    hub = createTestHub();
    process.env.FEISHU_APP_SECRET = 'response-must-not-contain-this';
    await seedFeishuMirror(hub, [
      feishuTaskRecord('rec-1', 'task-v1-1', { 标题: '本人镜像任务' }),
      feishuTaskRecord('rec-2', 'task-v1-2', { 标题: '他人镜像任务', 负责人: 'reviewer' }),
    ]);
    const cookie = await login(hub.app, 'owner', TEST_PASSWORDS.owner);
    const response = await hub.app.inject({ method: 'GET', url: '/api/tasks?scope=mine', headers: { cookie } });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().tasks).toHaveLength(1);
    expect(response.json().tasks[0]).toMatchObject({
      id: 'task-v1-1', title: '本人镜像任务', ownerId: memberId(hub, 'owner'),
      feishu: { recordId: 'rec-1', observedTiming: true },
    });
    expect(response.json().source).toMatchObject({
      kind: 'feishu-bitable', label: '飞书', status: 'success', recordCount: 2,
      lastSuccessAt: '2026-11-17T04:00:00.000Z',
    });
    expect(response.body).not.toContain('response-must-not-contain-this');
    expect(response.body).not.toContain('rawPayload');
    expect(hub.database.db.rowCount('tasks')).toBe(0);
  });

  it('rejects every legacy task write with 403 and leaves both stores unchanged', async () => {
    hub = createTestHub();
    await seedFeishuMirror(hub, [feishuTaskRecord('rec-1', 'task-v1-1')]);
    const cookie = await login(hub.app, 'owner', TEST_PASSWORDS.owner);
    const writes = [
      '/api/tasks',
      '/api/weeks/2026-W47/tasks',
      '/api/tasks/task-v1-1/edit',
      '/api/tasks/task-v1-1/schedule',
      '/api/tasks/task-v1-1/weeks',
      '/api/tasks/task-v1-1/claim',
      '/api/tasks/task-v1-1/status',
      '/api/tasks/task-v1-1/complete',
      '/api/tasks/task-v1-1/review',
    ];
    const mirror = new SqliteTaskMirrorRepository(hub.database.db);
    const before = JSON.stringify(mirror.listRows());
    for (const url of writes) {
      for (const headers of [{ cookie }, {}]) {
        const response = await hub.app.inject({ method: 'POST', url, headers, payload: {} });
        expect(response.statusCode, `${url} ${response.body}`).toBe(403);
        expect(response.json()).toMatchObject({ code: 'TASK_SOURCE_READONLY' });
      }
    }
    expect(JSON.stringify(mirror.listRows())).toBe(before);
    expect(hub.database.db.rowCount('tasks')).toBe(0);
  });
});
