import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ParsedInvoice } from '@teamhub/hub-contracts';
import { parseReimburseImportFile, type ImportFileParseResult } from '../../infrastructure/invoice-document-parser.js';
import type { FeishuBitableRecord } from '../../modules/integrations/public.js';

export interface FeishuReimburseRecord extends FeishuBitableRecord {}
export interface FeishuReimburseAttachment {
  file_token: string;
  name?: string;
  size?: number;
}
export interface FeishuReimburseRemote {
  listAllReimburseRecords(): Promise<FeishuReimburseRecord[]>;
  getReimburseRecord(recordId: string): Promise<FeishuReimburseRecord | undefined>;
  downloadMedia(fileToken: string): Promise<Buffer>;
  updateReimburseRecord(recordId: string, fields: Record<string, unknown>): Promise<void>;
}
export interface ReimburseOcrWorkerOptions {
  remote: FeishuReimburseRemote;
  tempParent?: string;
  now?: () => Date;
  parser?: (ext: string, content: Buffer) => Promise<ImportFileParseResult>;
  ai?: { extractInvoice(text: string): Promise<ParsedInvoice> };
  fingerprintFor?: (record: FeishuReimburseRecord) => string;
}
export type ReimburseMatchStatus = '已匹配' | '差异' | '待人工';

export function compareReimburseAmounts(declaredFen: number, invoiceFen: number | null): {
  status: ReimburseMatchStatus;
  differenceFen: number | null;
} {
  if (invoiceFen === null) return { status: '待人工', differenceFen: null };
  const differenceFen = invoiceFen - declaredFen;
  return { status: differenceFen === 0 ? '已匹配' : '差异', differenceFen };
}

function attachments(record: FeishuReimburseRecord): FeishuReimburseAttachment[] {
  const value = record.fields['发票附件'];
  return Array.isArray(value) ? value.filter((item): item is FeishuReimburseAttachment =>
    Boolean(item && typeof item.file_token === 'string')) : [];
}
function shouldProcess(record: FeishuReimburseRecord): boolean {
  return attachments(record).length > 0 && (record.fields['状态'] === '待识别'
    || (!record.fields['OCR提取时间'] && !record.fields['匹配状态']));
}
function defaultFingerprint(record: FeishuReimburseRecord): string {
  const attachment = attachments(record)[0];
  return createHash('sha256').update(JSON.stringify({
    recordId: record.record_id, fileToken: attachment?.file_token, size: attachment?.size,
    declared: record.fields['金额(申报)'], parser: 'invoice-v1',
  })).digest('hex');
}
function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const known = ['INVOICE_PARSE_FAILED', 'AI_NOT_CONFIGURED', 'AI_INVALID_RESPONSE', 'AI_CONNECTION_FAILED'];
  if (known.includes(message)) return message;
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && /^FEISHU_[A-Z_]+$/.test(code)) return code;
  if (message === 'UNSUPPORTED_INVOICE_TYPE' || message === 'MULTIPLE_INVOICES_UNSUPPORTED') return message;
  return 'INVOICE_PARSE_FAILED';
}
function declaredFen(record: FeishuReimburseRecord): number {
  const value = Number(record.fields['金额(申报)'] ?? 0);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : 0;
}
function itemsText(items: ParsedInvoice['items']): string {
  return items.map((item) => `${item.name} × ${item.quantity}：${(item.amountFen / 100).toFixed(2)} 元`).join('\n');
}

/** Pull → temporary attachment → parser/optional AI → compare → write back. Never touches the legacy ledger. */
export async function runFeishuReimburseOcrOnce(options: ReimburseOcrWorkerOptions): Promise<{
  scanned: number; processed: number; succeeded: number; failed: number; skipped: number;
}> {
  const remote = options.remote;
  const parser = options.parser ?? parseReimburseImportFile;
  const now = options.now ?? (() => new Date());
  const fingerprintFor = options.fingerprintFor ?? defaultFingerprint;
  const records = await remote.listAllReimburseRecords();
  const result = { scanned: records.length, processed: 0, succeeded: 0, failed: 0, skipped: 0 };
  for (const candidate of records) {
    if (!shouldProcess(candidate)) continue;
    const fingerprint = fingerprintFor(candidate);
    if (candidate.fields['OCR指纹'] === fingerprint && candidate.fields['匹配状态']) { result.skipped += 1; continue; }
    result.processed += 1;
    let tempDir: string | undefined;
    try {
      const files = attachments(candidate);
      if (files.length !== 1) throw new Error('MULTIPLE_INVOICES_UNSUPPORTED');
      const ext = path.extname(files[0].name ?? '').toLowerCase();
      if (!['.xml', '.ofd', '.pdf', '.png', '.jpg', '.jpeg'].includes(ext)) throw new Error('UNSUPPORTED_INVOICE_TYPE');
      tempDir = fs.mkdtempSync(path.join(options.tempParent ?? os.tmpdir(), 'teamhub-invoice-'));
      const bytes = await remote.downloadMedia(files[0].file_token);
      const tempFile = path.join(tempDir, `invoice${ext}`);
      fs.writeFileSync(tempFile, bytes, { mode: 0o600 });
      const parsedFile = await parser(ext, fs.readFileSync(tempFile));
      let parsed: ParsedInvoice | null = parsedFile.parsed;
      if ((!parsed || !parsed.invoiceNo || parsed.totalAmountFen === null) && options.ai && parsedFile.text.trim()) {
        parsed = await options.ai.extractInvoice(parsedFile.text);
      }
      if (!parsed) throw new Error('INVOICE_PARSE_FAILED');
      const match = compareReimburseAmounts(declaredFen(candidate), parsed.totalAmountFen);
      const fields: Record<string, unknown> = {
        发票号: parsed.invoiceNo,
        开票日期: parsed.invoiceDate ? Date.parse(`${parsed.invoiceDate}T00:00:00.000Z`) : null,
        销售方: parsed.seller ?? '',
        价税合计: parsed.totalAmountFen === null ? null : parsed.totalAmountFen / 100,
        票面明细: itemsText(parsed.items),
        差异: match.differenceFen === null ? null : match.differenceFen / 100,
        匹配状态: match.status,
        状态: match.status === '待人工' ? '待识别' : '待审',
        OCR提取时间: now().toISOString(), OCR指纹: fingerprint, OCR错误: '',
      };
      const current = await remote.getReimburseRecord(candidate.record_id);
      if (!current || fingerprintFor(current) !== fingerprint) { result.skipped += 1; result.processed -= 1; continue; }
      await remote.updateReimburseRecord(candidate.record_id, fields);
      result.succeeded += 1;
    } catch (error) {
      const current = await remote.getReimburseRecord(candidate.record_id);
      if (!current || fingerprintFor(current) !== fingerprint) { result.skipped += 1; result.processed -= 1; continue; }
      await remote.updateReimburseRecord(candidate.record_id, {
        匹配状态: '待人工', 状态: '待识别', OCR提取时间: now().toISOString(),
        OCR指纹: fingerprint, OCR错误: safeError(error),
      });
      result.failed += 1;
    } finally {
      if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
  return result;
}
