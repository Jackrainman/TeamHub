import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageProvider } from '../src/i18n';
import { TaskActionsPanel } from '../src/features/pm/sub/TaskActionsPanel';
import type { useTaskActions } from '../src/features/pm/sub/useTaskActions';
import type { MemberPublic, TaskWithMeta } from '@teamhub/hub-contracts';

const member: MemberPublic = {
  id: 'member-1', displayName: '创建人', role: 'member', grade: 'junior', groupId: 'grp-1',
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const task: TaskWithMeta = {
  id: 'task-1', groupId: 'grp-1', title: '任务', rawSummary: '摘要', status: 'done',
  ownerId: member.id, collaboratorIds: [], intrinsicComplexity: 'normal',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  completedAt: '2026-12-01T00:00:00.000Z', revision: 0,
};

function renderPanel(reviewNote: string): string {
  const actions = {
    isIdentity: true, writeLocked: false, canReview: true, canComplete: false, reviewers: [member],
    reviewNote, setReviewNote: () => {},
    completeActorId: '', reviewActorId: '', reviewOperatorId: member.id, completeMutation: { isPending: false, error: null },
    reviewMutation: { isPending: false, error: null }, claimMutation: { isPending: false, error: null },
    actionError: null,
  } as unknown as ReturnType<typeof useTaskActions>;
  return renderToStaticMarkup(<LanguageProvider>
    <TaskActionsPanel actions={actions} task={task} members={[member]} groups={[{ id: 'grp-1', name: '电路', kind: 'custom' }]} acceptance="awaitingReview" />
  </LanguageProvider>);
}

describe('TaskActionsPanel review form', () => {
  it('uses one required single-line note for both accept and reject', () => {
    const html = renderPanel('');
    expect(html).toContain('验收说明');
    expect(html).toContain('type="text"');
    expect(html).toContain('required=""');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('验收通过');
    expect(html).toContain('打回');
    expect(html).toContain('任务组：电路');
    expect(html).toContain('操作者组：电路');
    expect(html).not.toContain('确认打回');
  });
});
