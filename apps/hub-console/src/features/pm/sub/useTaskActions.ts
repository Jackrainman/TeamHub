import { canReviewTask } from '@teamhub/hub-contracts';
import { useState } from 'react';
import type { ActorRef, MemberPublic, TaskWithMeta } from '@teamhub/hub-contracts';
import type { HubApiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import type { PageIdentityCtx } from '../../../console-pages';
import { useHubMutation } from '../../../hooks/useHubMutation';
import { toActor } from '../../../shared/lib/identity-utils';

export function useTaskActions(client: HubApiClient, _source: string, task: TaskWithMeta, members: MemberPublic[], identity: PageIdentityCtx) {
  const isIdentity = identity.mode === 'identity' && identity.session != null;
  const writeLocked = !identity.canWrite;
  const [completeActorId, setCompleteActorId] = useState('');
  const [reviewActorId, setReviewActorId] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const resetState = () => {
    setReviewNote('');
    setCompleteActorId(''); setReviewActorId('');
  };
  const invalidateKeys = [queryKeys.allTasks()];
  const completeMutation = useHubMutation({ invalidateKeys,
    mutationFn: (actor: ActorRef | undefined) => client.completeTask(task.id, actor ? { completedBy: actor } : {}), onSuccess: resetState });
  const reviewMutation = useHubMutation({ invalidateKeys,
    mutationFn: (vars: { outcome: 'accept' | 'reject'; note: string; actor?: ActorRef }) =>
      client.reviewTask(task.id, { expectedRevision: task.revision ?? 0, outcome: vars.outcome,
        reviewedBy: vars.actor, note: vars.note }), onSuccess: resetState });
  const claimMutation = useHubMutation({ invalidateKeys,
    mutationFn: () => client.claimTask(task.id, { memberId: identity.session?.memberId }) });
  const actionError = completeMutation.error ?? reviewMutation.error ?? claimMutation.error ?? null;
  const sessionId = identity.session?.memberId;
  const reviewers = members.filter(member => canReviewTask(task, member.id, members));
  const canReview = Boolean(sessionId && canReviewTask(task, sessionId, members));
  const canComplete = Boolean(task.ownerId && (!sessionId || task.ownerId === sessionId || identity.session?.projectManager));
  const completeActor = (): ActorRef | undefined => isIdentity ? undefined : toActor(members, completeActorId);
  const reviewActor = (): ActorRef | undefined => isIdentity ? undefined : toActor(members, reviewActorId);
  return {
    isIdentity, writeLocked, reviewers, canReview, canComplete, actionError, reviewNote, setReviewNote,
    completeActorId, setCompleteActorId, reviewActorId, setReviewActorId,
    reviewOperatorId: isIdentity ? sessionId ?? '' : reviewActorId,
    completeMutation, reviewMutation, claimMutation, completeActor, reviewActor,
  };
}
