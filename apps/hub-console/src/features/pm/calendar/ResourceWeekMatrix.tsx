import { useMemo, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import type { Group, MemberPublic, Task } from '@teamhub/hub-contracts';
import { useI18n } from '../../../i18n';
import { buildMonthGrid, semesterWeekNumber, statusToneOf } from './calendar-month';
import { addDays, dateKeyOf, mondayOf } from './model';
import {
  groupWeekSpan, summarizeGroupWeek, tasksInWeek, weekScheduleRange,
  type GroupWeekSummary,
} from './scope-model';

interface MatrixProps {
  variant: 'a' | 'b';
  scope: 'group' | 'team';
  year: number;
  month: number;
  today: string;
  tasks: Task[];
  groups: Group[];
  members: MemberPublic[];
  currentGroupId: string | null | undefined;
  canCreate: boolean;
  canSchedule: boolean;
  onOpen: (task: Task) => void;
  onCreateWeek: (weekStart: string) => void;
  onSchedule: (task: Task, plannedStart: string, plannedEnd: string) => void;
}

interface CellProps {
  rowKey: string;
  weekStart: string;
  column: number;
  tasks: Task[];
  groupTone: number;
  canCreate: boolean;
  canSchedule: boolean;
  expanded: boolean;
  dropActive: boolean;
  denoise: boolean;
  visibleLimit: number;
  summary?: GroupWeekSummary;
  onToggle: () => void;
  onOpen: (task: Task) => void;
  onCreateWeek: (weekStart: string) => void;
  onSchedule: (task: Task, plannedStart: string, plannedEnd: string) => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>, task: Task) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLDivElement>, weekStart: string) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLDivElement>, weekStart: string) => void;
  onChipKeyDown: (event: KeyboardEvent<HTMLButtonElement>, task: Task) => void;
}

