import { runFeishuTaskSyncOnce } from './application/workflows/feishu-worker.js';
import { runFeishuReimburseOcrCli } from './application/workflows/feishu-reimburse-cli.js';

async function main(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== '--once=tasks' && mode !== '--once=reimburse') throw new Error('usage: worker.ts --once=tasks|--once=reimburse');
  const dbFile = process.env.TEAMHUB_DB_FILE;
  if (!dbFile) throw new Error('必须设置 TEAMHUB_DB_FILE（只指向开发/测试库）');
  if (mode === '--once=reimburse') { await runFeishuReimburseOcrCli(dbFile); return; }
  const stats = await runFeishuTaskSyncOnce(dbFile);
  console.log(JSON.stringify({ source: 'feishu-bitable', ...stats }));
}

main().catch((error: unknown) => {
  const code = error instanceof Error && 'code' in error ? String(error.code) : 'FEISHU_SYNC_FAILED';
  console.error(JSON.stringify({ source: 'feishu-bitable', status: 'failed', code }));
  process.exitCode = 1;
});
