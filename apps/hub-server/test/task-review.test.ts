import { afterEach, describe, expect, it } from 'vitest';
import { GroupSchema, MemberSchema, TaskSchema } from '@teamhub/hub-contracts';
import type { ActorRef, Task } from '@teamhub/hub-contracts';
import { buildHubServer } from '../src/server.js';
import { FixedClock } from '../src/clock.js';
import { hashPin } from '../src/identity/pin.js';
import { createTestHub, login, memberId, TEST_PASSWORDS, type TestHub } from './support/build-test-hub-server.js';

const NOW = '2026-12-01T04:00:00.000Z';
const OTHER_GROUP = { id: 'grp-review-2', name: '结构', kind: 'custom' } as const;
const LEAD = { id: 'member-review-lead', name: 'cross-group-lead', pin: 'lead-password' } as const;
const STRANGER = { id: 'member-review-stranger', name: 'stranger', pin: 'stranger-password' } as const;
let hub: TestHub | undefined;
let taskSequence = 0;

afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

function seedReviewMembers(target: TestHub): void {
  const group = GroupSchema.parse(OTHER_GROUP);
  const members = [
    { ...LEAD, role: 'groupAdmin' as const },
    { ...STRANGER, role: 'member' as const },
  ].map((item) => MemberSchema.parse({
    id: item.id, displayName: item.name, role: item.role, grade: 'junior', groupId: group.id,
    updatedAt: NOW, pinHash: hashPin(item.pin), gateReviewer: false, projectManager: false,
  }));
  target.database.db.tx(() => {
    target.database.db.insertRow('groups', group.id, group);
    for (const member of members) target.database.db.insertRow('members', member.id, member);
  });
}

function actor(target: TestHub, displayName: string): ActorRef {
  const member = target.system.listMembers().find((item) => item.displayName === displayName);
  if (!member) throw new Error(`missing member ${displayName}`);
  return { id: member.id, displayName: member.displayName, source: 'console' };
}

function seedTask(target: TestHub, patch: Partial<Task> = {}): Task {
  const owner = actor(target, 'owner');
  const task = TaskSchema.parse({
    id: `task-review-${++taskSequence}`, groupId: target.system.listGroups()[0].id,
    title: '验收权限任务', rawSummary: '验收规则', status: 'done', ownerId: owner.id,
    collaboratorIds: [], intrinsicComplexity: 'normal', createdAt: NOW, updatedAt: NOW,
    createdBy: owner, completedBy: owner, completedAt: NOW, revision: 0, activity: [],
    transitions: [{ from: 'inProgress', to: 'done', at: NOW, by: owner }], ...patch,
  });
  target.database.db.insertRow('tasks', task.id, task);
  return task;
}

function review(target: TestHub, taskId: string, cookie: string | undefined, payload: Record<string, unknown>) {
  return target.app.inject({
    method: 'POST', url: `/api/tasks/${taskId}/review`, headers: cookie ? { cookie } : {},
    payload: { outcome: 'accept', note: '已核对', ...payload },
  });
}

async function setup(): Promise<TestHub> {
  hub = createTestHub(NOW);
  seedReviewMembers(hub);
  return hub;
}

