import type { FeishuBitableRecord } from '../../src/modules/integrations/public.js';
import { FeishuBitableSource } from '../../src/modules/integrations/public.js';
import { loadFeishuPublicConfig } from '../../src/modules/integrations/public.js';
import type { TestHub } from './build-test-hub-server.js';

export function feishuTaskRecord(recordId: string, taskId: string, patch: Record<string, unknown> = {}): FeishuBitableRecord {
  return {
    record_id: recordId,
    fields: {
      TeamHubID: taskId,
      标题: taskId,
      组: '电路',
      负责人: 'owner',
      协作人: '',
      状态: '进行中',
      开始日期: Date.parse('2026-11-16T00:00:00.000Z'),
      结束日期: Date.parse('2026-11-22T00:00:00.000Z'),
      备注: `${taskId}备注`,
      ...patch,
    },
  };
}

export async function seedFeishuMirror(
  hub: TestHub,
  records: FeishuBitableRecord[],
  now = '2026-11-17T04:00:00.000Z',
): Promise<FeishuBitableSource> {
  const config = loadFeishuPublicConfig();
  const source = new FeishuBitableSource({
    db: hub.database.db,
    directory: hub.system,
    clock: { now: () => new Date(now) },
    ...config,
    remote: { listAllTaskRecords: async () => records },
  });
  await source.syncTasks();
  return source;
}
