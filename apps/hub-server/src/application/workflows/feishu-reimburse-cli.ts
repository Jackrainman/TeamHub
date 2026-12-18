import {
  FeishuBitableClient, FeishuClient, loadFeishuCredentials,
} from '../../modules/integrations/public.js';
import { AiClient, SqliteAiSettingsRepository } from '../../modules/system/public.js';
import { openV1Database } from '../../store/v1-database.js';
import { runFeishuReimburseOcrOnce } from './feishu-reimburse-worker.js';

export async function runFeishuReimburseOcrCli(dbFile: string): Promise<void> {
  const config = loadFeishuCredentials();
  const auth = new FeishuClient({ appId: config.appId, appSecret: config.appSecret });
  const remote = new FeishuBitableClient(auth, config.appToken, config.reimburseTableId);
  const database = openV1Database(dbFile);
  try {
    const settings = new SqliteAiSettingsRepository(database.db).get();
    const aiClient = new AiClient();
    const result = await runFeishuReimburseOcrOnce({
      remote,
      ai: settings.apiKey && settings.model ? { extractInvoice: (text) => aiClient.extractInvoice(settings, text) } : undefined,
    });
    console.log(`Feishu reimbursement OCR: scanned=${result.scanned} processed=${result.processed} succeeded=${result.succeeded} failed=${result.failed} skipped=${result.skipped}`);
  } finally { database.close(); }
}
