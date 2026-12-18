import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  GetReimburseProfileResponseSchema,
  UpdateReimburseProfileRequestSchema,
  UpdateReimburseProfileResponseSchema,
} from '@teamhub/hub-contracts';
import { parseBody, sendApplicationError } from '../../http/helpers.js';
import type { ReimburseService } from './service.js';

async function present<T>(reply: FastifyReply, action: () => T | Promise<T>): Promise<T | FastifyReply> {
  try { return await action(); }
  catch (error) {
    if (sendApplicationError(error, reply)) return reply;
    throw error;
  }
}

/** 解析器仍需要购买方校验配置；本地条目、审批、打款、导出路由不再注册。 */
export function registerReimburseShellRoutes(app: FastifyInstance, service: ReimburseService): void {
  app.get('/api/reimburse/profile', async (_request, reply) =>
    present(reply, () => GetReimburseProfileResponseSchema.parse({ profile: service.getProfile() })),
  );
  app.put('/api/reimburse/profile', async (request, reply) => {
    const body = parseBody(UpdateReimburseProfileRequestSchema, request, reply);
    if (!body) return;
    return present(reply, async () => UpdateReimburseProfileResponseSchema.parse({
      profile: await service.updateProfile(body, request.identity),
    }));
  });
}
