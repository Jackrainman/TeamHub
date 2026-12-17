import { TaskWithMetaSchema, type TaskSourceInfo, type TaskSyncStats, type TaskWithMeta } from '@teamhub/hub-contracts';
import type { SqliteDatabase } from '../../store/sqlite-db.js';
import type { FeishuBitableRecord, FeishuTaskIssue } from './task-mapper.js';

export interface FeishuTaskMirrorRow {
  recordId: string;
  taskId: string;
  contentHash: string;
  rawPayload: FeishuBitableRecord;
  normalizedPayload: TaskWithMeta;
  sourceModifiedAt: string | null;
  firstSeenAt: string;
  lastChangedAt: string;
  lastSeenAt: string;
  syncedAt: string;
  tombstonedAt: string | null;
}

interface SyncState {
  status: TaskSourceInfo['status'];
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  issueCount: number;
  errorCode: string | null;
}

export interface MirrorSnapshotItem {
  raw: FeishuBitableRecord;
  task: TaskWithMeta;
  contentHash: string;
  sourceModifiedAt: string | null;
}

export interface MirrorSnapshot {
  fetched: number;
  seenRecordIds: ReadonlySet<string>;
  items: readonly MirrorSnapshotItem[];
  issues: readonly FeishuTaskIssue[];
  startedAt: Date;
  finishedAt: Date;
}

export class SqliteTaskMirrorRepository {
  constructor(private readonly db: SqliteDatabase) {}

  listRows(): FeishuTaskMirrorRow[] {
    return this.db.allRows<FeishuTaskMirrorRow>('feishu_task_mirror');
  }

  listTasks(): TaskWithMeta[] {
    return this.listRows().filter((row) => !row.tombstonedAt)
      .map((row) => TaskWithMetaSchema.parse(row.normalizedPayload));
  }

  getTask(taskId: string): TaskWithMeta | undefined {
    return this.listTasks().find((task) => task.id === taskId);
  }

  getSourceInfo(now: Date, staleAfterMs = 120_000): TaskSourceInfo {
    const state = this.db.getRow<SyncState>('feishu_task_sync_state', 'singleton') ?? {
      status: 'never', lastAttemptAt: null, lastSuccessAt: null, issueCount: 0, errorCode: null,
    };
    const lastSuccessMs = state.lastSuccessAt ? Date.parse(state.lastSuccessAt) : null;
    return {
      kind: 'feishu-bitable', label: '飞书',
      lastAttemptAt: state.lastAttemptAt,
      lastSuccessAt: state.lastSuccessAt,
      status: state.status,
      recordCount: this.listTasks().length,
      issueCount: state.issueCount,
      stale: lastSuccessMs === null || now.getTime() - lastSuccessMs > staleAfterMs,
    };
  }

  beginSync(startedAt: Date): void {
    this.db.tx(() => {
      const previous = this.db.getRow<SyncState>('feishu_task_sync_state', 'singleton');
      const next: SyncState = {
        status: 'running',
        lastAttemptAt: startedAt.toISOString(),
        lastSuccessAt: previous?.lastSuccessAt ?? null,
        issueCount: previous?.issueCount ?? 0,
        errorCode: null,
      };
      if (previous) this.db.updateRow('feishu_task_sync_state', 'singleton', next);
      else this.db.insertRow('feishu_task_sync_state', 'singleton', next);
    });
  }

  failSync(finishedAt: Date, errorCode: string): void {
    this.db.tx(() => {
      const previous = this.db.getRow<SyncState>('feishu_task_sync_state', 'singleton');
      const next: SyncState = {
        status: 'failed',
        lastAttemptAt: previous?.lastAttemptAt ?? finishedAt.toISOString(),
        lastSuccessAt: previous?.lastSuccessAt ?? null,
        issueCount: previous?.issueCount ?? 0,
        errorCode,
      };
      if (previous) this.db.updateRow('feishu_task_sync_state', 'singleton', next);
      else this.db.insertRow('feishu_task_sync_state', 'singleton', next);
    });
  }

  commitSnapshot(snapshot: MirrorSnapshot): TaskSyncStats {
    return this.db.tx(() => {
      const existingRows = this.listRows();
      const existing = new Map(existingRows.map((row) => [row.recordId, row]));
      const syncedAt = snapshot.finishedAt.toISOString();
      let upserted = 0;
      let unchanged = 0;
      let tombstoned = 0;
      const incomingIds = new Set<string>();

      for (const item of snapshot.items) {
        const recordId = item.task.feishu?.recordId;
        if (!recordId || incomingIds.has(recordId)) continue;
        incomingIds.add(recordId);
        const previous = existing.get(recordId);
        const changed = !previous || previous.contentHash !== item.contentHash || previous.tombstonedAt !== null;
        const firstSeenAt = previous?.firstSeenAt ?? snapshot.startedAt.toISOString();
        const lastChangedAt = changed ? syncedAt : previous.lastChangedAt;
        const normalizedPayload = TaskWithMetaSchema.parse({
          ...item.task,
          createdAt: previous?.normalizedPayload.createdAt ?? firstSeenAt,
          updatedAt: changed ? syncedAt : previous.normalizedPayload.updatedAt,
        });
        const row: FeishuTaskMirrorRow = {
          recordId,
          taskId: item.task.id,
          contentHash: item.contentHash,
          rawPayload: item.raw,
          normalizedPayload,
          sourceModifiedAt: item.sourceModifiedAt,
          firstSeenAt,
          lastChangedAt,
          lastSeenAt: syncedAt,
          syncedAt,
          tombstonedAt: null,
        };
        if (previous) this.db.updateRow('feishu_task_mirror', recordId, row);
        else this.db.insertRow('feishu_task_mirror', recordId, row);
        if (changed) upserted += 1;
        else unchanged += 1;
      }

      for (const row of existingRows) {
        if (row.tombstonedAt || snapshot.seenRecordIds.has(row.recordId) || incomingIds.has(row.recordId)) continue;
        this.db.updateRow('feishu_task_mirror', row.recordId, {
          ...row, syncedAt, tombstonedAt: syncedAt,
        });
        tombstoned += 1;
      }

      this.db.clearTable('feishu_task_sync_issues');
      snapshot.issues.forEach((issue, index) => {
        this.db.insertRow('feishu_task_sync_issues', `${syncedAt}:${issue.recordId}:${index}`, issue);
      });
      const previous = this.db.getRow<SyncState>('feishu_task_sync_state', 'singleton');
      const state: SyncState = {
        status: snapshot.issues.length ? 'degraded' : 'success',
        lastAttemptAt: snapshot.startedAt.toISOString(),
        lastSuccessAt: syncedAt,
        issueCount: snapshot.issues.length,
        errorCode: null,
      };
      if (previous) this.db.updateRow('feishu_task_sync_state', 'singleton', state);
      else this.db.insertRow('feishu_task_sync_state', 'singleton', state);
      return {
        status: state.status as 'success' | 'degraded',
        fetched: snapshot.fetched,
        upserted,
        unchanged,
        tombstoned,
        issues: snapshot.issues.length,
        durationMs: Math.max(0, snapshot.finishedAt.getTime() - snapshot.startedAt.getTime()),
      };
    });
  }
}