function TaskChip({ task, groupTone, canSchedule, onOpen, onDragStart, onDragEnd, onKeyDown }: {
  task: Task;
  groupTone: number;
  canSchedule: boolean;
  onOpen: () => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}): JSX.Element {
  const { t } = useI18n();
  return <button type="button" className="calendar-scope-chip" data-task-id={task.id}
    data-status={statusToneOf(task.status)} data-group-tone={groupTone}
    data-schedulable={canSchedule} draggable={canSchedule}
    title={`${task.title}${canSchedule ? ` · ${t('calendar.matrix.dragHint')}` : ''}`}
    aria-keyshortcuts={canSchedule ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
    onClick={event => { event.stopPropagation(); onOpen(); }}
    onDragStart={onDragStart} onDragEnd={onDragEnd} onKeyDown={onKeyDown}>
    <span className="calendar-scope-chip__dot" aria-hidden="true" />
    <span className="calendar-scope-chip__title">{task.title}</span>
  </button>;
}

function MatrixCell(props: CellProps): JSX.Element {
  const { t } = useI18n();
  const { rowKey, weekStart, tasks, groupTone, expanded, summary } = props;
  const cellKey = `${rowKey}:${weekStart}`;
  const visibleTasks = tasks.slice(0, props.visibleLimit);
  const hidden = Math.max(0, tasks.length - visibleTasks.length);
  const showSummary = summary && (!props.denoise || summary.taskCount > 0);
  function toggle(): void { if (tasks.length) props.onToggle(); }
  function onCellClick(event: MouseEvent<HTMLDivElement>): void {
    if (!(event.target as HTMLElement).closest('button')) toggle();
  }
  function onCellKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.target !== event.currentTarget || !tasks.length) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  }
  return <div className="calendar-scope-cell" role="gridcell" data-cell-key={cellKey}
    style={{ gridColumn: props.column + 2, gridRow: 1 }}
    data-week-start={weekStart} data-task-count={tasks.length} data-visible-count={visibleTasks.length}
    data-collapsed-count={hidden} data-drop-target={props.dropActive || undefined}
    data-expanded={expanded} tabIndex={tasks.length ? 0 : undefined}
    aria-label={props.denoise && tasks.length === 0
      ? t('calendar.matrix.emptyCellAria', { start: weekStart })
      : t('calendar.matrix.cellAria', { count: tasks.length, start: weekStart })}
    onClick={onCellClick} onKeyDown={onCellKeyDown}
    onDragOver={event => props.onDragOver(event, weekStart)} onDragLeave={props.onDragLeave}
    onDrop={event => props.onDrop(event, weekStart)}>
    {showSummary ? <div className="calendar-scope-summary" data-overloaded={summary.overloadedCount > 0 || undefined}>
      {props.denoise ? <>
        <span>{t('calendar.matrix.summaryTasks', { count: summary.taskCount })}</span>
        {summary.peopleCount > 0 ? <span>{t('calendar.matrix.memberCount', { count: summary.peopleCount })}</span> : null}
        {summary.overloadedCount > 0 ? <span>{t('calendar.matrix.summaryOverload', { count: summary.overloadedCount })}</span> : null}
      </> : <>
        <span>{t('calendar.matrix.summaryTasksPeople', { tasks: summary.taskCount, people: summary.peopleCount })}</span>
        <span>{t('calendar.matrix.summaryOverload', { count: summary.overloadedCount })}</span>
      </>}
    </div> : null}
    <div className="calendar-scope-cell__content">
      {visibleTasks.map(task => <TaskChip key={task.id} task={task} groupTone={groupTone} canSchedule={props.canSchedule}
        onOpen={() => props.onOpen(task)}
        onDragStart={event => props.onDragStart(event, task)} onDragEnd={props.onDragEnd}
        onKeyDown={event => props.onChipKeyDown(event, task)} />)}
      {hidden ? <button type="button" className="calendar-scope-more" aria-expanded={expanded}
        aria-controls={`details-${cellKey}`} onClick={event => { event.stopPropagation(); props.onToggle(); }}>
        {t('calendar.matrix.more', { count: hidden })}
      </button> : null}
      <button type="button" className="calendar-scope-create" disabled={!props.canCreate}
        aria-label={t('calendar.matrix.createOnWeek', { date: weekStart })}
        title={t('calendar.matrix.createOnWeek', { date: weekStart })}
        onClick={event => { event.stopPropagation(); props.onCreateWeek(weekStart); }}>
        <Plus size={13} aria-hidden="true" />
      </button>
    </div>
  </div>;
}

function initials(name: string): string {
  const ascii = name.split(/\s+/).filter(Boolean).map(part => part[0]).join('').slice(0, 2);
  return ascii || Array.from(name).slice(0, 1).join('');
}

