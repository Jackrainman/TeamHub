import type { Task } from '@teamhub/hub-contracts';
import { useI18n } from '../../../i18n';
import { statusToneOf, type MonthBar } from './calendar-month';

export function TaskBar({ task, bar, onOpen, ownerLabel, groupTone }: {
  task: Task; bar: MonthBar; onOpen: () => void; ownerLabel?: string; groupTone?: number;
}): JSX.Element {
  const { t } = useI18n();
  const start = task.plannedStart?.slice(0, 10) ?? '';
  const end = task.plannedEnd?.slice(0, 10) ?? start;
  const range = `${start} → ${end}`;
  const clipped = bar.clippedStart || bar.clippedEnd ? ` · ${t('calendar.clipped')}` : '';
  return <button type="button" className={`calendar-project-bar${ownerLabel ? ' calendar-project-bar--scoped' : ''}`}
    style={{ gridColumn: `${bar.startCol + 1} / ${bar.endCol + 2}`, gridRow: bar.lane + 1 }}
    data-task-id={task.id} data-lane={bar.lane} data-status={statusToneOf(task.status)} data-group-tone={ownerLabel ? groupTone ?? 0 : undefined}
    data-continue-start={bar.clippedStart} data-continue-end={bar.clippedEnd}
    title={`${task.title} · ${range}${clipped}`} aria-label={`${task.title}, ${range}`} onClick={onOpen}>
    {ownerLabel ? <span className="calendar-project-bar__status" aria-hidden="true" /> : null}
    <span className="calendar-project-bar__title">{task.title}</span>
    {ownerLabel ? <span className="calendar-project-bar__owner">{ownerLabel}</span> : null}
  </button>;
}
