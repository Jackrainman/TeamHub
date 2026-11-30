import type { Group, MemberPublic, TaskWithMeta } from '@teamhub/hub-contracts';
import { deriveTaskAcceptance, taskAuthorId } from '@teamhub/hub-contracts';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { TaskEditor } from './components/TaskEditor';
import type { HubApiClient } from '../../api/client';
import type { PageIdentityCtx } from '../../console-pages';
import { useTaskActions } from './sub/useTaskActions';
import { TaskDetailBadges } from './sub/TaskDetailBadges';
import { TaskFacts } from './sub/TaskFacts';
import { TaskTimeline } from './sub/TaskTimeline';
import { TaskActionsPanel } from './sub/TaskActionsPanel';

export function TaskDetailDrawer({ client, source, task, members, groups, identity, readOnly = false }: {
  client: HubApiClient; source: string; task: TaskWithMeta;
  members: MemberPublic[]; groups: Group[]; identity: PageIdentityCtx; readOnly?: boolean;
}) {
  const actions = useTaskActions(client, source, task, members, identity);
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const memberId = identity.session?.memberId;
  const canEdit = !readOnly && identity.canWrite && Boolean(memberId
    && (taskAuthorId(task) === memberId || task.ownerId === memberId || identity.session?.projectManager));
  const groupName = groups.find(group => group.id === task.groupId)?.name ?? task.groupId;
  const acceptance = deriveTaskAcceptance(task);
  return <div className="task-detail">
    <p className="task-detail__summary">{task.rawSummary}</p>
    <TaskDetailBadges groupName={groupName} acceptance={acceptance} />
    <TaskFacts task={task} members={members} acceptance={acceptance} />
    {canEdit && !editing && <div className="task-detail__panel-btns">
      <button className="btn btn--secondary btn--sm" onClick={() => setEditing(true)}>{t('team.edit')}</button>
    </div>}
    {canEdit && editing && <TaskEditor task={task} client={client} onClose={() => setEditing(false)} />}
    <TaskTimeline task={task} members={members} />
    {!readOnly && <TaskActionsPanel actions={actions} task={task} members={members} groups={groups} acceptance={acceptance} />}
  </div>;
}
