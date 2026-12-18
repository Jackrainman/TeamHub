import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface FeishuPublicConfig {
  appToken: string;
  tableId: string;
  reimburseTableId: string;
  tenantOrigin: string;
}

export function loadFeishuPublicConfig(env: NodeJS.ProcessEnv = process.env): FeishuPublicConfig {
  return {
    appToken: env.FEISHU_BASE_APP_TOKEN ?? 'HtUjbLyuea1EOnsaV3FcqtIonGg',
    tableId: env.FEISHU_TASK_TABLE_ID ?? 'tblfutjbhk8JNOnI',
    reimburseTableId: env.FEISHU_REIMBURSE_TABLE_ID ?? 'tblvDbu8dzbJsInn',
    tenantOrigin: env.FEISHU_TENANT_ORIGIN ?? 'https://rcnv8g1rd5nr.feishu.cn',
  };
}

function readCredentialFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const values: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const raw = match[2];
    values[match[1]] = raw.startsWith('"') && raw.endsWith('"') || raw.startsWith("'") && raw.endsWith("'")
      ? raw.slice(1, -1) : raw;
  }
  return values;
}

export function loadFeishuCredentials(env: NodeJS.ProcessEnv = process.env): { appId: string; appSecret: string } & FeishuPublicConfig {
  const fileValues = env.FEISHU_APP_ID && env.FEISHU_APP_SECRET ? {} : readCredentialFile(
    env.FEISHU_CREDENTIALS_FILE ?? path.join(os.homedir(), '.config', 'teamhub', 'feishu.env'),
  );
  const appId = env.FEISHU_APP_ID ?? fileValues.FEISHU_APP_ID;
  const appSecret = env.FEISHU_APP_SECRET ?? fileValues.FEISHU_APP_SECRET;
  if (!appId || !appSecret) throw new Error('FEISHU_APP_ID/FEISHU_APP_SECRET are required');
  return { appId, appSecret, ...loadFeishuPublicConfig({ ...fileValues, ...env }) };
}
