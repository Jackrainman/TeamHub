import type {
  Clock,
} from '../../clock.js';
import type {
  Group, MemberPublic, TaskSource, TaskSourceInfo, TaskSyncStats, TaskWithMeta,
} from '@teamhub/hub-contracts';
import { RealClock } from '../../clock.js';
import type { SqliteDatabase } from '../../store/sqlite-db.js';
import { FeishuApiError } from './feishu-client.js';
import {
  hashFeishuRecord, mapFeishuTaskRecord,
  type FeishuBitableRecord, type FeishuTaskIssue,
} from './task-mapper.js';
import { SqliteTaskMirrorRepository, type MirrorSnapshotItem } from './sqlite-task-mirror.js';

export interface FeishuTaskDirectory {
  listMembers(): MemberPublic[];
  listGroups(): Group[];
}

export interface FeishuTaskRecordReader {
  listAllTaskRecords(): Promise<FeishuBitableRecord[]>;
}

export interface FeishuBitableSourceOptions {
  db: SqliteDatabase;
  directory: FeishuTaskDirectory;
  clock?: Clock;
  appToken: string;
  tableId: string;
  tenantOrigin: string;
  remote?: FeishuTaskRecordReader;
  staleAfterMs?: number;
}

export class FeishuBitableSource implements TaskSource {
  private readonly mirror: SqliteTaskMirrorRepository;
  private readonly clock: Clock;
  private readonly staleAfterMs: number;

  constructor(private readonly options: FeishuBitableSourceOptions) {
    this.mirror = new SqliteTaskMirrorRepository(options.db);
    this.clock = options.clock ?? new RealClock();
    this.staleAfterMs = options.staleAfterMs ?? 120_000;
  }

  listTasks(): TaskWithMeta[] { return this.mirror.listTasks(); }
  getTask(id: string): TaskWithMeta | undefined { return this.mirror.getTask(id); }
  getSourceInfo(now: Date): TaskSourceInfo { return this.mirror.getSourceInfo(now, this.staleAfterMs); }
  getEditUrl(id: string): string | null { return this.getTask(id)?.feishu?.recordUrl ?? null; }

  private recordUrl(recordId: string): string {
    return `${this.options.tenantOrigin.replace(/\/$/, '')}/base/${encodeURIComponent(this.options.appToken)}?table=${encodeURIComponent(this.options.tableId)}&record=${encodeURIComponent(recordId)}`;
  }

  async syncTasks(): Promise<TaskSyncStats> {
    const startedAt = this.clock.now();
    this.mirror.beginSync(startedAt);
    try {
      if (!this.options.remote) throw new FeishuApiError('FEISHU_NOT_CONFIGURED', 'Feishu remote reader is not configured');
      const records = await this.options.remote.listAllTaskRecords();
      const recordToTaskId = new Map<string, string>();
      for (const record of records) {
        const taskId = typeof record.fields.TeamHubID === 'string' ? record.fields.TeamHubID.trim() : '';
        if (taskId) recordToTaskId.set(record.record_id, taskId);
      }
      const issues: FeishuTaskIssue[] = [];
      const items: MirrorSnapshotItem[] = [];
      const taskIds = new Set<string>();
      const recordIds = new Set<string>();
      const groups = this.options.directory.listGroups();
      const members = this.options.directory.listMembers();
      for (const raw of records) {
        if (recordIds.has(raw.record_id)) {
          issues.push({ recordId: raw.record_id, field: 'record_id', code: 'MISSING_REQUIRED_FIELD' });
          continue;
        }
        recordIds.add(raw.record_id);
        const mapped = mapFeishuTaskRecord(raw, {
          groups, members, now: startedAt, recordUrl: this.recordUrl(raw.record_id),
        });
        issues.push(...mapped.issues);
        if (!mapped.task) continue;
        if (taskIds.has(mapped.task.id)) {
          issues.push({ recordId: raw.record_id, field: 'TeamHubID', code: 'MISSING_REQUIRED_FIELD' });
          continue;
        }
        taskIds.add(mapped.task.id);
        if (mapped.task.feishu) {
          mapped.task.feishu.dependencyTaskIds = mapped.task.feishu.dependencyTaskIds
            .map((id) => recordToTaskId.get(id) ?? id);
        }
        const sourceModifiedMs = (raw as FeishuBitableRecord & { last_modified_time?: number }).last_modified_time;
        items.push({
          raw,
          task: mapped.task,
          contentHash: hashFeishuRecord(raw, mapped.task),
          sourceModifiedAt: typeof sourceModifiedMs === 'number' ? new Date(sourceModifiedMs).toISOString() : null,
        });
      }
      return this.mirror.commitSnapshot({
        fetched: records.length,
        seenRecordIds: new Set(records.map((record) => record.record_id)),
        items,
        issues,
        startedAt,
        finishedAt: this.clock.now(),
      });
    } catch (error) {
      const code = error instanceof FeishuApiError ? error.code : 'FEISHU_SYNC_FAILED';
      this.mirror.failSync(this.clock.now(), code);
      throw new FeishuApiError(code, `Feishu task sync failed (${code})`);
    }
  }
}
