import { useEffect, useMemo, useState } from 'react';
import type { Group, MemberPublic, Task } from '@teamhub/hub-contracts';
import { useI18n } from '../../../i18n';
import { buildMonthGrid } from './calendar-month';
import { MonthView } from './MonthView';
import { defaultDualWeekPair } from './scope-model';

export function DualWeekView({ year, month, tasks, groups, members, today, canCreate, canSchedule,
  onOpen, onCreateDay, onSchedule }: {
  year: number;
  month: number;
  tasks: Task[];
  groups: Group[];
  members: MemberPublic[];
  today: string;
  canCreate: boolean;
  canSchedule: boolean;
  onOpen: (task: Task) => void;
  onCreateDay: (dateKey: string) => void;
  onSchedule: (task: Task, plannedStart: string, plannedEnd: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const grid = useMemo(() => buildMonthGrid(year, month, today), [year, month, today]);
  const defaultPair = defaultDualWeekPair(year, month, today);
  const [pair, setPair] = useState(defaultPair);
  useEffect(() => setPair(defaultPair), [year, month, defaultPair]);
  const visibleWeeks = useMemo(() => grid.weeks.slice(pair * 2, pair * 2 + 2), [grid, pair]);

  function ownerForTask(task: Task): { label: string; tone: number } | null {
    const owner = members.find(member => member.id === task.ownerId);
    const label = owner ? Array.from(owner.displayName).slice(0, 2).join('') : '—';
    return { label, tone: Math.max(0, groups.findIndex(group => group.id === task.groupId)) % 5 };
  }

  const pairCount = Math.max(1, Math.ceil(grid.weeks.length / 2));
  return <div className="calendar-dual-view" data-calendar-dual>
    <div className="calendar-dual-range" role="group" aria-label={t('calendar.matrix.pairAria')}>
      {Array.from({ length: pairCount }, (_, index) => {
        const weeks = grid.weeks.slice(index * 2, index * 2 + 2);
        const first = weeks[0];
        const last = weeks[weeks.length - 1];
        return <button type="button" key={index} aria-pressed={pair === index}
          aria-label={t('calendar.matrix.pair', { index: index + 1 })}
          onClick={() => setPair(index)}>
          {first.weekStart.slice(5).replace('-', '/')}–{last.weekEnd.slice(5).replace('-', '/')}
        </button>;
      })}
    </div>
    <MonthView year={year} month={month} tasks={tasks} today={today} canCreate={canCreate} canSchedule={canSchedule}
      onOpen={onOpen} onCreateDay={onCreateDay} onSchedule={onSchedule}
      visibleWeeks={visibleWeeks} adaptiveLanes ownerForTask={ownerForTask} />
  </div>;
}
