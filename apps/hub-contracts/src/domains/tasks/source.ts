import { z } from 'zod';
import { isoDateTimeSchema } from '../../common.js';
import type { TaskWithMeta } from './model.js';

export const FeishuTaskMetaSchema = z.object({
  source: z.literal('feishu-bitable'),
  recordId: z.string().min(1),
  recordUrl: z.string().url(),
  seasonLabel: z.string().nullable(),
  priorityLabel: z.string().nullable(),
  dependencyTaskIds: z.array(z.string().min(1)),
  reviewerIds: z.array(z.string().min(1)).optional(),
  observedTiming: z.boolean(),
});
export type FeishuTaskMeta = z.infer<typeof FeishuTaskMetaSchema>;

export const TaskSourceInfoSchema = z.object({
  kind: z.literal('feishu-bitable'),
  label: z.string().min(1),
  lastAttemptAt: isoDateTimeSchema.nullable(),
  lastSuccessAt: isoDateTimeSchema.nullable(),
  status: z.enum(['never', 'running', 'success', 'degraded', 'failed']),
  recordCount: z.number().int().nonnegative(),
  issueCount: z.number().int().nonnegative(),
  stale: z.boolean(),
});
export type TaskSourceInfo = z.infer<typeof TaskSourceInfoSchema>;

export interface TaskSource {
  listTasks(): TaskWithMeta[];
  getTask(id: string): TaskWithMeta | undefined;
  getSourceInfo(now: Date): TaskSourceInfo;
  getEditUrl(id: string): string | null;
}

export interface TaskSyncStats {
  status: 'success' | 'degraded';
  fetched: number;
  upserted: number;
  unchanged: number;
  tombstoned: number;
  issues: number;
  durationMs: number;
}
