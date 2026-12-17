import { describe, expect, it } from 'vitest';
import type { Group, MemberPublic } from '@teamhub/hub-contracts';
import { mapFeishuTaskRecord } from '../src/modules/integrations/public.js';

const groups: Group[] = [{ id: 'grp-v1-1', name: '电路', kind: 'custom' }];
const members: MemberPublic[] = [
  { id: 'member-v1-1', displayName: '张三', role: 'member', grade: 'junior', groupId: 'grp-v1-1', updatedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'member-v1-2', displayName: '李四', role: 'member', grade: 'junior', groupId: 'grp-v1-1', updatedAt: '2026-01-01T00:00:00.000Z' },
];

describe('Feishu task mapper', () => {
  it('normalizes the sandbox text/select/date fields without inventing history', () => {
    const result = mapFeishuTaskRecord({
      record_id: 'rec-1',
      fields: {
        TeamHubID: 'task-v1-42', 标题: '  电机联调  ', 组: '电路', 负责人: '张三', 协作人: '李四、张三',
        状态: '已完成', 开始日期: Date.parse('2026-12-01T00:00:00.000Z'), 结束日期: Date.parse('2026-12-03T00:00:00.000Z'),
        验收人: '李四', 赛季: '2027', 优先级: '高', 依赖: 'task-v1-40、task-v1-41', 备注: '  已实测  ',
      },
    }, {
      groups, members, now: new Date('2026-12-17T02:00:00.000Z'),
      recordUrl: 'https://rcnv8g1rd5nr.feishu.cn/base/app?table=tbl&record=rec-1',
    });
    expect(result.issues).toEqual([]);
    expect(result.task).toMatchObject({
      id: 'task-v1-42', groupId: 'grp-v1-1', title: '电机联调', rawSummary: '已实测', status: 'done',
      ownerId: 'member-v1-1', collaboratorIds: ['member-v1-2'], plannedStart: '2026-12-01', plannedEnd: '2026-12-03',
      reviewedBy: { id: 'member-v1-2', displayName: '李四', source: 'feishu' },
      createdAt: '2026-12-17T02:00:00.000Z', updatedAt: '2026-12-17T02:00:00.000Z',
      feishu: {
        recordId: 'rec-1', seasonLabel: '2027', priorityLabel: '高',
        dependencyTaskIds: ['task-v1-40', 'task-v1-41'], observedTiming: true,
      },
    });
    expect(result.task?.completedAt).toBeUndefined();
    expect(result.task?.reviewedAt).toBeUndefined();
    expect(result.task?.transitions).toBeUndefined();
    expect(result.task?.activity).toBeUndefined();
  });

  it('keeps valid fields visible while reporting unknown people', () => {
    const result = mapFeishuTaskRecord({
      record_id: 'rec-2', fields: { TeamHubID: 'task-v1-43', 标题: '任务', 组: '电路', 负责人: '未知成员', 状态: '进行中' },
    }, { groups, members, now: new Date('2026-12-17T02:00:00.000Z'), recordUrl: 'https://example.test/rec-2' });
    expect(result.task?.ownerId).toBeNull();
    expect(result.issues).toContainEqual({ recordId: 'rec-2', field: '负责人', code: 'UNKNOWN_MEMBER' });
  });

  it('preserves all reviewers in read-only metadata when Feishu contains several names', () => {
    const result = mapFeishuTaskRecord({
      record_id: 'rec-reviewers', fields: {
        TeamHubID: 'task-v1-reviewers', 标题: '多人验收', 组: '电路', 状态: '已完成', 验收人: '李四、张三',
      },
    }, { groups, members, now: new Date('2026-12-17T02:00:00.000Z'), recordUrl: 'https://example.test/rec-reviewers' });
    expect(result.issues).toEqual([]);
    expect(result.task?.reviewedBy).toBeUndefined();
    expect(result.task?.feishu?.reviewerIds).toEqual(['member-v1-2', 'member-v1-1']);
  });

  it('rejects reversed dates instead of manufacturing a valid range', () => {
    const result = mapFeishuTaskRecord({
      record_id: 'rec-3', fields: {
        TeamHubID: 'task-v1-44', 标题: '任务', 组: '电路', 状态: '进行中',
        开始日期: Date.parse('2026-12-03T00:00:00.000Z'), 结束日期: Date.parse('2026-12-01T00:00:00.000Z'),
      },
    }, { groups, members, now: new Date('2026-12-17T02:00:00.000Z'), recordUrl: 'https://example.test/rec-3' });
    expect(result.task).toBeNull();
    expect(result.issues).toContainEqual({ recordId: 'rec-3', field: '结束日期', code: 'INVALID_DATE_RANGE' });
  });
});
