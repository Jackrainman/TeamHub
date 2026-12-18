import {
  extractReimburseImportCandidates,
  type ParsedInvoice,
} from '@teamhub/hub-contracts';
import type { ImportFileParseResult } from './invoice-document-parser.js';

export interface InvoiceAiExtractor {
  extractInvoice(text: string): Promise<ParsedInvoice>;
}

function completeEnough(invoice: ParsedInvoice | null): boolean {
  return Boolean(invoice?.invoiceNo && invoice.totalAmountFen !== null);
}

/**
 * 确定性解析结果优先，AI 只补空缺；AI 入口可强制调用，但不会覆盖已可靠抽出的票面字段。
 * worker 与 TeamHub 核对作业共用此合并规则，避免两条入口产出不同字段。
 */
export async function enrichInvoiceWithAi(
  parsedFile: ImportFileParseResult,
  ai: InvoiceAiExtractor | undefined,
  force = false,
): Promise<ImportFileParseResult> {
  if (!ai || !parsedFile.text.trim() || (!force && completeEnough(parsedFile.parsed))) return parsedFile;
  const extracted = await ai.extractInvoice(parsedFile.text);
  const previous = parsedFile.parsed;
  const hasInvoiceEvidence = Boolean(extracted.invoiceNo || extracted.seller
    || extracted.totalAmountFen !== null || extracted.items.length > 0);
  if (!previous && !hasInvoiceEvidence) return parsedFile;
  const parsed: ParsedInvoice = previous ? {
    ...extracted,
    invoiceNo: previous.invoiceNo || extracted.invoiceNo,
    invoiceType: previous.invoiceType === 'unknown' ? extracted.invoiceType : previous.invoiceType,
    invoiceDate: previous.invoiceDate ?? extracted.invoiceDate,
    seller: previous.seller ?? extracted.seller,
    purchaserName: previous.purchaserName ?? extracted.purchaserName,
    purchaserTaxNo: previous.purchaserTaxNo ?? extracted.purchaserTaxNo,
    recognitionSource: previous.recognitionSource,
    totalAmountFen: previous.totalAmountFen ?? extracted.totalAmountFen,
    items: previous.items.length > 0 ? previous.items : extracted.items,
  } : extracted;
  return {
    ...parsedFile,
    role: 'invoice',
    amountFen: parsed.totalAmountFen,
    parsed,
    candidates: extractReimburseImportCandidates(parsedFile.text, parsed),
  };
}
