import FormData from 'form-data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReimburseEntrySchema } from '@teamhub/hub-contracts';
import { createTestHub, login, type TestHub } from './support/build-test-hub-server.js';

let hub: TestHub | undefined;
afterEach(async () => { if (hub) await hub.close(); hub = undefined; });

function uploadForm() {
  const form = new FormData();
  form.append('files', Buffer.from('invoice text'), 'invoice.xml');
  return form;
}

describe('AI reimbursement grouping', () => {
  it('exposes AI availability without exposing the shared key', async () => {
    hub = createTestHub();
    const owner = await login(hub.app, 'owner');
    const before = await hub.app.inject({ method: 'GET', url: '/api/reimburse/imports', headers: { cookie: owner } });
    expect(before.json().aiGroupingConfigured).toBe(false);
    const admin = await login(hub.app, 'admin');
    await hub.app.inject({ method: 'PUT', url: '/api/system/ai-settings', headers: { cookie: admin },
      payload: { baseUrl: 'http://127.0.0.1:3001', model: 'model-a', apiKey: 'availability-secret' } });
    const after = await hub.app.inject({ method: 'GET', url: '/api/reimburse/imports', headers: { cookie: owner } });
    expect(after.json().aiGroupingConfigured).toBe(true);
    expect(after.body).not.toContain('availability-secret');
  });

  it('rejects the dedicated AI import before storing files when the shared AI is not configured', async () => {
    hub = createTestHub();
    const cookie = await login(hub.app, 'owner');
    const form = uploadForm();
    const response = await hub.app.inject({
      method: 'POST', url: '/api/reimburse/imports/ai-group',
      headers: { cookie, ...form.getHeaders() }, payload: form.getBuffer(),
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'AI_NOT_CONFIGURED', detail: expect.stringContaining('设置') });
    expect(hub.database.db.rowCount('reimburse_import_jobs')).toBe(0);
  });

  it('extracts incomplete invoice fields through the shared AI and produces a review pair', async () => {
    const prompts: string[] = [];
    hub = createTestHub(undefined, { aiFetcher: async (input, init) => {
      const url = String(input);
      if (url.endsWith('/v1/models')) return Response.json({ data: [{ id: 'invoice-model' }] });
      expect(url).toBe('http://127.0.0.1:3001/v1/chat/completions');
      const payload = JSON.parse(String(init?.body));
      prompts.push(payload.messages[1].content);
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        invoiceNo: '12345678901234567890', invoiceType: 'vatSpecial', invoiceDate: '2026-11-20',
        seller: 'AI 销售方', totalAmountFen: 2450,
        items: [{ name: 'AI 识别物料', quantity: 1, amountFen: 2450 }],
      }) } }] });
    } });
    const admin = await login(hub.app, 'admin');
    const configured = await hub.app.inject({ method: 'PUT', url: '/api/system/ai-settings', headers: { cookie: admin },
      payload: { baseUrl: 'http://127.0.0.1:3001', model: 'invoice-model', apiKey: 'shared-ai-test-key' } });
    expect(configured.statusCode).toBe(200);
    const cookie = await login(hub.app, 'owner');
    const form = new FormData();
    form.append('files', Buffer.from('<Invoice><SellerName>不完整票面</SellerName></Invoice>'), 'invoice.xml');
    form.append('files', Buffer.from('支付成功\n交易金额：￥24.50\n交易时间：2026-11-20 12:00:00'), 'payment.xml');
    const uploaded = await hub.app.inject({ method: 'POST', url: '/api/reimburse/imports/ai-group',
      headers: { cookie, ...form.getHeaders() }, payload: form.getBuffer() });
    expect(uploaded.statusCode, uploaded.body).toBe(202);
    expect(uploaded.json().job.groupingMode).toBe('ai');
    const id = uploaded.json().job.id as string;
    let job: any;
    await vi.waitFor(async () => {
      const response = await hub!.app.inject({ method: 'GET', url: `/api/reimburse/imports/${id}`, headers: { cookie } });
      job = response.json().job;
      expect(job.status).toBe('ready');
    });
    expect(prompts).toEqual(['<Invoice><SellerName>不完整票面</SellerName></Invoice>']);
    expect(job.pairs).toHaveLength(1);
    expect(job.pairs[0]).toMatchObject({ status: 'matched', amountFen: 2450 });
    expect(job.pairs[0].draft).toMatchObject({
      invoiceNo: '12345678901234567890', invoiceType: 'vatSpecial', seller: 'AI 销售方',
      totalAmountFen: 2450, actualItemName: 'AI 识别物料',
    });
  });
});

