import type { FastifyInstance } from 'fastify';
import type { Member, Task } from '@teamhub/hub-contracts';
import { registerSearchRoutes } from './routes.js';

export type SearchTaskRow = Pick<Task, 'id' | 'title' | 'rawSummary'>;
export type SearchMemberRow = Pick<Member, 'id' | 'displayName' | 'groupId'>;

export interface SearchModuleOptions {
  tasks: { listForSearch(): SearchTaskRow[] };
  members: { listForSearch(): SearchMemberRow[] };
}

export interface SearchModule {
  registerRoutes(app: FastifyInstance): void;
}

/** search 只组合飞书任务镜像与名册；飞书报销台账不复制为本地搜索索引。 */
export function createSearchModule(options: SearchModuleOptions): SearchModule {
  return {
    registerRoutes(app) {
      registerSearchRoutes(app, {
        tasks: () => options.tasks.listForSearch(),
        members: () => options.members.listForSearch(),
      });
    },
  };
}
