import { AppSettingsSchema, type AppSettings, type SetupInitRequest } from '@teamhub/hub-contracts';
import { SqliteDatabase } from './sqlite-db.js';

export const V1_SCHEMA_VERSION = 4;
const LEGACY_ENTITY_TABLES = [
  'app_settings', 'groups', 'members', 'tasks', 'reimburse_entries', 'reimburse_batches',
  'reimburse_payouts', 'reimburse_evidence_downloads', 'reimburse_import_jobs',
] as const;
const FEISHU_CACHE_TABLES = ['feishu_task_mirror', 'feishu_task_sync_state', 'feishu_task_sync_issues'] as const;
const FEISHU_AUTH_TABLES = ['feishu_identity', 'feishu_auth_state'] as const;
const AI_TABLES = ['ai_settings'] as const;
const ENTITY_TABLES = [...LEGACY_ENTITY_TABLES, ...FEISHU_CACHE_TABLES, ...FEISHU_AUTH_TABLES, ...AI_TABLES] as const;
const BUSINESS_TABLES = LEGACY_ENTITY_TABLES.filter((table) => table !== 'app_settings');

export class V1Database {
  private constructor(readonly db: SqliteDatabase) {}

  static open(filePath: string): V1Database {
    const db = SqliteDatabase.open(filePath);
    const version = db.readUserVersion();
    if (![0, 1, 2, 3, V1_SCHEMA_VERSION].includes(version)) {
      const actual = version;
      db.close();
      throw new Error(`unsupported database schema ${actual}; expected v1/v2/v3/v4`);
    }
    try {
      db.tx(() => {
        db.ensureMetaTable();
        db.ensureEntityTables(ENTITY_TABLES);
        db.ensureSingletonEntityTable('reimburse_profile', 'singleton');
        db.ensureSessionTable();
        // Switching to Feishu-only login revokes sessions issued by the retired PIN flow.
        if (version < 3) db.clearTable('sessions');
        db.setMeta('schema_kind', 'unified');
        db.setUserVersion(V1_SCHEMA_VERSION);
      });
    } catch (error) {
      db.close();
      throw error;
    }
    return new V1Database(db);
  }

  getSettings(): AppSettings | null {
    const row = this.db.getRow<unknown>('app_settings', 'singleton');
    return row ? AppSettingsSchema.parse(row) : null;
  }

  getDatabaseState(): 'empty' | 'unclaimed' | 'initialized' {
    if (this.getSettings()) return 'initialized';
    return BUSINESS_TABLES.some((table) => this.db.rowCount(table) > 0) ? 'unclaimed' : 'empty';
  }

  initialize(input: SetupInitRequest, now: Date): AppSettings {
    if (this.getDatabaseState() !== 'empty') throw new Error('database is not empty');
    const settings: AppSettings = {
      schemaVersion: 1, dataMode: input.dataMode, identityMode: input.identityMode,
      initializedAt: now.toISOString(), updatedAt: now.toISOString(),
    };
    this.db.tx(() => this.db.insertRow('app_settings', 'singleton', settings));
    return settings;
  }

  updateIdentityMode(identityMode: AppSettings['identityMode'], now: Date): AppSettings {
    const current = this.getSettings();
    if (!current) throw new Error('settings missing');
    const next = { ...current, identityMode, updatedAt: now.toISOString() };
    this.db.tx(() => this.db.updateRow('app_settings', 'singleton', next));
    return next;
  }

  graduateToReal(now: Date): AppSettings {
    const current = this.getSettings();
    if (!current || current.dataMode !== 'demo') throw new Error('not a demo database');
    const next = { ...current, dataMode: 'real' as const, updatedAt: now.toISOString() };
    this.db.tx(() => {
      for (const table of BUSINESS_TABLES) this.db.clearTable(table);
      for (const table of FEISHU_CACHE_TABLES) this.db.clearTable(table);
      this.db.clearTable('ai_settings');
      this.db.clearTable('sessions');
      this.db.updateRow('app_settings', 'singleton', next);
    });
    return next;
  }

  close(): void { this.db.close(); }
}

export function openV1Database(filePath: string): V1Database {
  return V1Database.open(filePath);
}