describe('Feishu reimbursement confirmation', () => {
  it('removes the legacy local ledger write route', async () => {
    hub = createTestHub();
    const cookie = await login(hub.app, 'owner');
    const response = await hub.app.inject({ method: 'POST', url: '/api/reimburse/entries', headers: { cookie }, payload: {
      kind: 'expense', expenseType: 'other', summary: '不应落入本地主账', recognitionSource: 'manual',
      totalAmountFen: 100, items: [], materials: { invoice: false, paymentShot: false, inspection: false },
    } });
    expect(response.statusCode).toBe(404);
    expect(hub.database.db.rowCount('reimburse_entries')).toBe(0);
  });

  it('does not search the archived local reimbursement ledger', async () => {
    hub = createTestHub();
    const cookie = await login(hub.app, 'owner');
    hub.database.db.insertRow('reimburse_entries', 'archived-entry', ReimburseEntrySchema.parse({
      id: 'archived-entry', memberId: 'member-v1-1', batchId: null, kind: 'expense', expenseType: 'other',
      summary: '旧本地归档条目', recognitionSource: 'manual', invoiceNo: null, invoiceDate: null, seller: null,
      purchaserName: null, purchaserTaxNo: null, totalAmountFen: 100, items: [], actualItemName: null,
      materials: { invoice: false, paymentShot: false, inspection: false }, note: null,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    const response = await hub.app.inject({ method: 'GET', url: '/api/search?q=旧本地归档', headers: { cookie } });
    expect(response.statusCode).toBe(200);
    expect(response.json().results).toEqual([]);
  });

  it('keeps the pair after an attachment update failure and retries the same record without local ledger writes', async () => {
    const created: Record<string, unknown>[] = [];
    const updates: { recordId: string; fields: Record<string, unknown> }[] = [];
    const uploads: string[] = [];
    const reads: string[] = [];
    let failFirstUpdate = true;
    let remoteFields: Record<string, unknown> = {};
    const remote = {
      async createReimburseRecord(fields: Record<string, unknown>) { created.push(fields); remoteFields = { ...fields }; return 'rec-thin-shell-1'; },
      async updateReimburseRecord(recordId: string, fields: Record<string, unknown>) {
        if (failFirstUpdate) { failFirstUpdate = false; throw new Error('remote attachment update failed'); }
        updates.push({ recordId, fields });
        remoteFields = { ...fields };
      },
      async getReimburseRecord(recordId: string) {
        reads.push(recordId);
        return { record_id: recordId, fields: remoteFields };
      },
      async uploadReimburseAttachment(file: { name: string; content: Buffer }) {
        uploads.push(file.name);
        return `token-${file.name}`;
      },
    };
    hub = createTestHub(undefined, { reimburseRemote: remote });
    const cookie = await login(hub.app, 'owner');
    const form = new FormData();
    form.append('files', Buffer.from('<Invoice><EIid>12345678901234567890</EIid><IssueTime>2026-11-20</IssueTime><SellerName>测试商店</SellerName><TotalTax-includedAmount>24.50</TotalTax-includedAmount><Item><ItemName>测试物料</ItemName><Quantity>1</Quantity><Amount>24.50</Amount></Item></Invoice>'), 'invoice.xml');
    form.append('files', Buffer.from('支付成功\n交易金额：￥24.50'), 'payment.xml');
    const uploaded = await hub.app.inject({ method: 'POST', url: '/api/reimburse/imports',
      headers: { cookie, ...form.getHeaders() }, payload: form.getBuffer() });
    const id = uploaded.json().job.id as string;
    let job: any;
    await vi.waitFor(async () => {
      job = (await hub!.app.inject({ method: 'GET', url: `/api/reimburse/imports/${id}`, headers: { cookie } })).json().job;
      expect(job.status).toBe('ready');
    });
    const request = { items: [{ pairId: job.pairs[0].id, draft: job.pairs[0].draft,
      clientRequestId: crypto.randomUUID(), batchId: null }] };

    const failed = await hub.app.inject({ method: 'POST', url: `/api/reimburse/imports/${id}/confirm`, headers: { cookie }, payload: request });
    expect(failed.statusCode).toBe(502);
    expect(failed.json().code).toBe('FEISHU_REIMBURSE_WRITE_FAILED');
    const afterFailure = (await hub.app.inject({ method: 'GET', url: `/api/reimburse/imports/${id}`, headers: { cookie } })).json().job;
    expect(afterFailure.pairs[0]).toMatchObject({
      status: 'matched', confirmedEntryId: null, feishuRecordId: 'rec-thin-shell-1',
      confirmError: 'FEISHU_REIMBURSE_WRITE_FAILED',
    });
    expect(Object.keys(afterFailure.pairs[0].attachmentTokens)).toHaveLength(2);
    expect(hub.database.db.rowCount('reimburse_entries')).toBe(0);

    const retryRequest = { items: [{ ...request.items[0], clientRequestId: crypto.randomUUID() }] };
    const confirmed = await hub.app.inject({ method: 'POST', url: `/api/reimburse/imports/${id}/confirm`, headers: { cookie }, payload: retryRequest });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.json().job.pairs[0]).toMatchObject({ status: 'confirmed', confirmedEntryId: 'rec-thin-shell-1', confirmError: null });
    expect(created).toHaveLength(1);
    expect(uploads).toHaveLength(2);
    expect(created[0]).toMatchObject({
      事由: '测试物料', '金额(申报)': 24.5, 支出类型: '采购', 实际物资名称: '测试物料',
      发票类型: '其他', 发票号: '12345678901234567890', 销售方: '测试商店', 价税合计: 24.5,
      提交人: 'owner', 状态: '待审', 差异: 0, 匹配状态: '已匹配',
    });
    expect(updates).toHaveLength(1);
    expect(reads).toEqual(['rec-thin-shell-1']);
    expect(updates[0].fields['发票附件']).toEqual([{ file_token: expect.stringMatching(/^token-/) }]);
    expect(updates[0].fields['付款截图']).toEqual([{ file_token: expect.stringMatching(/^token-/) }]);

    const replay = await hub.app.inject({ method: 'POST', url: `/api/reimburse/imports/${id}/confirm`, headers: { cookie }, payload: retryRequest });
    expect(replay.statusCode).toBe(200);
    expect(created).toHaveLength(1);
    expect(hub.database.db.rowCount('reimburse_entries')).toBe(0);
  });
});
