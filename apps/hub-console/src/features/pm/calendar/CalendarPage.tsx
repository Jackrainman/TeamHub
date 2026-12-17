import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Task } from '@teamhub/hub-contracts';
import type { HubApiClient } from '../../../api/client';
import type { PageIdentityCtx } from '../../../console-pages';
import { useI18n } from '../../../i18n';
import { useMembers } from '../../identity/hooks';
import { useQueryGuard } from '../../../shared/QueryGate';
import { MonthView } from './MonthView';
import { monthLabel } from './calendar-month';
import { CalendarScopeToggle, type TeamCalendarScope } from './CalendarScopeToggle';
import { filterTasksByScope } from './model';
import { useTodayKey } from './hooks';
import { useGroups, useTasks } from '../hooks';
import { SideDrawer } from '../../../components/SideDrawer';
import { TaskDetailDrawer } from '../TaskDetailDrawer';
import { TaskSourceBadge } from '../TaskSourceBadge';
import { ResourceWeekMatrix } from './ResourceWeekMatrix';
import { CalendarViewToggle } from './CalendarViewToggle';
import {
  CALENDAR_SCOPE_STORAGE_KEY, CALENDAR_VIEW_STORAGE_KEY,
  resolveCalendarScope, resolveCalendarView, type CalendarView,
} from './scope-model';

interface CalendarPageProps {
  client: HubApiClient;
  source: string;
  identity: PageIdentityCtx;
  todayOverride?: string;
}

function initialTeamCalendarScope(): TeamCalendarScope {
  if (typeof window === 'undefined') return 'group';
  try { return resolveCalendarScope(window.localStorage.getItem(CALENDAR_SCOPE_STORAGE_KEY)); }
  catch { return 'group'; }
}
function initialCalendarView(): CalendarView {
  if (typeof window === 'undefined') return 'a';
  let stored: string | null = null;
  try { stored = window.localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY); } catch { /* privacy mode */ }
  return resolveCalendarView(window.location.search, stored);
}

function CalendarWorkspace({ client, source, identity, todayOverride, team }: CalendarPageProps & { team: boolean }): JSX.Element {
  const { t, lang } = useI18n();
  const today = useTodayKey(todayOverride);
  const [anchor, setAnchor] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }));
  const [scope, setScope] = useState<TeamCalendarScope>(() => team ? initialTeamCalendarScope() : 'group');
  const [view, setView] = useState<CalendarView>(() => team ? initialCalendarView() : 'a');
  const tasksQuery = useTasks(client, source);
  const groupsQuery = useGroups(client, source);
  const membersQuery = useMembers(client, 'calendar');
  const [selected, setSelected] = useState<Task | null>(null);
  const gate = useQueryGuard(tasksQuery, t('calendar.loading'), t('calendar.error'));
  const allTasks = gate.data?.tasks ?? [];
  const tasks = filterTasksByScope(allTasks, team ? scope : 'personal', identity.session?.memberId, identity.session?.groupId);
  const scopeEmpty = tasks.length === 0 && allTasks.length > 0 && (!team || scope === 'group');
  const groups = groupsQuery.data?.groups ?? [];
  const members = membersQuery.data?.members ?? [];
  const currentTask = selected ? allTasks.find(task => task.id === selected.id) ?? selected : null;
  function changeScope(next: TeamCalendarScope): void {
    setScope(next);
    try { window.localStorage.setItem(CALENDAR_SCOPE_STORAGE_KEY, next); } catch { /* keep in memory */ }
  }
  function changeView(next: CalendarView): void {
    setView(next);
    try { window.localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, next); } catch { /* keep in memory */ }
    const url = new URL(window.location.href);
    url.searchParams.set('calView', next);
    window.history.replaceState(window.history.state, '', url);
  }
  return <div className="calendar-page" data-today={today} data-calendar-mode={team ? 'team' : 'personal'}>
    <header className="calendar-toolbar">
      <div className="calendar-toolbar__lead">
        <h1 className="calendar-title">{t(team ? 'expected.nav.schedule' : 'expected.nav.calendar')}</h1>
        <nav className="calendar-month-nav" aria-label={t('calendar.month.label', { year: anchor.year, month: anchor.month })}>
          <button type="button" className="calendar-nav-button" data-action="prev" aria-label={t('calendar.month.prev')} onClick={() => setAnchor(current => current.month === 1 ? { year: current.year - 1, month: 12 } : { ...current, month: current.month - 1 })}><ChevronLeft size={16} aria-hidden="true" /></button>
          <strong className="calendar-month-current">{monthLabel(anchor.year, anchor.month, lang)}</strong>
          <button type="button" className="calendar-nav-button" data-action="next" aria-label={t('calendar.month.next')} onClick={() => setAnchor(current => current.month === 12 ? { year: current.year + 1, month: 1 } : { ...current, month: current.month + 1 })}><ChevronRight size={16} aria-hidden="true" /></button>
        </nav>
        <button type="button" className="btn btn--ghost btn--sm calendar-today-button" data-action="today" aria-label={t('calendar.month.today')} onClick={() => setAnchor({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })}>{t('calendar.today')}</button>
      </div>
      <div className="calendar-toolbar__actions">
        {team ? <><CalendarViewToggle value={view} onChange={changeView} /><CalendarScopeToggle value={scope} onChange={changeScope} /></> : null}
      </div>
    </header>
    {gate.data ? <TaskSourceBadge source={gate.data.source} /> : null}
    {gate.guard ? gate.guard : gate.data ? <>
      {scopeEmpty ? <div className="calendar-scope-empty" data-empty-scope={team ? scope : 'personal'}>{t(team ? 'calendar.empty.scope.group' : 'calendar.empty.scope.personal')}</div>
        : !team ? <MonthView year={anchor.year} month={anchor.month} tasks={tasks} today={today} onOpen={setSelected} />
        : <ResourceWeekMatrix variant={view} scope={scope} year={anchor.year} month={anchor.month} tasks={tasks}
          groups={groups} members={members} currentGroupId={identity.session?.groupId} today={today} onOpen={setSelected} />}
      {allTasks.length === 0 ? <div className="state-band">{t('calendar.empty.tasks')}</div> : null}
    </> : null}
    <SideDrawer placement="center" open={!!currentTask} onClose={() => setSelected(null)} title={currentTask?.title ?? t('week.details')}>
      {currentTask && <TaskDetailDrawer key={currentTask.id} task={currentTask} groups={groups} members={members} />}
    </SideDrawer>
  </div>;
}

export function CalendarPage(props: CalendarPageProps): JSX.Element {
  return <CalendarWorkspace {...props} team={false} />;
}
export function TeamSchedulePage(props: CalendarPageProps): JSX.Element {
  return <CalendarWorkspace {...props} team />;
}
