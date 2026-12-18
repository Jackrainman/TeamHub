import { describe, expect, it, vi } from 'vitest';
import { FeishuBitableClient, FeishuClient } from '../src/modules/integrations/public.js';

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('Feishu read client', () => {
  it('caches tenant tokens and refreshes exactly once after a 401', async () => {
    const fetcher = vi.fn<Parameters<Fetcher>, ReturnType<Fetcher>>();
    let tokenSequence = 0;
    fetcher.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/v3/tenant_access_token/internal')) {
        tokenSequence += 1;
        return json({ code: 0, tenant_access_token: `tenant-${tokenSequence}`, expire: 7200 });
      }
      const authorization = new Headers(init?.headers).get('authorization');
      if (authorization === 'Bearer tenant-1') return json({ code: 99991663, msg: 'expired' }, 401);
      return json({ code: 0, data: { ok: true } });
    });
    const client = new FeishuClient({ appId: 'test-app', appSecret: 'test-secret', fetcher });
    expect(await client.getJson('/bitable/v1/example')).toEqual({ ok: true });
    expect(tokenSequence).toBe(2);
    expect(fetcher).toHaveBeenCalledTimes(4);
    await client.getJson('/bitable/v1/example');
    expect(tokenSequence).toBe(2);
  });

  it('reads every Bitable page before returning records', async () => {
    const fetcher = vi.fn<Parameters<Fetcher>, ReturnType<Fetcher>>();
    const visited: string[] = [];
    fetcher.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/v3/')) return json({ code: 0, tenant_access_token: 'tenant', expire: 7200 });
      visited.push(url);
      if (!url.includes('page_token=next-page')) {
        return json({ code: 0, data: { items: [{ record_id: 'rec-1', fields: {} }], has_more: true, page_token: 'next-page' } });
      }
      return json({ code: 0, data: { items: [{ record_id: 'rec-2', fields: {} }], has_more: false } });
    });
    const auth = new FeishuClient({ appId: 'test-app', appSecret: 'test-secret', fetcher });
    const bitable = new FeishuBitableClient(auth, 'base-token', 'table-id');
    const records = await bitable.listAllTaskRecords();
    expect(records.map(record => record.record_id)).toEqual(['rec-1', 'rec-2']);
    expect(visited).toHaveLength(2);
    expect(visited[1]).toContain('page_token=next-page');
  });

  it('accepts an empty Bitable page with a null items property', async () => {
    const fetcher: Fetcher = async (input) => String(input).includes('/auth/v3/')
      ? json({ code: 0, tenant_access_token: 'tenant', expire: 7200 })
      : json({ code: 0, data: { items: null, has_more: false } });
    const auth = new FeishuClient({ appId: 'test-app', appSecret: 'test-secret', fetcher });
    expect(await new FeishuBitableClient(auth, 'base-token', 'table-id').listAllReimburseRecords()).toEqual([]);
  });

  it('does not put credentials or remote response bodies in errors', async () => {
    const secret = 'never-print-this-secret';
    const fetcher = vi.fn<Parameters<Fetcher>, ReturnType<Fetcher>>().mockResolvedValue(json({ code: 999, msg: `bad ${secret}` }, 500));
    const client = new FeishuClient({ appId: 'test-app', appSecret: secret, fetcher, maxAttempts: 1 });
    await expect(client.getJson('/bitable/v1/example')).rejects.toThrow('HTTP 500');
    const error = await client.getJson('/bitable/v1/example').catch((reason: unknown) => reason);
    expect(String(error)).not.toContain(secret);
  });

  it('uploads a Bitable attachment with its byte size and creates a record', async () => {
    const calls: { url: string; form?: FormData; payload?: any }[] = [];
    const fetcher: Fetcher = async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/v3/')) return json({ code: 0, tenant_access_token: 'tenant', expire: 7200 });
      if (url.endsWith('/drive/v1/medias/upload_all')) {
        const form = init?.body as FormData;
        calls.push({ url, form });
        return json({ code: 0, data: { file_token: 'attachment-token' } });
      }
      const payload = JSON.parse(String(init?.body));
      calls.push({ url, payload });
      return json({ code: 0, data: { record: { record_id: 'rec-created', fields: payload.fields } } });
    };
    const bitable = new FeishuBitableClient(new FeishuClient({ appId: 'test-app', appSecret: 'test-secret', fetcher }), 'base-token', 'table-id');
    const token = await bitable.uploadReimburseAttachment({ name: 'invoice.xml', content: Buffer.from('<Invoice />') });
    const recordId = await bitable.createReimburseRecord({ 事由: '采购', 发票附件: [{ file_token: token }] });
    expect(recordId).toBe('rec-created');
    expect(calls[0].form?.get('parent_type')).toBe('bitable_file');
    expect(calls[0].form?.get('parent_node')).toBe('base-token');
    expect(calls[0].form?.get('size')).toBe(String(Buffer.byteLength('<Invoice />')));
    expect(await (calls[0].form?.get('file') as Blob).text()).toBe('<Invoice />');
    expect(calls[1]).toMatchObject({
      url: 'https://open.feishu.cn/open-apis/bitable/v1/apps/base-token/tables/table-id/records',
      payload: { fields: { 事由: '采购', 发票附件: [{ file_token: 'attachment-token' }] } },
    });
  });
});
