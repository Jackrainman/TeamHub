import { describe, expect, it } from 'vitest';
import {
  ACCEPTANCE_CUTOFF, deriveTaskAcceptance, getWeekKey, MemberSchema, parseRosterCsv,
  selectTeamTasks, SessionIdentitySchema, shanghaiDateKey, TaskSchema, weekEndDateKey, weekStartDateKey,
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

describe('task read contracts', () => {
  it('derives acceptance with the historical cutoff and terminal done state', () => {
    expect(ACCEPTANCE_CUTOFF).toBe('2026-11-30T00:00:00.000Z');
    expect(deriveTaskAcceptance(task({ status: 'done', completedAt: '2026-11-29T23:59:59.999Z' }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({ status: 'done', completedAt: '2026-11-30T00:00:00.000Z' }))).toBe('awaitingReview');
    expect(deriveTaskAcceptance(task({ status: 'done', reviewedBy: { id: 'm2', displayName: '验收', source: 'feishu' } }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({ status: 'inProgress' }))).toBe('notDone');
  });

  it('resolves historical completion from transitions before updatedAt', () => {
    expect(deriveTaskAcceptance(task({
      status: 'done', updatedAt: '2026-12-01T00:00:00.000Z',
      transitions: [{ from: 'inProgress', to: 'done', at: '2026-11-21T08:00:00.000Z' }],
    }))).toBe('accepted');
    expect(deriveTaskAcceptance(task({
      status: 'done', updatedAt: '2026-11-30T08:00:00.000Z', transitions: [],
    }))).toBe('awaitingReview');
  });

  it('prefers an explicit completedAt over later transition and update timestamps', () => {
    expect(deriveTaskAcceptance(task({
      status: 'done', completedAt: '2026-11-21T08:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      transitions: [{ from: 'inProgress', to: 'done', at: '2026-12-01T00:00:00.000Z' }],
    }))).toBe('accepted');
  });

  it('drops retired reviewer and delivery fields while preserving archived activity', () => {
    const legacy = TaskSchema.parse({
      ...task({ status: 'done', activity: [{ kind: 'reviewersChanged', at: '2026-11-01T00:00:00.000Z',
        by: { id: 'creator', displayName: 'creator', source: 'console' }, reviewerIds: ['old-reviewer'] }] }),
      reviewerIds: ['old-reviewer'], delivery: { summary: '旧交付', deliverable: '旧交付物', paths: ['old.ts'] },
    });
    expect(legacy).not.toHaveProperty('reviewerIds');
    expect(legacy).not.toHaveProperty('delivery');
    expect(legacy.activity?.[0]).toMatchObject({ kind: 'reviewersChanged', reviewerIds: ['old-reviewer'] });
  });

  it('drops legacy gateReviewer flags from members, sessions and roster imports', () => {
    const legacyMember = MemberSchema.parse({ ...member('legacy'), gateReviewer: true });
    const legacySession = SessionIdentitySchema.parse({ memberId: 'legacy', displayName: 'legacy', groupId: 'grp-member',
      role: 'groupAdmin', gateReviewer: true, projectManager: false });
    expect(legacyMember).not.toHaveProperty('gateReviewer');
    expect(legacySession).not.toHaveProperty('gateReviewer');
    const roster = parseRosterCsv('姓名,年级,组\n张三,大三,电路\n');
    expect(roster.errors).toEqual([]);
    expect(roster.rows).toEqual([{ displayName: '张三', grade: 'junior', groupName: '电路', line: 2 }]);
  });

  it('keeps planned dates optional while rejecting reversed ranges', () => {
    expect(TaskSchema.safeParse(task()).success).toBe(true);
    expect(TaskSchema.safeParse(task({ plannedStart: '2026-11-20', plannedEnd: '2026-11-19' })).success).toBe(false);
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
