import { afterEach, describe, expect, it } from 'vitest';
import type { TaskDirectoryPort } from '../src/modules/tasks/public.js';
import { createTestHub, login, memberId, TEST_PASSWORDS, type TestHub } from './support/build-test-hub-server.js';
import { feishuTaskRecord, seedFeishuMirror } from './support/feishu-mirror.js';

let hub: TestHub | undefined;
afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

describe('tasks → system directory public contract', () => {
  it('does not expose PIN hashes through the system or task directory public APIs', () => {
    hub = createTestHub();
    const directory: TaskDirectoryPort = hub.system;
    expect(hub.system.listMembers()).toHaveLength(3);
    for (const member of hub.system.listMembers()) expect(member).not.toHaveProperty('pinHash');
    expect(directory.listMembers()).toHaveLength(3);
    for (const member of directory.listMembers()) expect(member).not.toHaveProperty('pinHash');
  });

  it('provides members and groups used by Feishu mirror normalization', async () => {
    hub = createTestHub();
    const directory: TaskDirectoryPort = hub.system;
    expect(directory.listGroups().map((group) => group.name)).toContain('电路');
    expect(directory.listMembers().map((member) => member.displayName)).toEqual(
      expect.arrayContaining(['owner', 'reviewer', 'admin']),
    );
    await seedFeishuMirror(hub, [feishuTaskRecord('rec-directory', 'task-v1-directory', { 标题: '目录契约任务' })]);
    const cookie = await login(hub.app, 'owner', TEST_PASSWORDS.owner);
    const response = await hub.app.inject({ method: 'GET', url: '/api/tasks', headers: { cookie } });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().tasks[0]).toMatchObject({
      id: 'task-v1-directory', groupId: directory.listGroups()[0].id, ownerId: memberId(hub, 'owner'),
    });
  });
});
