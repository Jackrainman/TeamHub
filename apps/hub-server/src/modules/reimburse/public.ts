import type { FastifyInstance } from 'fastify';
import type { IdentityMode } from '@teamhub/hub-contracts';
import type { ApplicationUnitOfWork } from '../../application/unit-of-work.js';
import type { Clock } from '../../clock.js';
import type { SqliteDatabase } from '../../store/sqlite-db.js';
import { LocalEvidenceFileStorage } from './evidence-file-storage.js';
import { ReimburseImportService, type ReimburseAiPort } from './import-service.js';
export type { ReimburseFeishuRemote } from './feishu-confirm.js';
import { LocalReimburseImportStorage } from './import-file-storage.js';
import { SqliteReimburseImportRepository } from './import-sqlite-repository.js';
import { registerReimburseImportRoutes } from './import-routes.js';
import { registerReimburseShellRoutes } from './shell-routes.js';
import { ReimburseService } from './service.js';
import { SqliteReimburseRepository } from './sqlite-repository.js';

/** 报销模块消费的管理员工具；由 system.publicApi 在组合根注入。 */
export interface ReimburseAdminPort {
  isSuperAdmin(memberId: string): Promise<boolean>;
  displayNames?(): Promise<Record<string, string>>;
}

export interface ReimburseModule {
  registerRoutes(app: FastifyInstance): void;
}

export interface CreateReimburseModuleOptions {
  db: SqliteDatabase;
  clock: Clock;
  admin: ReimburseAdminPort;
  unitOfWork: ApplicationUnitOfWork;
  identityMode: IdentityMode;
  ai?: ReimburseAiPort;
  remote?: import('./feishu-confirm.js').ReimburseFeishuRemote;
}

export function createReimburseModule(options: CreateReimburseModuleOptions): ReimburseModule {
  const repository = SqliteReimburseRepository.fromSharedDb(options.db, options.clock);
  const evidenceStorage = new LocalEvidenceFileStorage();
  const service = new ReimburseService(
    repository,
    options.admin,
    options.unitOfWork,
    options.identityMode,
    evidenceStorage,
  );
  const importService = new ReimburseImportService(
    SqliteReimburseImportRepository.fromSharedDb(options.db), repository,
    new LocalReimburseImportStorage(() => evidenceStorage.dir()),
    options.admin, options.clock, options.ai, options.remote,
  );
  return {
    registerRoutes(app) {
      registerReimburseShellRoutes(app, service);
      registerReimburseImportRoutes(app, importService);
    },
  };
}
