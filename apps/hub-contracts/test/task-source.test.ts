import { describe, expect, it } from 'vitest';
import {
  deriveTaskAcceptance, FeishuTaskMetaSchema, TasksResponseSchema, TaskSourceInfoSchema,
  TaskWithMetaSchema, type TaskWithMeta,
} from '../src/index.js';

const baseTask: TaskWithMeta = {
  id: 'task-v1-1', groupId: 'grp-v1-1', title: '镜像任务', rawSummary: '只读摘要',
  status: 'done', ownerId: null, collaboratorIds: [], intrinsicComplexity: 'normal',
  createdAt: '2026-12-17T01:00:00.000Z', updatedAt: '2026-12-17T01:00:00.000Z',
};

describe('Feishu task read contracts', () => {
  it('keeps Task fields and adds explicit read-only Feishu metadata', () => {
    const task = TaskWithMetaSchema.parse({
      ...baseTask,
      feishu: {
        source: 'feishu-bitable', recordId: 'rec123',
        recordUrl: 'https://rcnv8g1rd5nr.feishu.cn/base/app?table=tbl&record=rec123',
        seasonLabel: '2027 赛季', priorityLabel: '高', dependencyTaskIds: ['task-v1-0'], observedTiming: true,
      },
    });
    expect(task.id).toBe('task-v1-1');
    expect(task.feishu?.recordId).toBe('rec123');
    expect(FeishuTaskMetaSchema.parse(task.feishu).observedTiming).toBe(true);
  });

  it('never treats mirror observation time as real completion or acceptance history', () => {
    const task = {
      ...baseTask,
      feishu: {
        source: 'feishu-bitable' as const, recordId: 'rec123', recordUrl: 'https://example.test/rec123',
        seasonLabel: null, priorityLabel: null, dependencyTaskIds: [], observedTiming: true,
      },
    };
    expect(deriveTaskAcceptance(task)).toBe('awaitingReview');
  });

  it('exposes source sync metadata with task lists', () => {
    const source = TaskSourceInfoSchema.parse({
      kind: 'feishu-bitable', label: '飞书', lastAttemptAt: '2026-12-17T01:00:00.000Z',
      lastSuccessAt: '2026-12-17T01:00:00.000Z', status: 'success', recordCount: 60,
      issueCount: 0, stale: false,
    });
    const response = TasksResponseSchema.parse({ tasks: [baseTask], source });
    expect(response.source.label).toBe('飞书');
    expect(response.source.recordCount).toBe(60);
  });
});
