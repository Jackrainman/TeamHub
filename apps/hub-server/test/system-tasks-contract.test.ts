import { afterEach, describe, expect, it } from 'vitest';
import type { SystemTasksPort } from '../src/modules/system/public.js';
import { createTestHub, login, TEST_PASSWORDS, type TestHub } from './support/build-test-hub-server.js';
import { createTasksContractFixture } from './support/tasks-public-contract-fixture.js';
import { feishuTaskRecord, seedFeishuMirror } from './support/feishu-mirror.js';

let hub: TestHub | undefined;
afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

describe('system → tasks query public contract', () => {
  it('provides mirror-backed group occupancy and export rows consumed by system', async () => {
    const fixture = createTasksContractFixture();
    hub = fixture.hub;
    const tasks: SystemTasksPort = fixture.tasks;
    const groupId = hub.system.listGroups()[0].id;
    expect(tasks.hasTasksInGroup(groupId)).toBe(false);
    await seedFeishuMirror(hub, [feishuTaskRecord('rec-export', 'task-v1-export', {
      标题: '公开导出契约', 备注: 'system 不读 tasks 表', 状态: '待启动',
    })]);

    expect(tasks.hasTasksInGroup(groupId)).toBe(true);
    expect(tasks.hasTasksInGroup('grp-v1-missing')).toBe(false);
    expect(tasks.listForExport()).toEqual([{
      id: 'task-v1-export', title: '公开导出契约', groupId, status: 'pending',
      plannedStart: '2026-11-16', plannedEnd: '2026-11-22', rawSummary: 'system 不读 tasks 表',
    }]);
    const adminCookie = await login(hub.app, 'admin', TEST_PASSWORDS.admin);
    const exported = await hub.app.inject({ method: 'GET', url: '/api/export/tasks', headers: { cookie: adminCookie } });
    expect(exported.statusCode).toBe(200);
    expect(exported.body).toContain('task-v1-export');
    expect(exported.body).toContain('公开导出契约');
  });

  it('keeps group deletion conflict behavior through the mirror-backed task query', async () => {
    hub = createTestHub();
    const adminCookie = await login(hub.app, 'admin', TEST_PASSWORDS.admin);
    const createdGroup = await hub.app.inject({
      method: 'POST', url: '/api/groups', headers: { cookie: adminCookie }, payload: { name: '任务占用组' },
    });
    const groupId = createdGroup.json().group.id;
    await seedFeishuMirror(hub, [feishuTaskRecord('rec-occupied', 'task-v1-occupied', {
      组: '任务占用组', 标题: '阻止删组', 备注: 'hasTasksInGroup 契约',
    })]);
    const deleted = await hub.app.inject({ method: 'DELETE', url: `/api/groups/${groupId}`, headers: { cookie: adminCookie } });
    expect(deleted.statusCode).toBe(409);
    expect(deleted.json()).toMatchObject({ code: 'CONFLICT', detail: '该组下还有任务' });
  });
});
