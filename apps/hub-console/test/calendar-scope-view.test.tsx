import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Group, MemberPublic, Task } from '@teamhub/hub-contracts';
import { LanguageProvider } from '../src/i18n';
import { ResourceWeekMatrix } from '../src/features/pm/calendar/ResourceWeekMatrix';

const groups: Group[] = [
  { id: 'grp-1', name: '嵌入式', kind: 'custom' },
  { id: 'grp-2', name: '算法', kind: 'custom' },
  { id: 'grp-3', name: '运营', kind: 'custom' },
];
const members: MemberPublic[] = [
  { id: 'member-1', displayName: '张甲', role: 'member', grade: 'junior', groupId: 'grp-1', updatedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'member-2', displayName: '李乙', role: 'member', grade: 'junior', groupId: 'grp-1', updatedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'member-3', displayName: '王丙', role: 'member', grade: 'junior', groupId: 'grp-2', updatedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'member-4', displayName: '赵丁', role: 'member', grade: 'junior', groupId: 'grp-3', updatedAt: '2026-11-01T00:00:00.000Z' },
];
function task(id: string, ownerId: string, groupId: string, start = '2026-11-02'): Task {
  return { id, groupId, title: `任务${id}`, rawSummary: 'fixture', status: 'pending', ownerId,
    collaboratorIds: [], intrinsicComplexity: 'normal', plannedStart: start, plannedEnd: '2026-11-08',
    createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
}
const tasks = [task('1', 'member-1', 'grp-1'), task('2', 'member-1', 'grp-1'), task('3', 'member-3', 'grp-2')];

function render(variant: 'a' | 'b', scope: 'group' | 'team', taskList: Task[] = tasks): string {
  return renderToStaticMarkup(<LanguageProvider><ResourceWeekMatrix
    variant={variant} scope={scope} year={2026} month={11} today="2026-11-17"
    tasks={taskList} groups={groups} members={members} currentGroupId="grp-1"
    canCreate canSchedule onOpen={() => undefined} onCreateWeek={() => undefined} onSchedule={() => undefined}
  /></LanguageProvider>);
}

describe('resource week matrix semantics', () => {
  it('renders team A as collapsed active-group rows and rolls up idle groups', () => {
    const html = render('a', 'team');
    expect(html).toContain('role="grid"');
    expect(html.match(/role="columnheader"/g)).toHaveLength(7);
    expect(html.match(/data-row-kind="group"/g)).toHaveLength(2);
    expect(html).not.toContain('data-row-kind="person"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('11/02–11/08');
    expect(html).toContain('第 8 周');
    expect(html).toContain('2 项');
    expect(html).toContain('data-row-kind="idle-groups"');
    expect(html).toContain('空闲 1 组 · 1 人');
    expect(html).not.toContain('data-group-id="grp-3"');
  });

  it('omits zero-count noise from A cells and member rows', () => {
    const teamHtml = render('a', 'team');
    expect(teamHtml).not.toContain('0 项');
    expect(teamHtml).not.toContain('0 人');
    expect(teamHtml).not.toContain('超载 0');
    const groupHtml = render('a', 'group');
    expect(groupHtml).not.toContain('本周 0 项');
  });

  it('shows two chips before folding A overflow into an inline +N control', () => {
    const html = render('a', 'team', [...tasks, task('4', 'member-1', 'grp-1')]);
    expect(html).toContain('data-task-count="3" data-visible-count="2"');
    expect(html).toContain('data-collapsed-count="1"');
    expect(html).toContain('+1');
  });

  it('renders group A directly as people under one group band', () => {
    const html = render('a', 'group');
    expect(html.match(/data-row-kind="person"/g)).toHaveLength(2);
    expect(html.match(/data-row-kind="group"/g)).toHaveLength(1);
    expect(html).toContain('role="rowheader"');
  });

  it('renders B as all people without collapsing and folds extra cell tasks to +N', () => {
    const html = render('b', 'team');
    expect(html.match(/data-row-kind="person"/g)).toHaveLength(4);
    expect(html).not.toContain('aria-expanded="false" data-group-id');
    expect(html).toContain('+1');
    expect(html).toContain('data-week-start="2026-11-02"');
    expect(html).toContain('在 2026-11-02 所在周新建任务');
  });
});
