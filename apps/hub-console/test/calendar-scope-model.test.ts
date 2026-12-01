import { describe, expect, it } from 'vitest';
import type { MemberPublic, Task } from '@teamhub/hub-contracts';
import {
  OVERLOAD_TASK_LIMIT,
  laneCapacityForHeight,
  resolveCalendarScope,
  resolveCalendarView,
  summarizeGroupWeek,
  tasksInWeek,
  weekScheduleRange,
  groupWeekSpan,
  defaultDualWeekPair,
} from '../src/features/pm/calendar/scope-model';

function task(id: string, start: string | null, patch: Partial<Task> = {}): Task {
  return {
    id, groupId: 'grp-1', title: id, rawSummary: 'fixture', status: 'pending',
    ownerId: 'member-1', collaboratorIds: [], intrinsicComplexity: 'normal',
    createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    plannedStart: start, plannedEnd: start, ...patch,
  };
}

const members: MemberPublic[] = [
  { id: 'member-1', displayName: '甲', role: 'member', grade: 'junior', groupId: 'grp-1', updatedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'member-2', displayName: '乙', role: 'member', grade: 'junior', groupId: 'grp-1', updatedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'member-3', displayName: '丙', role: 'member', grade: 'junior', groupId: 'grp-2', updatedAt: '2026-11-01T00:00:00.000Z' },
];

describe('calendar scoped view model', () => {
  it('prefers a valid URL view, then storage, and falls back safely', () => {
    expect(resolveCalendarView('?calView=b', 'c')).toBe('b');
    expect(resolveCalendarView('?calView=invalid', 'c')).toBe('c');
    expect(resolveCalendarView('', 'invalid')).toBe('a');
    expect(resolveCalendarView('', null)).toBe('a');
  });

  it('defaults team scheduling to the current group and ignores legacy personal scope', () => {
    expect(resolveCalendarScope(null)).toBe('group');
    expect(resolveCalendarScope('invalid')).toBe('group');
    expect(resolveCalendarScope('personal')).toBe('group');
    expect(resolveCalendarScope('group')).toBe('group');
    expect(resolveCalendarScope('team')).toBe('team');
  });

  it('aggregates tasks by week overlap and optionally by owner', () => {
    const tasks = [
      task('inside', '2026-11-03', { plannedEnd: '2026-11-04' }),
      task('across', '2026-10-30', { plannedEnd: '2026-11-02', ownerId: 'member-2' }),
      task('outside', '2026-11-10'),
      task('undated', null),
    ];
    expect(tasksInWeek(tasks, '2026-11-02').map(item => item.id)).toEqual(['across', 'inside']);
    expect(tasksInWeek(tasks, '2026-11-02', 'member-1').map(item => item.id)).toEqual(['inside']);
  });

  it('summarizes group task, staffed-member and overloaded-member counts', () => {
    const tasks = Array.from({ length: OVERLOAD_TASK_LIMIT + 1 }, (_, index) =>
      task(`busy-${index}`, '2026-11-02'));
    tasks.push(task('second-person', '2026-11-02', { ownerId: 'member-2' }));
    tasks.push(task('other-group', '2026-11-02', { ownerId: 'member-3', groupId: 'grp-2' }));
    expect(summarizeGroupWeek(tasks, members, 'grp-1', '2026-11-02')).toEqual({
      taskCount: OVERLOAD_TASK_LIMIT + 2,
      peopleCount: 2,
      overloadedCount: 1,
      overloadedMemberIds: ['member-1'],
    });
  });

  it('maps a matrix drop to a complete Monday-Sunday week', () => {
    expect(weekScheduleRange('2026-11-02')).toEqual({
      plannedStart: '2026-11-02', plannedEnd: '2026-11-08',
    });
  });

  it('derives a collapsed group span from its scheduled tasks', () => {
    const weeks = ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16'];
    const tasks = [task('one', '2026-11-03'), task('two', '2026-11-17')];
    expect(groupWeekSpan(tasks, weeks)).toEqual({ startIndex: 1, endIndex: 3 });
    expect(groupWeekSpan([], weeks)).toBeNull();
  });

  it('does not let today in a trailing outside week move a visited month to its last pair', () => {
    expect(defaultDualWeekPair(2026, 11, '2026-12-02')).toBe(0);
    expect(defaultDualWeekPair(2026, 12, '2026-12-17')).toBe(1);
    expect(defaultDualWeekPair(2026, 10, '2026-12-02')).toBe(0);
  });

  it('computes dual-week lane capacity from measured height', () => {
    expect(laneCapacityForHeight(200)).toBe(6);
    expect(laneCapacityForHeight(174)).toBe(5);
    expect(laneCapacityForHeight(96)).toBe(2);
    expect(laneCapacityForHeight(20)).toBe(1);
  });
});
