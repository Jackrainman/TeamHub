import { afterEach, describe, expect, it } from 'vitest';
import type { FeishuBitableRecord } from '../src/modules/integrations/public.js';
import { FeishuBitableSource } from '../src/modules/integrations/public.js';
import { SqliteTaskMirrorRepository } from '../src/modules/integrations/public.js';
import { createTestHub, memberId, type TestHub } from './support/build-test-hub-server.js';

let hub: TestHub | undefined;
afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

function record(id: string, taskId: string, title = id): FeishuBitableRecord {
  return {
    record_id: id,
    fields: {
      TeamHubID: taskId, 标题: title, 组: '电路', 负责人: 'owner', 协作人: 'reviewer',
      状态: '进行中', 开始日期: Date.parse('2026-11-16T00:00:00.000Z'),
      结束日期: Date.parse('2026-11-22T00:00:00.000Z'), 备注: `${title}备注`,
    },
  };
}

function sourceFor(testHub: TestHub, records: () => Promise<FeishuBitableRecord[]>, now: () => Date): FeishuBitableSource {
  return new FeishuBitableSource({
    db: testHub.database.db,
    directory: testHub.system,
    clock: { now },
    appToken: 'base-token', tableId: 'table-id', tenantOrigin: 'https://example.test',
    remote: { listAllTaskRecords: records },
  });
}

describe('Feishu mirror sync', () => {
  it('commits a complete snapshot and reads only normalized mirror tasks', async () => {
    hub = createTestHub();
    let now = new Date('2026-12-17T02:00:00.000Z');
    const records = [record('rec-1', 'task-v1-1', '镜像一'), record('rec-2', 'task-v1-2', '镜像二')];
    const source = sourceFor(hub, async () => records, () => now);
    const stats = await source.syncTasks();
    expect(stats).toMatchObject({ status: 'success', fetched: 2, upserted: 2, unchanged: 0, tombstoned: 0, issues: 0 });
    expect(source.listTasks().map(task => task.id)).toEqual(['task-v1-1', 'task-v1-2']);
    expect(source.getTask('task-v1-1')).toMatchObject({
      ownerId: memberId(hub, 'owner'), collaboratorIds: [memberId(hub, 'reviewer')],
      feishu: { recordId: 'rec-1', recordUrl: 'https://example.test/base/base-token?table=table-id&record=rec-1' },
    });
    expect(source.getSourceInfo(now)).toMatchObject({ kind: 'feishu-bitable', status: 'success', recordCount: 2, stale: false });
    expect(hub.database.db.rowCount('tasks')).toBe(0);

    const firstUpdatedAt = source.getTask('task-v1-1')!.updatedAt;
    now = new Date('2026-12-17T02:01:00.000Z');
    const repeated = await source.syncTasks();
    expect(repeated).toMatchObject({ upserted: 0, unchanged: 2, tombstoned: 0 });
    expect(source.getTask('task-v1-1')!.updatedAt).toBe(firstUpdatedAt);
  });

  it('keeps the complete last-known-good mirror and last success after a fetch failure', async () => {
    hub = createTestHub();
    let now = new Date('2026-12-17T02:00:00.000Z');
    let fail = false;
    const source = sourceFor(hub, async () => {
      if (fail) throw new Error('second page failed; token=must-not-leak');
      return [record('rec-1', 'task-v1-1'), record('rec-2', 'task-v1-2')];
    }, () => now);
    await source.syncTasks();
    const mirror = new SqliteTaskMirrorRepository(hub.database.db);
    const before = JSON.stringify(mirror.listRows());
    const lastSuccessAt = source.getSourceInfo(now).lastSuccessAt;
    fail = true;
    now = new Date('2026-12-17T02:03:00.000Z');
    await expect(source.syncTasks()).rejects.toThrow('FEISHU_SYNC_FAILED');
    expect(JSON.stringify(mirror.listRows())).toBe(before);
    expect(source.listTasks()).toHaveLength(2);
    expect(source.getSourceInfo(now)).toMatchObject({
      status: 'failed', lastSuccessAt, stale: true, recordCount: 2,
    });
    expect(JSON.stringify(source.getSourceInfo(now))).not.toContain('must-not-leak');
  });

  it('tombstones missing records only after a later complete snapshot', async () => {
    hub = createTestHub();
    const records = [record('rec-1', 'task-v1-1'), record('rec-2', 'task-v1-2')];
    const source = sourceFor(hub, async () => records, () => new Date('2026-12-17T02:00:00.000Z'));
    await source.syncTasks();
    records.pop();
    const stats = await source.syncTasks();
    expect(stats).toMatchObject({ status: 'success', fetched: 1, tombstoned: 1 });
    expect(source.listTasks().map(task => task.id)).toEqual(['task-v1-1']);
    const mirrorRow = new SqliteTaskMirrorRepository(hub.database.db).listRows()
      .find(row => row.recordId === 'rec-2');
    expect(mirrorRow?.tombstonedAt).not.toBeNull();
  });

  it('preserves an existing row when its new remote value is invalid and marks the sync degraded', async () => {
    hub = createTestHub();
    const records = [record('rec-1', 'task-v1-1', '原始好数据'), record('rec-2', 'task-v1-2')];
    const source = sourceFor(hub, async () => records, () => new Date('2026-12-17T02:00:00.000Z'));
    await source.syncTasks();
    records[0] = { ...records[0], fields: { ...records[0].fields, 标题: '' } };
    const stats = await source.syncTasks();
    expect(stats).toMatchObject({ status: 'degraded', issues: 1, tombstoned: 0 });
    expect(source.getTask('task-v1-1')?.title).toBe('原始好数据');
    expect(source.getSourceInfo(new Date())).toMatchObject({ status: 'degraded', issueCount: 1, recordCount: 2 });
  });
});
