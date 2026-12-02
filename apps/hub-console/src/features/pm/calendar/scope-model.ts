import type { MemberPublic, Task } from '@teamhub/hub-contracts';
import { addDays, dateKeyOf, type TeamCalendarScope } from './model';

export type CalendarView = 'a' | 'b';
export const CALENDAR_SCOPE_STORAGE_KEY = 'teamhub.calendar.scope';
export const CALENDAR_VIEW_STORAGE_KEY = 'teamhub.calendar.view';
export const OVERLOAD_TASK_LIMIT = 3;

export function resolveCalendarScope(stored: string | null): TeamCalendarScope {
  return stored === 'team' ? 'team' : 'group';
}

export function normalizeCalendarView(value: string | null | undefined): CalendarView | null {
  return value === 'a' || value === 'b' ? value : null;
}

export function resolveCalendarView(search: string, stored: string | null): CalendarView {
  return normalizeCalendarView(new URLSearchParams(search).get('calView'))
    ?? normalizeCalendarView(stored) ?? 'a';
}

/** A task belongs to every civil week it overlaps; undated tasks stay in the tray. */
export function tasksInWeek(tasks: readonly Task[], weekStart: string, ownerId?: string): Task[] {
  const weekEnd = addDays(weekStart, 6);
  return tasks.filter(task => {
    if (ownerId !== undefined && task.ownerId !== ownerId) return false;
    const start = dateKeyOf(task.plannedStart);
    if (!start) return false;
    const end = dateKeyOf(task.plannedEnd) ?? start;
    return start <= weekEnd && end >= weekStart;
  }).sort((left, right) => left.title.localeCompare(right.title, 'zh-CN') || left.id.localeCompare(right.id));
}

export interface GroupWeekSummary {
  taskCount: number;
  peopleCount: number;
  overloadedCount: number;
  overloadedMemberIds: string[];
}

/** Count-based load signal: more than three concurrent tasks is marked, not a capacity estimate. */
export function summarizeGroupWeek(
  tasks: readonly Task[], members: readonly MemberPublic[], groupId: string, weekStart: string,
): GroupWeekSummary {
  const groupTasks = tasksInWeek(tasks.filter(task => task.groupId === groupId), weekStart);
  const groupMemberIds = new Set(members.filter(member => member.groupId === groupId).map(member => member.id));
  const counts = new Map<string, number>();
  for (const task of groupTasks) {
    if (task.ownerId && groupMemberIds.has(task.ownerId)) {
      counts.set(task.ownerId, (counts.get(task.ownerId) ?? 0) + 1);
    }
  }
  const overloadedMemberIds = [...counts].filter(([, count]) => count > OVERLOAD_TASK_LIMIT).map(([id]) => id);
  return {
    taskCount: groupTasks.length,
    peopleCount: counts.size,
    overloadedCount: overloadedMemberIds.length,
    overloadedMemberIds,
  };
}

export function weekScheduleRange(weekStart: string): { plannedStart: string; plannedEnd: string } {
  return { plannedStart: weekStart, plannedEnd: addDays(weekStart, 6) };
}

export function groupWeekSpan(
  tasks: readonly Task[], weeks: readonly string[],
): { startIndex: number; endIndex: number } | null {
  const indexes = weeks.flatMap((weekStart, index) => tasksInWeek(tasks, weekStart).length ? [index] : []);
  return indexes.length ? { startIndex: indexes[0], endIndex: indexes[indexes.length - 1] } : null;
}