export function ResourceWeekMatrix(props: MatrixProps): JSX.Element {
  const { t } = useI18n();
  const weeks = useMemo(() => buildMonthGrid(props.year, props.month, props.today).weeks, [props.year, props.month, props.today]);
  const weekStarts = useMemo(() => weeks.map(week => week.weekStart), [weeks]);
  const scopedGroups = useMemo(() => props.scope === 'group'
    ? props.groups.filter(group => group.id === props.currentGroupId)
    : props.groups, [props.groups, props.scope, props.currentGroupId]);
  const quietTeam = props.variant === 'a' && props.scope === 'team';
  const activeGroups = useMemo(() => quietTeam ? scopedGroups.filter(group => {
    const groupTasks = props.tasks.filter(task => task.groupId === group.id);
    return weekStarts.some(weekStart => tasksInWeek(groupTasks, weekStart).length > 0);
  }) : scopedGroups, [props.tasks, quietTeam, scopedGroups, weekStarts]);
  const idleGroups = useMemo(() => quietTeam ? scopedGroups.filter(group => !activeGroups.includes(group)) : [],
    [activeGroups, quietTeam, scopedGroups]);
  const [showIdleGroups, setShowIdleGroups] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [expandedCell, setExpandedCell] = useState<string | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropWeek, setDropWeek] = useState<string | null>(null);
  const taskById = useMemo(() => new Map(props.tasks.map(task => [task.id, task])), [props.tasks]);
  const unscheduled = props.tasks.filter(task => !dateKeyOf(task.plannedStart));
  const referenceWeek = weeks.find(week => props.today >= week.weekStart && props.today <= week.weekEnd)?.weekStart ?? weeks[0].weekStart;

  function groupTone(groupId: string): number {
    return Math.max(0, props.groups.findIndex(group => group.id === groupId)) % 5;
  }
  function toggleGroup(groupId: string): void {
    if (props.variant === 'b' || props.scope === 'group') return;
    setExpandedGroups(current => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
    setExpandedCell(null);
  }
  function cellProps(rowKey: string, weekStart: string, column: number, tasks: Task[], tone: number, summary?: GroupWeekSummary): CellProps {
    const key = `${rowKey}:${weekStart}`;
    return {
      rowKey, weekStart, column, tasks, groupTone: tone, summary,
      canCreate: props.canCreate, canSchedule: props.canSchedule,
      denoise: props.variant === 'a', visibleLimit: props.variant === 'a' ? 2 : 1,
      expanded: expandedCell === key, dropActive: dropWeek === weekStart,
      onToggle: () => setExpandedCell(current => current === key ? null : key),
      onOpen: props.onOpen, onCreateWeek: props.onCreateWeek, onSchedule: props.onSchedule,
      onDragStart: (event, task) => {
        if (!props.canSchedule) { event.preventDefault(); return; }
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', task.id);
        setDraggedTaskId(task.id);
      },
      onDragEnd: () => { setDraggedTaskId(null); setDropWeek(null); },
      onDragOver: (event, targetWeek) => {
        if (!props.canSchedule || !draggedTaskId) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropWeek(targetWeek);
      },
      onDragLeave: () => setDropWeek(current => current === weekStart ? null : current),
      onDrop: (event, targetWeek) => {
        event.preventDefault();
        const task = taskById.get(event.dataTransfer.getData('text/plain') || draggedTaskId || '');
        setDraggedTaskId(null);
        setDropWeek(null);
        if (!task || !props.canSchedule) return;
        if (dateKeyOf(task.plannedStart) === targetWeek && dateKeyOf(task.plannedEnd) === addDays(targetWeek, 6)) return;
        const range = weekScheduleRange(targetWeek);
        props.onSchedule(task, range.plannedStart, range.plannedEnd);
      },
      onChipKeyDown: (event, task) => {
        if (!props.canSchedule || !event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
        const start = dateKeyOf(task.plannedStart);
        if (!start) return;
        const currentIndex = weekStarts.indexOf(mondayOf(start));
        const targetIndex = currentIndex + (event.key === 'ArrowLeft' ? -1 : 1);
        if (currentIndex < 0 || !weekStarts[targetIndex]) return;
        event.preventDefault();
        const range = weekScheduleRange(weekStarts[targetIndex]);
        props.onSchedule(task, range.plannedStart, range.plannedEnd);
      },
    };
  }

  function expandedDetails(rowKey: string, label: string, tone: number): JSX.Element | null {
    if (!expandedCell?.startsWith(`${rowKey}:`)) return null;
    const weekStart = expandedCell.slice(rowKey.length + 1);
    const ownerId = rowKey.startsWith('person:') ? rowKey.slice('person:'.length) : undefined;
    const groupId = rowKey.startsWith('group:') ? rowKey.slice('group:'.length) : undefined;
    const cellTasks = tasksInWeek(groupId ? props.tasks.filter(task => task.groupId === groupId) : props.tasks, weekStart, ownerId);
    const detailId = `details-${rowKey}:${weekStart}`;
    return <div className="calendar-scope-details" role="row" id={detailId} data-detail-for={expandedCell}>
      <div className="calendar-scope-details__inner" role="gridcell">
        <div className="calendar-scope-details__head">
          <strong>{label}</strong><span>{weekStart} – {addDays(weekStart, 6)}</span>
          <button type="button" className="calendar-scope-details__close" aria-label={t('calendar.matrix.collapse')}
            onClick={() => setExpandedCell(null)}><X size={15} aria-hidden="true" /></button>
        </div>
        <div className="calendar-scope-details__list">
          {cellTasks.map(task => <TaskChip key={task.id} task={task} groupTone={tone} canSchedule={false}
            onOpen={() => props.onOpen(task)} onDragStart={() => undefined} onDragEnd={() => undefined} onKeyDown={() => undefined} />)}
        </div>
      </div>
    </div>;
  }

  function groupRow(group: Group): JSX.Element {
    const tone = groupTone(group.id);
    const expanded = props.variant === 'b' || props.scope === 'group' || expandedGroups.has(group.id);
    const groupTasks = props.tasks.filter(task => task.groupId === group.id);
    const span = groupWeekSpan(groupTasks, weekStarts);
    const collapsible = props.variant === 'a' && props.scope === 'team';
    const summaryRow = collapsible;
    return <div className={`calendar-scope-row calendar-scope-row--group${summaryRow ? ' calendar-scope-row--rollup' : ''}`}
      role="row" data-row-kind="group" data-group-id={group.id} data-group-tone={tone} key={`group-${group.id}`}>
      <div className="calendar-scope-rowheader" role="rowheader">
        {collapsible ? <button type="button" className="calendar-scope-group-toggle" data-group-id={group.id}
          aria-expanded={expanded} aria-controls={`group-members-${group.id}`} onClick={() => toggleGroup(group.id)}>
          {expanded ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
          <span className="calendar-scope-group-swatch" aria-hidden="true" />
          <span className="calendar-scope-group-name">{group.name}</span>
        </button> : <div className="calendar-scope-group-band">
          <span className="calendar-scope-group-swatch" aria-hidden="true" />
          <span className="calendar-scope-group-name">{group.name}</span>
        </div>}
        <span className="calendar-scope-group-size">{t('calendar.matrix.memberCount', { count: props.members.filter(member => member.groupId === group.id).length })}</span>
      </div>
      {weeks.map((week, index) => {
        const summary = summarizeGroupWeek(props.tasks, props.members, group.id, week.weekStart);
        return <MatrixCell key={week.weekStart} {...cellProps(`group:${group.id}`, week.weekStart, index,
          summaryRow ? tasksInWeek(groupTasks, week.weekStart) : [], tone, summary)} />;
      })}
      {summaryRow && span ? <span className="calendar-scope-rollup" aria-hidden="true"
        style={{ gridColumn: `${span.startIndex + 2} / ${span.endIndex + 3}`, gridRow: 1 }} /> : null}
    </div>;
  }

  function personRow(member: MemberPublic, group: Group): JSX.Element {
    const tone = groupTone(group.id);
    const rowKey = `person:${member.id}`;
    const weekCount = tasksInWeek(props.tasks, referenceWeek, member.id).length;
    return <div className="calendar-scope-row calendar-scope-row--person" role="row" data-row-kind="person"
      data-member-id={member.id} data-group-tone={tone} key={member.id}>
      <div className="calendar-scope-rowheader" role="rowheader">
        <span className="calendar-scope-avatar" aria-hidden="true">{initials(member.displayName)}</span>
        <span className="calendar-scope-person-name">{member.displayName}</span>
        {props.variant === 'b' || weekCount > 0
          ? <span className="calendar-scope-person-count">{t('calendar.matrix.personWeekTasks', { count: weekCount })}</span>
          : null}
      </div>
      {weeks.map((week, index) => <MatrixCell key={week.weekStart} {...cellProps(rowKey, week.weekStart, index,
        tasksInWeek(props.tasks, week.weekStart, member.id), tone)} />)}
    </div>;
  }

  function renderGroup(group: Group): JSX.Element {
    const members = props.members.filter(member => member.groupId === group.id);
    const expanded = props.variant === 'b' || props.scope === 'group' || expandedGroups.has(group.id);
    return <div className="calendar-scope-group" key={group.id} id={`group-members-${group.id}`}>
      {groupRow(group)}
      {expandedDetails(`group:${group.id}`, group.name, groupTone(group.id))}
      {expanded ? members.map(member => <div className="calendar-scope-person-wrap" key={`wrap-${member.id}`}>
        {personRow(member, group)}
        {expandedDetails(`person:${member.id}`, member.displayName, groupTone(group.id))}
      </div>) : null}
    </div>;
  }

  const idleMemberCount = idleGroups.reduce((count, group) =>
    count + props.members.filter(member => member.groupId === group.id).length, 0);

  return <section className="calendar-scope-view" data-calendar-matrix data-variant={props.variant} data-scope={props.scope}
    aria-label={t('calendar.matrix.aria', { year: props.year, month: props.month })}>
    <div className="calendar-scope-scroll">
      <div className="calendar-scope-grid" role="grid" style={{ '--calendar-week-count': weeks.length } as React.CSSProperties}>
        <div className="calendar-scope-head" role="row">
          <div className="calendar-scope-corner" role="columnheader">{t('calendar.matrix.resourceColumn')}</div>
          {weeks.map(week => {
            const semesterWeek = semesterWeekNumber(week.weekStart);
            return <div className="calendar-scope-weekhead" role="columnheader" key={week.weekStart}
              data-current-week={props.today >= week.weekStart && props.today <= week.weekEnd || undefined}
              data-semester-week={semesterWeek}>
              <span>{semesterWeek < 1 ? t('calendar.matrix.beforeTerm') : t('calendar.matrix.weekIndex', { index: semesterWeek })}</span>
              <time dateTime={week.weekStart}>{week.weekStart.slice(5).replace('-', '/')}–{week.weekEnd.slice(5).replace('-', '/')}</time>
            </div>;
          })}
        </div>
        <div role="rowgroup">
          {activeGroups.map(renderGroup)}
          {quietTeam && idleGroups.length ? <div className="calendar-scope-row calendar-scope-row--idle" role="row"
            data-row-kind="idle-groups" data-group-count={idleGroups.length} data-member-count={idleMemberCount}>
            <div className="calendar-scope-rowheader" role="rowheader">
              <button type="button" className="calendar-scope-idle-toggle" aria-expanded={showIdleGroups}
                aria-controls="calendar-idle-groups" onClick={() => {
                  setShowIdleGroups(current => !current);
                  setExpandedCell(null);
                }}>
                {showIdleGroups ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                <span>{t('calendar.matrix.idleGroups', { groups: idleGroups.length, members: idleMemberCount })}</span>
              </button>
            </div>
            <div className="calendar-scope-idle-cell" role="gridcell" aria-hidden="true" />
          </div> : null}
          {quietTeam && showIdleGroups ? <div role="rowgroup" id="calendar-idle-groups">
            {idleGroups.map(renderGroup)}
          </div> : null}
        </div>
      </div>
    </div>
    {unscheduled.length ? <div className="calendar-scope-unscheduled">
      <span>{t('calendar.month.unscheduledTitle', { count: unscheduled.length })}</span>
      <div className="calendar-scope-unscheduled__list">{unscheduled.map(task => <button type="button"
        className="calendar-month-chip" data-task-id={task.id} data-status={statusToneOf(task.status)} key={task.id}
        title={task.title} onClick={() => props.onOpen(task)}>
        <span className="calendar-month-chip-dot" aria-hidden="true" /><span className="calendar-month-chip-label">{task.title}</span>
      </button>)}</div>
    </div> : null}
  </section>;
}
