import type {
  ActorRef,
  ConfirmReimburseImportRequest,
  ReimburseImportFile,
  ReimburseImportPair,
} from '@teamhub/hub-contracts';

export interface ReimburseFeishuRemote {
  createReimburseRecord(fields: Record<string, unknown>): Promise<string>;
  updateReimburseRecord(recordId: string, fields: Record<string, unknown>): Promise<void>;
  getReimburseRecord(recordId: string): Promise<{ record_id: string; fields: Record<string, unknown> }>;
  uploadReimburseAttachment(file: { name: string; content: Buffer }): Promise<string>;
}

type ConfirmItem = ConfirmReimburseImportRequest['items'][number];

const EXPENSE_LABEL = { purchase: '采购', taxi: '打车', ticket: '车票', other: '其他' } as const;

function itemsText(items: ConfirmItem['draft']['items']): string {
  return items.map((item) => `${item.name} × ${item.quantity}：${(item.amountFen / 100).toFixed(2)} 元`).join('\n');
}

export function feishuFieldsForImportConfirmation(
  jobId: string,
  pair: ReimburseImportPair,
  item: ConfirmItem,
  files: readonly ReimburseImportFile[],
  actor: ActorRef,
): Record<string, unknown> {
  const draft = item.draft;
  const invoice = files.find((file) => pair.invoiceFileIds.includes(file.id) && file.parsed)?.parsed ?? null;
  const invoiceFen = invoice?.totalAmountFen ?? null;
  const declaredFen = draft.totalAmountFen;
  const differenceFen = invoiceFen !== null && declaredFen !== null ? invoiceFen - declaredFen : null;
  const matchStatus = invoiceFen === null || declaredFen === null || pair.paymentFileIds.length === 0
    ? '待人工' : differenceFen === 0 ? '已匹配' : '差异';
  return {
    事由: draft.summary ?? draft.actualItemName ?? '',
    '金额(申报)': declaredFen === null ? null : declaredFen / 100,
    ...(draft.expenseType ? { 支出类型: EXPENSE_LABEL[draft.expenseType] } : {}),
    实际物资名称: draft.actualItemName ?? draft.items[0]?.name ?? '',
    发票类型: draft.invoiceType === 'vatOrdinary' ? '增值税普通发票'
      : draft.invoiceType === 'vatSpecial' ? '增值税专用发票' : '其他',
    发票号: draft.invoiceNo ?? '',
    开票日期: draft.invoiceDate ? Date.parse(`${draft.invoiceDate}T00:00:00.000Z`) : null,
    销售方: draft.seller ?? '',
    价税合计: invoiceFen === null ? null : invoiceFen / 100,
    票面明细: itemsText(draft.items),
    提交人: actor.displayName,
    批次: item.batchId ?? jobId,
    状态: '待审',
    差异: differenceFen === null ? null : differenceFen / 100,
    匹配状态: matchStatus,
  };
}
