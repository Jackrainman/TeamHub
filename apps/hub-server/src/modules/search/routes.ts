import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseQuery } from '../../http/helpers.js';
import type { SearchMemberRow, SearchTaskRow } from './public.js';

const QuerySchema = z.object({ q: z.string().trim().min(1).max(100) });
export interface SearchPorts {
  tasks(): SearchTaskRow[];
  members(): SearchMemberRow[];
}
export function registerSearchRoutes(app: FastifyInstance, ports: SearchPorts): void {
  app.get('/api/search', async (request, reply) => {
    const query = parseQuery(QuerySchema, request, reply);
    if (!query) return;
    const needle = query.q.toLowerCase();
    const match = (value: string | null) => value?.toLowerCase().includes(needle) ?? false;
    const results = [
      ...ports.tasks().filter((task) => match(task.title) || match(task.rawSummary)).slice(0, 12).map((task) => ({
        type: 'task', id: task.id, title: task.title, snippet: task.rawSummary,
      })),
      ...ports.members().filter((member) => match(member.displayName)).slice(0, 8).map((member) => ({
        type: 'member', id: member.id, title: member.displayName, snippet: member.groupId,
      })),
    ].slice(0, 30);
    return { results };
  });
}
