import type { TaskSyncStats } from '@teamhub/hub-contracts';
import { RealClock } from '../../clock.js';
import { createSystemModule } from '../../modules/system/public.js';
import { openV1Database } from '../../store/v1-database.js';
import {
  FeishuBitableClient, FeishuClient, FeishuBitableSource, loadFeishuCredentials,
} from '../../modules/integrations/public.js';

export async function runFeishuTaskSyncOnce(dbFile: string): Promise<TaskSyncStats> {
  const database = openV1Database(dbFile);
  try {
    if (database.getDatabaseState() !== 'initialized') throw new Error('database is not initialized');
    const config = loadFeishuCredentials();
    const auth = new FeishuClient({ appId: config.appId, appSecret: config.appSecret });
    const remote = new FeishuBitableClient(auth, config.appToken, config.tableId);
    const source = new FeishuBitableSource({
      db: database.db,
      directory: createSystemModule(database.db).publicApi,
      clock: new RealClock(),
      appToken: config.appToken,
      tableId: config.tableId,
      tenantOrigin: config.tenantOrigin,
      remote,
    });
    return await source.syncTasks();
  } finally {
    database.close();
  }
}
