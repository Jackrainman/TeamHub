import { loadFeishuCredentials } from '../modules/integrations/public.js';
import type { FeishuAuthOptions } from './feishu-oauth.js';

export function loadFeishuAuthOptions(env: NodeJS.ProcessEnv = process.env): FeishuAuthOptions {
  const credentials = loadFeishuCredentials(env);
  const publicUrl = env.TEAMHUB_PUBLIC_URL?.replace(/\/$/, '');
  const redirectUri = env.FEISHU_OAUTH_REDIRECT_URI
    ?? (publicUrl ? `${publicUrl}/api/auth/feishu/callback` : 'http://127.0.0.1:4180/api/auth/feishu/callback');
  return {
    appId: credentials.appId,
    appSecret: credentials.appSecret,
    redirectUri,
    tenantKey: env.FEISHU_TENANT_KEY || undefined,
    adminOpenIds: (env.FEISHU_ADMIN_OPEN_IDS ?? '').split(',').map((value) => value.trim()).filter(Boolean),
  };
}
