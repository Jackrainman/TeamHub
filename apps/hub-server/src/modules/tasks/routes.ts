import type { FastifyInstance, FastifyReply } from 'fastify';
import { TasksQuerySchema, TasksResponseSchema } from '@teamhub/hub-contracts';
import { parseQuery, sessionActor } from '../../http/helpers.js';
import { fail } from '../../lib/fail.js';
import type { TasksService } from './service.js';

export interface TaskRouteDeps {
  service: TasksService;
}

function readOnly(reply: FastifyReply): FastifyReply {
  return fail(reply, 'TASK_SOURCE_READONLY', {
    status: 403,
    detail: '任务已迁移至飞书，请在飞书中编辑',
  });
}

export function registerTaskRoutes(app: FastifyInstance, deps: TaskRouteDeps): void {
  const { service } = deps;
  app.get('/api/tasks', async (request, reply) => {
    const query = parseQuery(TasksQuerySchema, request, reply);
    if (!query) return;
    const actor = request.identity ? sessionActor(request.identity) : undefined;
    return TasksResponseSchema.parse({
      tasks: service.listTasks(query, actor),
      currentWeek: service.currentWeek(),
      today: service.today(),
      source: service.sourceInfo(),
    });
  });

  const writes: readonly string[] = [
    '/api/tasks',
    '/api/weeks/:weekKey/tasks',
    '/api/tasks/:taskId/edit',
    '/api/tasks/:taskId/schedule',
    '/api/tasks/:taskId/weeks',
    '/api/tasks/:taskId/claim',
    '/api/tasks/:taskId/status',
    '/api/tasks/:taskId/complete',
    '/api/tasks/:taskId/review',
  ];
  for (const url of writes) app.post(url, async (_request, reply) => readOnly(reply));
}
