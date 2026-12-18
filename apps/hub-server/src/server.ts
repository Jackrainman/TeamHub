import Fastify, { type FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import type { SessionIdentity } from '@teamhub/hub-contracts';
import { SessionManager } from './identity/session-store.js';
import { SqliteSessionStore } from './identity/sqlite-session-store.js';
import { RealClock } from './clock.js';
import type { Clock } from './clock.js';
import { tryServeStaticConsole } from './static-console.js';
import { SESSION_TTL_MS, buildSessionCookie, readSessionCookie } from './http/helpers.js';
import { registerWriteGate } from './middleware/write-gate.js';
import { registerAuthGate } from './middleware/auth-gate.js';
import { fail } from './lib/fail.js';
import type { V1Database } from './store/v1-database.js';
import { SqliteApplicationUnitOfWork } from './infrastructure/sqlite-application-unit-of-work.js';
import { createSystemModule, AiClient, SqliteAiSettingsRepository } from './modules/system/index.js';
import { createReimburseModule, type ReimburseFeishuRemote } from './modules/reimburse/index.js';
import { FeishuBitableClient, FeishuClient, loadFeishuCredentials } from './modules/integrations/index.js';
import { createSearchModule } from './modules/search/index.js';
import { createFeishuTasksModule } from './application/workflows/feishu-task-module.js';
import { registerFeishuAuthRoutes, type FeishuAuthOptions } from './identity/feishu-oauth.js';

declare module 'fastify' {
  interface FastifyRequest { identity: SessionIdentity | null }
}
export interface BuildHubServerOptions {
  database: V1Database;
  consoleDistDir?: string;
  clock?: Clock;
  writeToken?: string;
  writeRateLimit?: { max: number; windowMs: number };
  trustProxy?: boolean | string;
  cookieSecure?: boolean;
  setupControl?: { now?: () => Date; exit?: (code: number) => void; restartDelayMs?: number };
  feishuAuth?: FeishuAuthOptions;
  ai?: { fetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response> };
  reimburse?: { remote?: ReimburseFeishuRemote };
}
export function buildHubServer(options: BuildHubServerOptions): FastifyInstance {
  const settings = options.database.getSettings();
  if (!settings) throw new Error('database is not initialized');
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: options.trustProxy ?? false });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    void fail(reply, status === 500 ? 'INTERNAL' : 'VALIDATION_FAILED', { status, detail: error.message || 'internal error' });
  });
  const clock = options.clock ?? new RealClock();
  const db = options.database.db;
  const unitOfWork = new SqliteApplicationUnitOfWork(db, clock);
  const sessions = settings.identityMode === 'identity'
    ? new SessionManager(new SqliteSessionStore(db), SESSION_TTL_MS) : null;

  const system = createSystemModule(db);
  const tasks = createFeishuTasksModule({
    db, clock, directory: system.publicApi, identityMode: settings.identityMode,
  });
  const aiSettings = new SqliteAiSettingsRepository(db);
  const aiClient = new AiClient(options.ai?.fetcher);
  const reimburseAi = {
    isConfigured: () => {
      const settings = aiSettings.get();
      return Boolean(settings.apiKey && settings.model);
    },
    extractInvoice: (text: string) => aiClient.extractInvoice(aiSettings.get(), text),
  };
  let lazyFeishuReimburse: ReimburseFeishuRemote | undefined;
  const defaultReimburseRemote = (): ReimburseFeishuRemote => {
    if (!lazyFeishuReimburse) {
      const config = loadFeishuCredentials();
      lazyFeishuReimburse = new FeishuBitableClient(
        new FeishuClient({ appId: config.appId, appSecret: config.appSecret }),
        config.appToken, config.reimburseTableId,
      );
    }
    return lazyFeishuReimburse!;
  };
  const reimburseRemote: ReimburseFeishuRemote = options.reimburse?.remote ?? {
    createReimburseRecord: (fields) => defaultReimburseRemote().createReimburseRecord(fields),
    updateReimburseRecord: (recordId, fields) => defaultReimburseRemote().updateReimburseRecord(recordId, fields),
    getReimburseRecord: (recordId) => defaultReimburseRemote().getReimburseRecord(recordId),
    uploadReimburseAttachment: (file) => defaultReimburseRemote().uploadReimburseAttachment(file),
  };
  const reimburse = createReimburseModule({
    db, clock, admin: system.publicApi, unitOfWork, identityMode: settings.identityMode,
    ai: reimburseAi, remote: reimburseRemote,
  });
  const search = createSearchModule({
    tasks: tasks.publicApi,
    members: system.publicApi,
  });

  app.decorateRequest('identity', null);
  if (sessions) {
    app.addHook('onRequest', async (request, reply) => {
      const token = readSessionCookie(request);
      request.identity = token ? sessions.resolve(token) : null;
      if (token && request.identity && sessions.touch(token)) {
        void reply.header('set-cookie', buildSessionCookie(token, { secure: options.cookieSecure }));
      }
    });
  }
  registerAuthGate(app, { identityMode: settings.identityMode });
  registerWriteGate(app, {
    writeToken: options.writeToken,
    rateLimit: options.writeRateLimit ?? { max: 120, windowMs: 60_000 },
    identityMode: settings.identityMode,
  });
  void app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
  system.registerRoutes(app, {
    settings,
    tasks: tasks.publicApi,
    identityMode: settings.identityMode,
    sessions,
    trustProxy: options.trustProxy ?? false,
    cookieSecure: options.cookieSecure,
    aiFetcher: options.ai?.fetcher,
    setupControl: options.setupControl ? { database: options.database, ...options.setupControl } : undefined,
  });
  if (sessions && options.feishuAuth) {
    registerFeishuAuthRoutes(app, {
      options: options.feishuAuth, sessions, db, cookieSecure: options.cookieSecure,
    });
  }
  tasks.registerRoutes(app);
  reimburse.registerRoutes(app);
  search.registerRoutes(app);
  app.setNotFoundHandler(async (request, reply) => {
    if (await tryServeStaticConsole(request, reply, options.consoleDistDir)) return;
    return fail(reply, 'NOT_FOUND', { status: 404, detail: 'Not found' });
  });
  return app;
}
