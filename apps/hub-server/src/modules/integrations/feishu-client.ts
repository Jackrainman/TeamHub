import type { FeishuBitableRecord } from './task-mapper.js';

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

interface FeishuClientOptions {
  appId: string;
  appSecret: string;
  baseUrl?: string;
  fetcher?: Fetcher;
  now?: () => number;
  timeoutMs?: number;
  maxAttempts?: number;
  sleep?: (milliseconds: number) => Promise<void>;
}

interface FeishuEnvelope {
  code?: number;
  msg?: string;
  data?: unknown;
  tenant_access_token?: string;
  expire?: number;
}

export class FeishuApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'FeishuApiError';
  }
}

async function envelope(response: Response): Promise<FeishuEnvelope> {
  try {
    return await response.json() as FeishuEnvelope;
  } catch {
    throw new FeishuApiError('FEISHU_INVALID_RESPONSE', `Feishu returned invalid JSON (HTTP ${response.status})`);
  }
}

export class FeishuClient {
  private readonly baseUrl: string;
  private readonly fetcher: Fetcher;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private tokenFlight: Promise<string> | null = null;

  constructor(private readonly options: FeishuClientOptions) {
    this.baseUrl = options.baseUrl ?? 'https://open.feishu.cn/open-apis';
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  }

