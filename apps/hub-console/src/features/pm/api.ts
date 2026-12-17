import {
  GroupResponseSchema, GroupsResponseSchema, TasksResponseSchema,
  type CreateGroupRequest, type Group, type GroupResponse, type RenameGroupRequest,
  type TaskSourceInfo, type TaskWithMeta,
} from '@teamhub/hub-contracts';
import type { HttpContext } from '../../api/http';
import { fetchJson, postJson, sendJson } from '../../api/http';

export interface PmSegment {
  getTasks(query?: { q?: string; scope?: 'mine' | 'team' }): Promise<{
    tasks: TaskWithMeta[]; currentWeek?: string; today?: string; source: TaskSourceInfo;
  }>;
  getGroups(): Promise<{ groups: Group[]; assignableGroupIds: string[] }>;
  createGroup(req: CreateGroupRequest): Promise<GroupResponse>;
  renameGroup(id: string, req: RenameGroupRequest): Promise<GroupResponse>;
  deleteGroup(id: string): Promise<GroupResponse>;
}

export function createPmSegment(ctx: HttpContext): PmSegment {
  const { baseUrl, fetcher, writeToken } = ctx;
  return {
    async getTasks(query) {
      const params = new URLSearchParams();
      if (query?.q?.trim()) params.set('q', query.q.trim());
      if (query?.scope) params.set('scope', query.scope);
      const suffix = params.size ? `?${params}` : '';
      return fetchJson(`${baseUrl}/api/tasks${suffix}`, TasksResponseSchema, fetcher);
    },
    async getGroups() { return fetchJson(`${baseUrl}/api/groups`, GroupsResponseSchema, fetcher); },
    async createGroup(req) { return postJson(`${baseUrl}/api/groups`, req, GroupResponseSchema, fetcher, writeToken); },
    async renameGroup(id, req) { return sendJson('PUT', `${baseUrl}/api/groups/${encodeURIComponent(id)}`, req, GroupResponseSchema, fetcher, writeToken); },
    async deleteGroup(id) { return sendJson('DELETE', `${baseUrl}/api/groups/${encodeURIComponent(id)}`, undefined, GroupResponseSchema, fetcher, writeToken); },
  };
}
