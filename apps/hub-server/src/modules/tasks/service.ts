import {
  getWeekKey, resolveCompletedAt, shanghaiDateKey,
  type ActorRef, type TaskSource, type TaskSourceInfo, type TaskWithMeta,
} from '@teamhub/hub-contracts';
import type { Clock } from '../../clock.js';

export class TasksService {
  constructor(private readonly source: TaskSource, private readonly clock: Clock) {}

  currentWeek(): string { return getWeekKey(this.clock.now()); }
  today(): string { return shanghaiDateKey(this.clock.now()); }
  sourceInfo(): TaskSourceInfo { return this.source.getSourceInfo(this.clock.now()); }

  listTasks(query?: { q?: string; scope?: 'mine' | 'team' }, actor?: ActorRef): TaskWithMeta[] {
    const needle = query?.q?.toLowerCase();
    return this.source.listTasks().filter((task) => {
      if (query?.scope === 'mine' && (!actor || (task.ownerId !== actor.id && !task.collaboratorIds.includes(actor.id)))) return false;
      return !needle || task.title.toLowerCase().includes(needle) || task.rawSummary.toLowerCase().includes(needle);
    }).map((task) => ({
      ...task,
      ...(task.feishu?.observedTiming && !task.completedAt ? {} : { completedAt: resolveCompletedAt(task) }),
    }));
  }
}
