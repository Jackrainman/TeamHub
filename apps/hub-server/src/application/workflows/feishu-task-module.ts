import type { IdentityMode } from '@teamhub/hub-contracts';
import type { Clock } from '../../clock.js';
import { RealClock } from '../../clock.js';
import type { SqliteDatabase } from '../../store/sqlite-db.js';
import { createTasksModule, type TaskDirectoryPort, type TasksModule } from '../../modules/tasks/public.js';
import {
  FeishuBitableSource, loadFeishuPublicConfig,
  type FeishuTaskRecordReader,
} from '../../modules/integrations/public.js';

export interface FeishuTaskAssemblyOptions {
  db: SqliteDatabase;
  directory: TaskDirectoryPort;
  clock?: Clock;
  remote?: FeishuTaskRecordReader;
}

export function createFeishuTaskSource(options: FeishuTaskAssemblyOptions): FeishuBitableSource {
  return new FeishuBitableSource({
    db: options.db,
    directory: options.directory,
    clock: options.clock ?? new RealClock(),
    remote: options.remote,
    ...loadFeishuPublicConfig(),
  });
}

export function createFeishuTasksModule(options: FeishuTaskAssemblyOptions & { identityMode: IdentityMode }): TasksModule {
  const clock = options.clock ?? new RealClock();
  return createTasksModule({
    source: createFeishuTaskSource({ ...options, clock }),
    clock,
    directory: options.directory,
    identityMode: options.identityMode,
  });
}