  private async fetchTenantToken(): Promise<string> {
    const response = await this.fetcher(`${this.baseUrl}/auth/v3/tenant_access_token/internal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ app_id: this.options.appId, app_secret: this.options.appSecret }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const body = await envelope(response);
    if (!response.ok || body.code !== 0 || !body.tenant_access_token) {
      throw new FeishuApiError('FEISHU_AUTH_FAILED', `Feishu tenant token request failed (HTTP ${response.status}, code ${body.code ?? 'unknown'})`);
    }
    this.token = body.tenant_access_token;
    const expiresIn = Math.max(30, (body.expire ?? 7200) - 300);
    this.tokenExpiresAt = this.now() + expiresIn * 1000;
    return this.token;
  }

  private async tenantToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.token && this.now() < this.tokenExpiresAt) return this.token;
    if (this.tokenFlight) return this.tokenFlight;
    this.tokenFlight = this.fetchTenantToken().finally(() => { this.tokenFlight = null; });
    return this.tokenFlight;
  }

  async getJson<T>(path: string): Promise<T> {
    return this.requestJson<T>(path, { method: 'GET' }, 'FEISHU_READ_FAILED');
  }

  async postJson<T>(path: string, payload: unknown): Promise<T> {
    return this.requestJson<T>(path, { method: 'POST', body: JSON.stringify(payload) }, 'FEISHU_WRITE_FAILED');
  }

  async putJson<T>(path: string, payload: unknown): Promise<T> {
    return this.requestJson<T>(path, { method: 'PUT', body: JSON.stringify(payload) }, 'FEISHU_WRITE_FAILED');
  }

  async patchJson<T>(path: string, payload: unknown): Promise<T> {
    return this.requestJson<T>(path, { method: 'PATCH', body: JSON.stringify(payload) }, 'FEISHU_WRITE_FAILED');
  }

  private async requestJson<T>(path: string, init: RequestInit, failureCode: string): Promise<T> {
    let unauthorizedRetried = false;
    let forceRefresh = false;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const token = await this.tenantToken(forceRefresh);
      forceRefresh = false;
      let response: Response;
      try {
        response = await this.fetcher(`${this.baseUrl}${path}`, {
          ...init,
          headers: { 'content-type': 'application/json; charset=utf-8', ...init.headers, authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch {
        if (attempt < this.maxAttempts) {
          await this.sleep(100 * attempt);
          continue;
        }
        throw new FeishuApiError('FEISHU_NETWORK_ERROR', 'Feishu network request failed');
      }
      const body = await envelope(response);
      const tokenRejected = response.status === 401 || body.code === 99991661 || body.code === 99991663;
      if (tokenRejected && !unauthorizedRetried) {
        unauthorizedRetried = true;
        forceRefresh = true;
        attempt -= 1;
        continue;
      }
      if (response.ok && (body.code === undefined || body.code === 0)) return body.data as T;
      if ((response.status === 429 || response.status >= 500) && attempt < this.maxAttempts) {
        await this.sleep(100 * attempt);
        continue;
      }
      throw new FeishuApiError(failureCode, `Feishu request failed (HTTP ${response.status}, code ${body.code ?? 'unknown'})`);
    }
    throw new FeishuApiError(failureCode, 'Feishu request failed');
  }

  async uploadMedia(appToken: string, file: { name: string; content: Buffer }): Promise<string> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await this.tenantToken(attempt === 1);
      const form = new FormData();
      form.append('file_name', file.name);
      form.append('parent_type', 'bitable_file');
      form.append('parent_node', appToken);
      form.append('size', String(file.content.length));
      form.append('file', new Blob([new Uint8Array(file.content)]), file.name);
      let response: Response;
      try {
        response = await this.fetcher(`${this.baseUrl}/drive/v1/medias/upload_all`, {
          method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch { throw new FeishuApiError('FEISHU_UPLOAD_FAILED', 'Feishu attachment upload failed'); }
      const body = await envelope(response);
      if ((response.status === 401 || body.code === 99991661 || body.code === 99991663) && attempt === 0) continue;
      const fileToken = (body.data as { file_token?: unknown } | undefined)?.file_token;
      if (response.ok && body.code === 0 && typeof fileToken === 'string' && fileToken) return fileToken;
      throw new FeishuApiError('FEISHU_UPLOAD_FAILED', `Feishu attachment upload failed (HTTP ${response.status}, code ${body.code ?? 'unknown'})`);
    }
    throw new FeishuApiError('FEISHU_UPLOAD_FAILED', 'Feishu attachment upload failed');
  }

  async downloadMedia(fileToken: string, maxBytes = 20 * 1024 * 1024): Promise<Buffer> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await this.tenantToken(attempt === 1);
      let response: Response;
      try {
        response = await this.fetcher(`${this.baseUrl}/drive/v1/medias/${encodeURIComponent(fileToken)}/download`, {
          headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch { throw new FeishuApiError('FEISHU_DOWNLOAD_FAILED', 'Feishu attachment download failed'); }
      if ((response.status === 401 || response.status === 403) && attempt === 0) continue;
      if (!response.ok) throw new FeishuApiError('FEISHU_DOWNLOAD_FAILED', `Feishu attachment download failed (HTTP ${response.status})`);
      const length = Number(response.headers.get('content-length') ?? 0);
      if (length > maxBytes) throw new FeishuApiError('FEISHU_ATTACHMENT_TOO_LARGE', 'Feishu attachment exceeds the size limit');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > maxBytes) throw new FeishuApiError('FEISHU_ATTACHMENT_TOO_LARGE', 'Feishu attachment exceeds the size limit');
      return bytes;
    }
    throw new FeishuApiError('FEISHU_DOWNLOAD_FAILED', 'Feishu attachment download failed');
  }
}

interface BitableRecordPage {
  items?: FeishuBitableRecord[] | null;
  has_more?: boolean;
  page_token?: string;
}

export class FeishuBitableClient {
  constructor(
    private readonly client: FeishuClient,
    private readonly appToken: string,
    private readonly tableId: string,
  ) {}

  async listAllRecords(): Promise<FeishuBitableRecord[]> {
    const records: FeishuBitableRecord[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ page_size: '100' });
      if (pageToken) query.set('page_token', pageToken);
      const path = `/bitable/v1/apps/${encodeURIComponent(this.appToken)}/tables/${encodeURIComponent(this.tableId)}/records?${query}`;
      const page = await this.client.getJson<BitableRecordPage>(path);
      if (!page || (!Array.isArray(page.items) && !(page.items == null && page.has_more === false))) {
        throw new FeishuApiError('FEISHU_INVALID_PAGE', 'Feishu Bitable page has no record list');
      }
      records.push(...(page.items ?? []));
      pageToken = page.has_more ? page.page_token : undefined;
      if (page.has_more && !pageToken) {
        throw new FeishuApiError('FEISHU_INVALID_PAGE', 'Feishu Bitable page is missing its next page token');
      }
    } while (pageToken);
    return records;
  }

  async listAllTaskRecords(): Promise<FeishuBitableRecord[]> { return this.listAllRecords(); }
  async listAllReimburseRecords(): Promise<FeishuBitableRecord[]> { return this.listAllRecords(); }
  async createReimburseRecord(fields: Record<string, unknown>): Promise<string> {
    const body = await this.client.postJson<{ record?: FeishuBitableRecord }>(this.recordsPath(), { fields });
    const recordId = body.record?.record_id;
    if (!recordId) throw new FeishuApiError('FEISHU_INVALID_RESPONSE', 'Feishu create record response has no record_id');
    return recordId;
  }
  async getReimburseRecord(recordId: string): Promise<FeishuBitableRecord> {
    const body = await this.client.getJson<{ record: FeishuBitableRecord }>(this.recordPath(recordId));
    if (!body.record?.record_id) throw new FeishuApiError('FEISHU_INVALID_RESPONSE', 'Feishu record response is invalid');
    return body.record;
  }
  async updateReimburseRecord(recordId: string, fields: Record<string, unknown>): Promise<void> {
    await this.client.putJson(this.recordPath(recordId), { fields });
  }
  async downloadMedia(fileToken: string): Promise<Buffer> { return this.client.downloadMedia(fileToken); }
  async uploadReimburseAttachment(file: { name: string; content: Buffer }): Promise<string> {
    return this.client.uploadMedia(this.appToken, file);
  }
  private recordsPath(): string {
    return `/bitable/v1/apps/${encodeURIComponent(this.appToken)}/tables/${encodeURIComponent(this.tableId)}/records`;
  }
  private recordPath(recordId: string): string {
    return `${this.recordsPath()}/${encodeURIComponent(recordId)}`;
  }
}
