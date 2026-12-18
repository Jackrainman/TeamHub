import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compareReimburseAmounts, runFeishuReimburseOcrOnce, type FeishuReimburseRecord } from '../src/application/workflows/feishu-reimburse-worker.js';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'teamhub-ocr-test-'));
  roots.push(root);
  return root;
}
const XML = `<Invoice><EIid>12345678901234567890</EIid><IssueTime>2026-12-01</IssueTime><SellerName>测试销售方</SellerName><TotalTax-includedAmount>100.00</TotalTax-includedAmount><Item><ItemName>*办公用品*打印纸</ItemName><Quantity>1</Quantity><UnPrice>100.00</UnPrice><Amount>100.00</Amount><ComTaxAm>0.00</ComTaxAm></Item></Invoice>`;
function record(patch: Partial<FeishuReimburseRecord> = {}): FeishuReimburseRecord {
  const { fields, ...rest } = patch;
  return { record_id: 'rec-invoice-1', fields: {
    事由: '采购', '金额(申报)': 100, 状态: '待识别',
    发票附件: [{ file_token: 'file-invoice-1', name: 'invoice.xml', size: XML.length }],
    ...fields,
  }, ...rest };
}
function remoteFor(records: FeishuReimburseRecord[]) {
  const writes: { recordId: string; fields: Record<string, unknown> }[] = [];
  return { writes,
    async listAllReimburseRecords() { return records; },
    async getReimburseRecord(recordId: string) { return records.find((record) => record.record_id === recordId); },
    async downloadMedia() { return Buffer.from(XML); },
    async updateReimburseRecord(recordId: string, fields: Record<string, unknown>) { writes.push({ recordId, fields }); },
  };
}

describe('Feishu reimbursement OCR worker', () => {
  it('compares declared and invoice amounts in integer fen', () => {
    expect(compareReimburseAmounts(10_000, 10_000)).toEqual({ status: '已匹配', differenceFen: 0 });
    expect(compareReimburseAmounts(9_000, 10_000)).toEqual({ status: '差异', differenceFen: 1_000 });
    expect(compareReimburseAmounts(10_000, null)).toEqual({ status: '待人工', differenceFen: null });
  });

  it('parses a Feishu attachment and writes only OCR/matching fields', async () => {
    const remote = remoteFor([record()]);
    const tempParent = tempRoot();
    const result = await runFeishuReimburseOcrOnce({ remote, tempParent, now: () => new Date('2026-12-18T01:02:03.000Z') });
    expect(result).toMatchObject({ processed: 1, succeeded: 1, failed: 0 });
    expect(remote.writes).toHaveLength(1);
    expect(remote.writes[0].fields).toMatchObject({
      发票号: '12345678901234567890', 销售方: '测试销售方', 价税合计: 100,
      差异: 0, 匹配状态: '已匹配', 状态: '待审', OCR提取时间: '2026-12-18T01:02:03.000Z', OCR错误: '',
    });
    expect(remote.writes[0].fields['票面明细']).toContain('打印纸');
    expect(remote.writes[0].fields).not.toHaveProperty('金额(申报)');
    expect(fs.readdirSync(tempParent)).toEqual([]);
  });

  it('writes a visible difference and preserves failures for manual review', async () => {
    const different = remoteFor([record({ fields: { '金额(申报)': 90 } })]);
    await runFeishuReimburseOcrOnce({ remote: different, tempParent: tempRoot() });
    expect(different.writes[0].fields).toMatchObject({ 差异: 10, 匹配状态: '差异', 状态: '待审' });

    const failedRecord = record({ record_id: 'rec-broken' });
    const failed = remoteFor([failedRecord]);
    const result = await runFeishuReimburseOcrOnce({ remote: failed, tempParent: tempRoot(),
      parser: async () => { throw new Error('sensitive parser detail'); } });
    expect(result).toMatchObject({ processed: 1, succeeded: 0, failed: 1 });
    expect(failed.writes[0].fields).toMatchObject({ 匹配状态: '待人工', 状态: '待识别', OCR错误: 'INVOICE_PARSE_FAILED' });
    expect(JSON.stringify(failed.writes[0])).not.toContain('sensitive parser detail');
  });

  it('uses the optional AI JSON extractor when deterministic fields are incomplete', async () => {
    const remote = remoteFor([record()]);
    const texts: string[] = [];
    const result = await runFeishuReimburseOcrOnce({
      remote, tempParent: tempRoot(),
      parser: async () => ({ role: 'unknown', amountFen: null, confidence: null, parsed: null, text: 'raw invoice text', candidates: { seller: [], purchaserName: [], invoiceNo: [], invoiceDate: [], amounts: [] } }),
      ai: { extractInvoice: async (text) => {
        texts.push(text);
        return { invoiceNo: '12345678901234567890', invoiceType: 'other', invoiceDate: '2026-12-01', seller: 'AI 销售方',
          purchaserName: null, purchaserTaxNo: null, recognitionSource: 'ocr', totalAmountFen: 10_000, items: [] };
      } },
    });
    expect(result.succeeded).toBe(1);
    expect(texts).toEqual(['raw invoice text']);
    expect(remote.writes[0].fields).toMatchObject({ 销售方: 'AI 销售方', 价税合计: 100, 匹配状态: '已匹配' });
  });

  it('skips an unchanged fingerprint on replay', async () => {
    const replayed = record({ fields: { OCR指纹: 'unchanged', 匹配状态: '已匹配' } });
    const remote = remoteFor([replayed]);
    const result = await runFeishuReimburseOcrOnce({ remote, tempParent: tempRoot(), fingerprintFor: () => 'unchanged' });
    expect(result).toMatchObject({ processed: 0, skipped: 1 });
    expect(remote.writes).toEqual([]);
  });
});
