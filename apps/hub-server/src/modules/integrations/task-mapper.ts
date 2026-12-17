import { createHash } from 'node:crypto';
import {
  lookupMemberByDisplayName, shanghaiDateKey, TaskWithMetaSchema,
  type Group, type Member, type MemberPublic, type TaskStatus, type TaskWithMeta,
} from '@teamhub/hub-contracts';

export interface FeishuBitableRecord {
  record_id: string;
  fields: Record<string, unknown>;
}

export interface FeishuTaskIssue {
  recordId: string;
  field: string;
  code: 'MISSING_REQUIRED_FIELD' | 'UNKNOWN_GROUP' | 'UNKNOWN_MEMBER' | 'AMBIGUOUS_MEMBER' | 'UNKNOWN_STATUS' | 'INVALID_DATE' | 'INVALID_DATE_RANGE';
}

export interface FeishuTaskMapContext {
  groups: readonly Group[];
  members: readonly MemberPublic[];
  now: Date;
  recordUrl: string;
}

export interface FeishuTaskMapResult {
  task: TaskWithMeta | null;
  issues: FeishuTaskIssue[];
}

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (Array.isArray(value)) return value.map(text).join('').trim();
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>;
    return text(item.text ?? item.name ?? item.displayName ?? item.value ?? '');
  }
  return '';
}

function people(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap((item) => text(item).split(/[、,，;；\n]+/))
    .map((name) => name.trim()).filter(Boolean);
}

function dateKey(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const milliseconds = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(milliseconds)) throw new RangeError('invalid date');
  return shanghaiDateKey(new Date(milliseconds));
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stable(item)]));
  }
  return value;
}

export function hashFeishuRecord(record: FeishuBitableRecord, task?: TaskWithMeta): string {
  const normalized = task ? Object.fromEntries(Object.entries(task)
    .filter(([key]) => key !== 'createdAt' && key !== 'updatedAt')) : undefined;
  return createHash('sha256').update(JSON.stringify(stable({ record, normalized }))).digest('hex');
}

export function mapFeishuTaskRecord(record: FeishuBitableRecord, context: FeishuTaskMapContext): FeishuTaskMapResult {
  const issues: FeishuTaskIssue[] = [];
  const fields = record.fields;
  const taskId = text(fields.TeamHubID);
  const title = text(fields.标题);
  const groupName = text(fields.组);
  const statusLabel = text(fields.状态) || '进行中';
  if (!taskId) issues.push({ recordId: record.record_id, field: 'TeamHubID', code: 'MISSING_REQUIRED_FIELD' });
  if (!title) issues.push({ recordId: record.record_id, field: '标题', code: 'MISSING_REQUIRED_FIELD' });
  const groupHits = context.groups.filter((group) => group.id === groupName || group.name === groupName);
  if (groupHits.length !== 1) issues.push({ recordId: record.record_id, field: '组', code: 'UNKNOWN_GROUP' });

  function memberId(value: unknown, field: string): string | null {
    const names = people(value);
    if (names.length === 0) return null;
    if (names.length > 1) {
      issues.push({ recordId: record.record_id, field, code: 'AMBIGUOUS_MEMBER' });
      return null;
    }
    const match = lookupMemberByDisplayName(context.members as Member[], names[0]);
    if (match.kind === 'ok') return match.member.id;
    issues.push({ recordId: record.record_id, field, code: match.kind === 'duplicate' ? 'AMBIGUOUS_MEMBER' : 'UNKNOWN_MEMBER' });
    return null;
  }

  const ownerId = memberId(fields.负责人, '负责人');
  const collaboratorIds: string[] = [];
  for (const name of people(fields.协作人)) {
    const id = memberId(name, '协作人');
    if (id && id !== ownerId && !collaboratorIds.includes(id)) collaboratorIds.push(id);
  }
  const reviewerIds: string[] = [];
  for (const name of people(fields.验收人)) {
    const id = memberId(name, '验收人');
    if (id && !reviewerIds.includes(id)) reviewerIds.push(id);
  }
  const reviewer = reviewerIds.length === 1 ? context.members.find((member) => member.id === reviewerIds[0]) : undefined;
  const statusByLabel: Record<string, TaskStatus> = {
    待启动: 'pending', 进行中: 'inProgress', 卡住: 'blocked', 已完成: 'done', 完成: 'done', 搁置: 'shelved',
  };
  const status = statusByLabel[statusLabel];
  if (!status) issues.push({ recordId: record.record_id, field: '状态', code: 'UNKNOWN_STATUS' });

  let plannedStart: string | null = null;
  let plannedEnd: string | null = null;
  try {
    plannedStart = dateKey(fields.开始日期);
    plannedEnd = dateKey(fields.结束日期);
  } catch {
    issues.push({ recordId: record.record_id, field: '开始日期', code: 'INVALID_DATE' });
  }
  if (plannedStart && plannedEnd && plannedEnd < plannedStart) {
    issues.push({ recordId: record.record_id, field: '结束日期', code: 'INVALID_DATE_RANGE' });
  }

  const fatal = issues.some((issue) => ['MISSING_REQUIRED_FIELD', 'UNKNOWN_GROUP', 'UNKNOWN_STATUS', 'INVALID_DATE', 'INVALID_DATE_RANGE'].includes(issue.code));
  if (fatal) return { task: null, issues };
  const timestamp = context.now.toISOString();
  const task = TaskWithMetaSchema.parse({
    id: taskId,
    groupId: groupHits[0].id,
    title,
    rawSummary: text(fields.备注) || title,
    status,
    ownerId,
    collaboratorIds,
    intrinsicComplexity: 'normal',
    plannedStart,
    plannedEnd,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...(reviewer ? { reviewedBy: { id: reviewer.id, displayName: reviewer.displayName, source: 'feishu' } } : {}),
    feishu: {
      source: 'feishu-bitable',
      recordId: record.record_id,
      recordUrl: context.recordUrl,
      seasonLabel: text(fields.赛季) || null,
      priorityLabel: text(fields.优先级) || null,
      dependencyTaskIds: people(fields.依赖),
      reviewerIds,
      observedTiming: true,
    },
  });
  return { task, issues };
}
