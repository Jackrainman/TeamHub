import type { SqliteDatabase } from '../../store/sqlite-db.js';

export interface AiSettingsRecord {
  baseUrl: string;
  model: string;
  apiKey?: string;
  updatedAt: string | null;
}
export const DEFAULT_AI_SETTINGS: AiSettingsRecord = {
  baseUrl: 'http://127.0.0.1:3001', model: '', updatedAt: null,
};
export function maskAiApiKey(apiKey?: string): string {
  if (!apiKey) return '';
  if (apiKey.length <= 4) return '••••';
  return `${apiKey.slice(0, 2)}••••${apiKey.slice(-2)}`;
}

/** The only read path that may expose the full key is the server-side AI client/worker. */
export class SqliteAiSettingsRepository {
  constructor(private readonly db: SqliteDatabase) {}
  get(): AiSettingsRecord {
    return this.db.getRow<AiSettingsRecord>('ai_settings', 'singleton') ?? { ...DEFAULT_AI_SETTINGS };
  }
  save(input: { baseUrl: string; model: string; apiKey?: string }): AiSettingsRecord {
    const current = this.get();
    const next: AiSettingsRecord = {
      baseUrl: input.baseUrl.replace(/\/$/, ''), model: input.model,
      updatedAt: new Date().toISOString(),
      ...(input.apiKey === undefined ? (current.apiKey ? { apiKey: current.apiKey } : {})
        : input.apiKey ? { apiKey: input.apiKey } : {}),
    };
    this.db.tx(() => {
      if (this.db.getRow('ai_settings', 'singleton')) this.db.updateRow('ai_settings', 'singleton', next);
      else this.db.insertRow('ai_settings', 'singleton', next);
    });
    return next;
  }
}