describe('task review authorization and audit', () => {
  it('lets the creator accept weekly and non-weekly tasks, including creator=owner=completer', async () => {
    const target = await setup();
    const owner = await login(target.app, 'owner', TEST_PASSWORDS.owner);
    const ownerActor = actor(target, 'owner');
    const weekly = seedTask(target, { weekLinks: [{ weekKey: '2026-W49', linkedAt: NOW, linkedBy: ownerActor }] });
    const nonWeekly = seedTask(target);
    for (const task of [weekly, nonWeekly]) {
      const response = await review(target, task.id, owner, { note: '  创建人验收  ' });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().task).toMatchObject({
        status: 'done', reviewedBy: { id: ownerActor.id }, reviewNote: '创建人验收',
        activity: [{ kind: 'accepted', by: { id: ownerActor.id }, note: '创建人验收' }],
      });
      expect(response.json().task.reviewedAt).toBe(NOW);
    }
  });

  it('lets a cross-group groupAdmin accept and reject without gateReviewer', async () => {
    const target = await setup();
    const lead = await login(target.app, LEAD.name, LEAD.pin);
    const acceptedTask = seedTask(target);
    const rejectedTask = seedTask(target);
    const accepted = await review(target, acceptedTask.id, lead, {});
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().task.reviewedBy.id).toBe(LEAD.id);

    const rejected = await review(target, rejectedTask.id, lead, { outcome: 'reject', note: '  需要补测  ' });
    expect(rejected.statusCode, rejected.body).toBe(200);
    expect(rejected.json().task).toMatchObject({
      status: 'inProgress', reviewNote: '需要补测',
      activity: [{ kind: 'rejected', by: { id: LEAD.id }, note: '需要补测' }],
      transitions: [{ from: 'inProgress', to: 'done' }, { from: 'done', to: 'inProgress', by: { id: LEAD.id } }],
    });
    expect(rejected.json().task.reviewedBy).toBeUndefined();
    expect(rejected.json().task.reviewedAt).toBeUndefined();
  });

  it('rejects a stranger, an owner-only member and a completer-only member', async () => {
    const target = await setup();
    const ownerActor = actor(target, 'owner');
    const reviewerActor = actor(target, 'reviewer');
    const adminActor = actor(target, 'admin');
    const reviewer = await login(target.app, 'reviewer', TEST_PASSWORDS.reviewer);
    const stranger = await login(target.app, STRANGER.name, STRANGER.pin);
    const ownerOnly = seedTask(target, { ownerId: reviewerActor.id });
    const completerOnly = seedTask(target, { ownerId: adminActor.id, completedBy: reviewerActor });
    const unrelated = seedTask(target);
    for (const [taskId, cookie] of [[ownerOnly.id, reviewer], [completerOnly.id, reviewer], [unrelated.id, stranger]] as const) {
      const response = await review(target, taskId, cookie, {});
      expect(response.statusCode, response.body).toBe(403);
      expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(target.database.db.getRow<Task>('tasks', ownerOnly.id)?.reviewedBy).toBeUndefined();
    expect(ownerActor.id).not.toBe(reviewerActor.id);
  });

  it('keeps projectManager as the review fallback', async () => {
    const target = await setup();
    const admin = await login(target.app, 'admin', TEST_PASSWORDS.admin);
    const task = seedTask(target);
    const response = await review(target, task.id, admin, { note: 'PM 兜底验收' });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().task.reviewedBy.id).toBe(memberId(target, 'admin'));
  });

  it.each(['accept', 'reject'] as const)('returns 400 for missing, blank or multiline %s notes', async (outcome) => {
    const target = await setup();
    const owner = await login(target.app, 'owner', TEST_PASSWORDS.owner);
    const task = seedTask(target);
    for (const note of [undefined, '', '   ', '说明\n补充', '说明\r补充', '说明\n']) {
      const response = await review(target, task.id, owner, { outcome, note });
      expect(response.statusCode, `${outcome}: ${JSON.stringify(note)} ${response.body}`).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(target.database.db.getRow<Task>('tasks', task.id)).toMatchObject({ status: 'done', revision: 0, activity: [] });
  });

  it('returns 409 instead of overwriting an existing acceptance', async () => {
    const target = await setup();
    const owner = await login(target.app, 'owner', TEST_PASSWORDS.owner);
    const admin = await login(target.app, 'admin', TEST_PASSWORDS.admin);
    const task = seedTask(target);
    expect((await review(target, task.id, owner, {})).statusCode).toBe(200);
    const before = target.database.db.getRow<Task>('tasks', task.id);
    for (const outcome of ['accept', 'reject'] as const) {
      const response = await review(target, task.id, admin, { outcome, expectedRevision: 1, note: '试图覆盖' });
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json()).toMatchObject({ code: 'CONFLICT' });
    }
    expect(target.database.db.getRow<Task>('tasks', task.id)).toEqual(before);
  });

  it('does not grant edit, schedule, complete or settings privileges to a cross-group groupAdmin', async () => {
    const target = await setup();
    const lead = await login(target.app, LEAD.name, LEAD.pin);
    const task = seedTask(target, { status: 'inProgress', completedBy: undefined, completedAt: undefined, transitions: [] });
    const edit = await target.app.inject({ method: 'POST', url: `/api/tasks/${task.id}/edit`, headers: { cookie: lead },
      payload: { expectedRevision: 0, title: '组长不能改' } });
    const schedule = await target.app.inject({ method: 'POST', url: `/api/tasks/${task.id}/schedule`, headers: { cookie: lead },
      payload: { expectedRevision: 0, plannedStart: '2026-12-02', plannedEnd: '2026-12-02' } });
    const complete = await target.app.inject({ method: 'POST', url: `/api/tasks/${task.id}/complete`, headers: { cookie: lead }, payload: {} });
    const settings = await target.app.inject({ method: 'PUT', url: `/api/members/${LEAD.id}/project-manager`, headers: { cookie: lead },
      payload: { projectManager: true } });
    expect([edit.statusCode, schedule.statusCode, complete.statusCode, settings.statusCode]).toEqual([403, 403, 403, 403]);
    expect(target.database.db.getRow<Task>('tasks', task.id)).toMatchObject({ title: '验收权限任务', status: 'inProgress', revision: 0 });
  });

  it('keeps legacy reviewersChanged activity readable while dropping retired task fields', async () => {
    const target = await setup();
    const owner = await login(target.app, 'owner', TEST_PASSWORDS.owner);
    const task = seedTask(target, { activity: [{ kind: 'reviewersChanged', at: NOW, by: actor(target, 'owner'), reviewerIds: [LEAD.id] }] });
    const stored = target.database.db.getRow<Task>('tasks', task.id)!;
    target.database.db.updateRow('tasks', task.id, { ...stored, reviewerIds: [LEAD.id],
      delivery: { summary: '旧交付', deliverable: '旧交付物', paths: ['old.ts'] } });
    const response = await target.app.inject({ method: 'GET', url: '/api/tasks', headers: { cookie: owner } });
    expect(response.statusCode).toBe(200);
    const returned = response.json().tasks.find((item: Task) => item.id === task.id);
    expect(returned).not.toHaveProperty('reviewerIds');
    expect(returned).not.toHaveProperty('delivery');
    expect(returned.activity).toContainEqual({
      kind: 'reviewersChanged', at: NOW, by: actor(target, 'owner'), reviewerIds: [LEAD.id],
    });
  });

  it('rechecks anonymous reviewedBy fallbacks against the live roster', async () => {
    const target = await setup();
    const allowedTask = seedTask(target);
    const deniedTask = seedTask(target);
    target.database.updateIdentityMode('anonymous', new Date(NOW));
    await target.app.close();
    const anonymousApp = buildHubServer({ database: target.database, clock: new FixedClock(new Date(NOW)) });
    try {
      const allowed = await anonymousApp.inject({ method: 'POST', url: `/api/tasks/${allowedTask.id}/review`,
        payload: { outcome: 'accept', note: '匿名组长验收', reviewedBy: actor(target, LEAD.name) } });
      expect(allowed.statusCode, allowed.body).toBe(200);
      const denied = await anonymousApp.inject({ method: 'POST', url: `/api/tasks/${deniedTask.id}/review`,
        payload: { outcome: 'accept', note: '匿名冒名也不越权', reviewedBy: actor(target, STRANGER.name) } });
      expect(denied.statusCode, denied.body).toBe(403);
    } finally {
      await anonymousApp.close();
    }
  });
});
