import type { Group, MemberPublic, TaskAcceptanceState, TaskWithMeta } from '@teamhub/hub-contracts';
import { useI18n } from '../../../i18n';
import { humanizeFormError } from '../../../utils';
import { Field } from '../../../components/Field';
import { Select } from '../../../components/Select';
import { FormBanner } from '../../../components/FormBanner';
import { memberOptionLabel } from '../../../shared/lib/identity-utils';
import type { useTaskActions } from './useTaskActions';

export function TaskActionsPanel({ actions, task, members, groups, acceptance }: {
  actions: ReturnType<typeof useTaskActions>;
  task: TaskWithMeta;
  members: MemberPublic[];
  groups: Group[];
  acceptance: TaskAcceptanceState;
}) {
  const { t } = useI18n();
  const taskGroup = groups.find(group => group.id === task.groupId)?.name ?? task.groupId;
  const operator = members.find(member => member.id === actions.reviewOperatorId);
  const operatorGroup = groups.find(group => group.id === operator?.groupId)?.name ?? operator?.groupId ?? '—';
  const reviewDisabled = actions.reviewMutation.isPending || !actions.reviewNote.trim()
    || (actions.isIdentity ? !actions.canReview : !actions.reviewActorId);
  return <div className="task-detail__actions">
    {actions.writeLocked ? <p className="task-detail__hint">{t('identity.writeHint')}</p> : <>
      {!task.ownerId && task.status !== 'done' && task.status !== 'shelved' ? <button type="button" className="btn btn--primary btn--sm" disabled={actions.claimMutation.isPending} onClick={() => actions.claimMutation.mutate()}>{t('pool.action.claim')}</button> : null}
      {task.status !== 'done' && task.status !== 'shelved' && actions.canComplete ? <div className="task-detail__panel">
        {!actions.isIdentity ? <Field label={t('pool.action.operator')} hint={t('pool.action.operatorHint')}>
          <Select value={actions.completeActorId} onChange={actions.setCompleteActorId} options={members.map(m => m.id)} renderOption={id => memberOptionLabel(members, id)} placeholder={t('pool.picker.placeholder')} ariaLabel={t('pool.action.operator')} />
        </Field> : null}
        <button type="button" className="btn btn--secondary btn--sm" disabled={actions.completeMutation.isPending || (!actions.isIdentity && !actions.completeActorId)} onClick={() => actions.completeMutation.mutate(actions.completeActor())}>{t('pool.action.complete')}</button>
      </div> : null}
      {acceptance === 'awaitingReview' ? <div className="task-detail__panel">
        <p className="task-detail__hint">{t('pool.action.reviewGroups', { taskGroup, operatorGroup })}</p>
        {!actions.isIdentity ? <Field label={t('pool.action.reviewOperator')} hint={t('pool.action.reviewOperatorHint')}>
          <Select value={actions.reviewActorId} onChange={actions.setReviewActorId} options={actions.reviewers.map(m => m.id)} renderOption={id => {
            const member = members.find(item => item.id === id);
            const groupName = groups.find(group => group.id === member?.groupId)?.name ?? member?.groupId ?? '—';
            return `${memberOptionLabel(members, id)} · ${groupName}`;
          }} placeholder={t('pool.picker.placeholder')} ariaLabel={t('pool.action.reviewOperator')} />
        </Field> : null}
        <Field label={t('pool.action.reviewNote')} required>
          <input type="text" required aria-required value={actions.reviewNote} onChange={event => actions.setReviewNote(event.target.value)} />
        </Field>
        <div className="task-detail__panel-btns">
          <button type="button" className="btn btn--primary btn--sm" disabled={reviewDisabled} onClick={() => actions.reviewMutation.mutate({ outcome: 'accept', note: actions.reviewNote.trim(), actor: actions.reviewActor() })}>{t('pool.action.accept')}</button>
          <button type="button" className="btn btn--danger btn--sm" disabled={reviewDisabled} onClick={() => actions.reviewMutation.mutate({ outcome: 'reject', note: actions.reviewNote.trim(), actor: actions.reviewActor() })}>{t('pool.action.reject')}</button>
        </div>
      </div> : null}
      {actions.actionError ? <FormBanner kind="err" message={humanizeFormError(actions.actionError, t, 'pool.action.error')} /> : null}
    </>}
  </div>;
}
