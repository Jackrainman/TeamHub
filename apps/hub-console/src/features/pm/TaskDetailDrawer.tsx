import type { Group, MemberPublic, TaskWithMeta } from '@teamhub/hub-contracts';
import { deriveTaskAcceptance } from '@teamhub/hub-contracts';
import { useI18n } from '../../i18n';
import { TaskDetailBadges } from './sub/TaskDetailBadges';
import { TaskFacts } from './sub/TaskFacts';
import { TaskTimeline } from './sub/TaskTimeline';

export function TaskDetailDrawer({ task, members, groups }: {
  task: TaskWithMeta; members: MemberPublic[]; groups: Group[];
}) {
  const { t } = useI18n();
  const groupName = groups.find(group => group.id === task.groupId)?.name ?? task.groupId;
  const acceptance = deriveTaskAcceptance(task);
  return <div className="task-detail">
    <p className="task-detail__summary">{task.rawSummary}</p>
    <TaskDetailBadges groupName={groupName} acceptance={acceptance} />
    {task.feishu ? <div className="task-detail__panel-btns">
      <a className="btn btn--primary btn--sm" href={task.feishu.recordUrl} target="_blank" rel="noreferrer">{t('task.source.edit')}</a>
    </div> : null}
    <TaskFacts task={task} members={members} acceptance={acceptance} />
    {task.feishu ? <dl className="task-detail__facts">
      {task.feishu.seasonLabel ? <div className="task-detail__fact"><dt>{t('task.source.season')}</dt><dd>{task.feishu.seasonLabel}</dd></div> : null}
      {task.feishu.priorityLabel ? <div className="task-detail__fact"><dt>{t('task.source.priority')}</dt><dd>{task.feishu.priorityLabel}</dd></div> : null}
      {task.feishu.dependencyTaskIds.length ? <div className="task-detail__fact"><dt>{t('task.source.dependencies')}</dt><dd>{task.feishu.dependencyTaskIds.join('、')}</dd></div> : null}
    </dl> : null}
    <TaskTimeline task={task} members={members} />
  </div>;
}
