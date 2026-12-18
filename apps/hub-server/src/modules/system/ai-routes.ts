import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AiConnectionTestResponseSchema, AiSettingsRequestSchema, AiSettingsResponseSchema,
} from '@teamhub/hub-contracts';
import type { IdentityMode } from '@teamhub/hub-contracts';
import { fail } from '../../lib/fail.js';
import { parseBody } from '../../http/helpers.js';
import { AiClient } from './ai-client.js';
import { maskAiApiKey, SqliteAiSettingsRepository } from './ai-settings-repository.js';
import type { SystemPublicApi } from './public.js';

export function registerAiSettingsRoutes(app: FastifyInstance, deps: {
  repository: SqliteAiSettingsRepository;
  system: SystemPublicApi;
  identityMode: IdentityMode;
  fetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
}): void {
  const client = new AiClient(deps.fetcher);
  const requireAdmin = async (request: FastifyRequest, reply: Parameters<typeof fail>[0]): Promise<boolean> => {
    if (deps.identityMode !== 'identity' || await deps.system.canConfigureAi(request.identity?.memberId ?? '')) return true;
    void fail(reply, 'FORBIDDEN', { status: 403, detail: '该操作需队长或组长权限' });
    return false;
  };
  const response = () => {
    const settings = deps.repository.get();
    return AiSettingsResponseSchema.parse({
      baseUrl: settings.baseUrl, model: settings.model, hasApiKey: Boolean(settings.apiKey),
      apiKey: maskAiApiKey(settings.apiKey), updatedAt: settings.updatedAt,
    });
  };
  app.get('/api/system/ai-settings', async (request, reply) => {
    if (!await requireAdmin(request, reply)) return;
    return response();
  });
  app.put('/api/system/ai-settings', async (request, reply) => {
    if (!await requireAdmin(request, reply)) return;
    const input = parseBody(AiSettingsRequestSchema, request, reply);
    if (!input) return;
    deps.repository.save(input);
    return response();
  });
  app.post('/api/system/ai-settings/test', async (request, reply) => {
    if (!await requireAdmin(request, reply)) return;
    try {
      const models = await client.listModels(deps.repository.get());
      return AiConnectionTestResponseSchema.parse({ ok: true as const, models });
    } catch {
      return fail(reply, 'AI_CONNECTION_FAILED', { status: 502, detail: '无法连接 AI 中转站或响应格式不正确' });
    }
  });
}
