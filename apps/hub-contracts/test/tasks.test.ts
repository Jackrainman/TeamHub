import { describe, expect, it } from 'vitest';
import {
  ACCEPTANCE_CUTOFF, canReviewTask, CreateTaskRequestSchema, DeliverySchema, deriveTaskAcceptance,
  getWeekKey, ReviewTaskRequestSchema, selectTeamTasks, shanghaiDateKey, weekEndDateKey, weekStartDateKey,
} from '../src/index.js';
import type { MemberPublic, Task, TaskWithMeta } from '../src/index.js';

function task(patch: Partial<Task> = {}): TaskWithMeta {
  return {
    id: 'task-1', groupId: 'grp-1', title: '任务', rawSummary: '摘要', status: 'pending',
    ownerId: 'member-1', collaboratorIds: [], intrinsicComplexity: 'normal',
    createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    ...patch,
  };
}
function member(id: string, patch: Partial<MemberPublic> = {}): MemberPublic {
  return {
    id, displayName: id, role: 'member', grade: 'junior', groupId: 'grp-member',
    updatedAt: '2026-11-01T00:00:00.000Z', ...patch,
  };
}
describe('v1 task contracts', () => {
  it('derives acceptance with the historical cutoff and terminal done state', () => {
    expect(ACCEPTANCE_CUTOFF).toBe('2026-11-30T00:00:00.000Z');
    expect(deriveTaskAcceptance(task({ status: 'done', completedAt: '2026-11-29T23:59:59.999Z' }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({ status: 'done', completedAt: '2026-11-30T00:00:00.000Z' }))).toBe('awaitingReview');
    expect(deriveTaskAcceptance(task({ status: 'done', completedAt: '2026-11-30T00:00:00.001Z' }))).toBe('awaitingReview');
    expect(deriveTaskAcceptance(task({ status: 'done', reviewedBy: { id: 'm2', displayName: '验收', source: 'console' } }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({ status: 'inProgress' }))).toBe('notDone');
  });
  it('resolves historical completion from the latest done transition before updatedAt', () => {
    expect(deriveTaskAcceptance(task({
      status: 'done', completedAt: undefined, updatedAt: '2026-12-01T00:00:00.000Z',
      transitions: [
        { from: 'inProgress', to: 'done', at: '2026-11-21T08:00:00.000Z' },
        { from: 'done', to: 'inProgress', at: '2026-11-22T08:00:00.000Z' },
        { from: 'inProgress', to: 'done', at: '2026-11-23T08:00:00.000Z' },
      ],
    }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({
      status: 'done', completedAt: undefined, updatedAt: '2026-11-21T08:00:00.000Z', transitions: [],
    }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({
      status: 'done', completedAt: undefined, updatedAt: '2026-11-30T08:00:00.000Z', transitions: [],
    }))).toBe('awaitingReview');
  });
  it('prefers an explicit completedAt over later transition and update timestamps', () => {
    expect(deriveTaskAcceptance(task({
      status: 'done', completedAt: '2026-11-21T08:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      transitions: [{ from: 'inProgress', to: 'done', at: '2026-12-01T00:00:00.000Z' }],
    }))).toBe('accepted');
  });
  it('allows creators, any group admin and project managers to review weekly and non-weekly tasks', () => {
    const members = [
      member('creator'), member('owner'), member('completer'), member('stranger'),
      member('lead', { role: 'groupAdmin', groupId: 'grp-other' }), member('pm', { projectManager: true }),
    ];
    const base = task({
      status: 'done', groupId: 'grp-task', createdBy: { id: 'creator', displayName: 'creator', source: 'console' },
      ownerId: 'owner', completedBy: { id: 'completer', displayName: 'completer', source: 'console' },
    });
    const weekly = { ...base, weekLinks: [{ weekKey: '2026-W47', linkedAt: '2026-11-17T00:00:00.000Z',
      linkedBy: { id: 'creator', displayName: 'creator', source: 'console' as const } }] };
    expect(canReviewTask(base, 'creator', members)).toBe(true);
    expect(canReviewTask(weekly, 'creator', members)).toBe(true);
    expect(canReviewTask(base, 'lead', members)).toBe(true);
    expect(canReviewTask(base, 'pm', members)).toBe(true);
    expect(canReviewTask(base, 'stranger', members)).toBe(false);
    expect(canReviewTask(base, 'owner', members)).toBe(false);
    expect(canReviewTask(base, 'completer', members)).toBe(false);
    expect(canReviewTask(base, 'missing', members)).toBe(false);
    expect(canReviewTask({ ...base, status: 'inProgress' }, 'creator', members)).toBe(false);
    expect(canReviewTask({ ...base, reviewedBy: { id: 'pm', displayName: 'pm', source: 'console' } }, 'creator', members)).toBe(false);
  });
  it('allows creator, owner and completer to be the same reviewer', () => {
    const self = member('self');
    const ownTask = task({ status: 'done', createdBy: { id: 'self', displayName: 'self', source: 'console' },
      ownerId: 'self', completedBy: { id: 'self', displayName: 'self', source: 'console' } });
    expect(canReviewTask(ownTask, 'self', [self])).toBe(true);
  });
  it.each(['accept', 'reject'] as const)('requires a non-empty single-line note for %s', (outcome) => {
    for (const note of [undefined, '', '   ', '说明\n补充', '说明\r补充', '说明\n']) {
      expect(ReviewTaskRequestSchema.safeParse({ outcome, note }).success).toBe(false);
    }
    const parsed = ReviewTaskRequestSchema.parse({ outcome, note: '  已核对  ' });
    expect(parsed.note).toBe('已核对');
  });
  it('requires complete delivery evidence', () => {
    expect(DeliverySchema.safeParse({ summary: '', deliverable: '', paths: [] }).success).toBe(false);
    expect(DeliverySchema.parse({ summary: '完成', deliverable: '代码', paths: ['src/a.ts'] }).paths).toEqual(['src/a.ts']);
  });
  it('keeps planned dates optional while rejecting reversed ranges at the API boundary', () => {
    const base = { groupId: 'grp-1', title: '任务', rawSummary: '摘要', ownerId: null, collaboratorIds: [], intrinsicComplexity: 'normal' };
    expect(CreateTaskRequestSchema.safeParse(base).success).toBe(true);
    expect(CreateTaskRequestSchema.safeParse({ ...base, plannedStart: '2026-11-20', plannedEnd: '2026-11-19' }).success).toBe(false);
    expect(() => task({ plannedStart: '2026-11-20', plannedEnd: '2026-11-19' })).not.toThrow();
  });
  it('uses Asia/Shanghai civil weeks and inclusive week dates', () => {
    expect(shanghaiDateKey('2026-11-16T16:30:00.000Z')).toBe('2026-11-17');
    expect(getWeekKey('2026-11-17T04:00:00.000Z')).toBe('2026-W47');
    expect(weekStartDateKey('2026-W01')).toBe('2025-12-29');
    expect(weekEndDateKey('2026-W01')).toBe('2026-01-04');
  });
  it('filters personal scope only to the current member', () => {
    const mine = task({ ownerId: 'me' });
    const other = task({ id: 'task-2', ownerId: 'other', title: '别人' });
    expect(selectTeamTasks([mine, other], { q: '', groupId: '', status: 'all', scope: 'mine', sessionMemberId: 'me' })).toEqual([mine]);
    expect(selectTeamTasks([mine, other], { q: '', groupId: '', status: 'all', scope: 'mine', sessionMemberId: 'other' })).toEqual([other]);
  });
});
