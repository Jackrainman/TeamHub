import type { FastifyInstance } from 'fastify';
import { MemberPublicSchema } from '@teamhub/hub-contracts';
import type { AppSettings, Group, IdentityMode, Member, MemberPublic, TaskStatus } from '@teamhub/hub-contracts';
import { isSuperAdmin } from '../../authz.js';
import type { SessionManager } from '../../identity/session-store.js';
import type { SqliteDatabase } from '../../store/sqlite-db.js';
import type { V1Database } from '../../store/v1-database.js';
import { SqliteSettingsRepository } from './sqlite-repository.js';
import { registerSystemRoutes } from './routes.js';
import { registerAiSettingsRoutes } from './ai-routes.js';
import { SqliteAiSettingsRepository } from './ai-settings-repository.js';

export interface SystemTaskExportRow {
  id: string;
  title: string;
  groupId: string;
  status: TaskStatus;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  rawSummary: string;
}

/** system 消费的任务读取能力；由 tasks.publicApi 在组合根注入。 */
export interface SystemTasksPort {
  hasTasksInGroup(groupId: string): boolean;
  listForExport(): SystemTaskExportRow[];
}

export type MemberSearchRow = Pick<Member, 'id' | 'displayName' | 'groupId'>;

export interface SystemPublicApi {
  listMembers(): MemberPublic[];
  listGroups(): Group[];
  listForSearch(): MemberSearchRow[];
  isSuperAdmin(memberId: string): Promise<boolean>;
  canConfigureAi(memberId: string): Promise<boolean>;
  displayNames(): Promise<Record<string, string>>;
}

export interface SystemModuleRouteOptions {
  settings: AppSettings;
  tasks: SystemTasksPort;
  identityMode: IdentityMode;
  sessions: SessionManager | null;
  trustProxy: boolean | string;
  cookieSecure?: boolean;
  aiFetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  setupControl?: {
    database: V1Database;
    now?: () => Date;
    exit?: (code: number) => void;
    restartDelayMs?: number;
  };
}

export interface SystemModule {
  publicApi: SystemPublicApi;
  registerRoutes(app: FastifyInstance, options: SystemModuleRouteOptions): void;
}

export function createSystemModule(db: SqliteDatabase): SystemModule {
  const repository = new SqliteSettingsRepository(db);
  const publicApi: SystemPublicApi = {
    listMembers: () => repository.listMembers().map((member) => MemberPublicSchema.parse(member)),
    listGroups: () => repository.listGroups(),
    listForSearch: () => repository.listMembers().map((member) => ({
      id: member.id,
      displayName: member.displayName,
      groupId: member.groupId,
    })),
    isSuperAdmin: async (memberId) => isSuperAdmin(repository.listMembers(), memberId),
    canConfigureAi: async (memberId) => repository.listMembers().some((member) =>
      member.id === memberId && (member.projectManager === true || member.role === 'groupAdmin')),
    displayNames: async () => Object.fromEntries(
      repository.listMembers().map((member) => [member.id, member.displayName]),
    ),
  };
  return {
    publicApi,
    registerRoutes(app, options) {
      registerSystemRoutes(app, { repository, ...options });
      registerAiSettingsRoutes(app, {
        repository: new SqliteAiSettingsRepository(db), system: publicApi,
        identityMode: options.identityMode, fetcher: options.aiFetcher,
      });
    },
  };
}
export { AiClient } from './ai-client.js';
export { SqliteAiSettingsRepository, maskAiApiKey } from './ai-settings-repository.js';
export type { AiSettingsRecord } from './ai-settings-repository.js';
