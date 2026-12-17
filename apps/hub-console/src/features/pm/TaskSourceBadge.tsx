import type { TaskSourceInfo } from '@teamhub/hub-contracts';
import { useI18n } from '../../i18n';

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
});

export function TaskSourceBadge({ source }: { source: TaskSourceInfo }): JSX.Element {
  const { t } = useI18n();
  const syncKey = source.lastSuccessAt ? 'task.source.synced' : 'task.source.never';
  const time = source.lastSuccessAt ? timeFormatter.format(new Date(source.lastSuccessAt)) : '';
  return <p className="week-note task-source" data-task-source={source.kind} data-stale={source.stale || undefined}>
    {t(syncKey, { source: source.label, time })}
    {source.stale && source.lastSuccessAt ? ` ${t('task.source.stale')}` : ''}
    {source.issueCount > 0 ? t('task.source.issues', { count: source.issueCount }) : ''}
  </p>;
}
