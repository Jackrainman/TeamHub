import { useRef, useState, type ReactNode } from 'react';
import { FileText, Lock, Plus, Trash2, Upload, X } from 'lucide-react';
import { kindForExpenseType, type InvoiceType, type ReimburseExpenseType } from '@teamhub/hub-contracts';
import { Field } from '../../../components/Field';
import { FormGrid } from '../../../components/FormGrid';
import { SegToggle } from '../../../components/SegToggle';
import { useI18n, type TranslationKey } from '../../../i18n';
import {
  emptyItemDraft,
  entryItemsTotalFen,
  formatAmountFen,
  updateEntryItemDraft,
  type EntryDraft,
} from '../reimburse-utils';
import type { PackageAttachment } from '../lib/package-import';

export interface DraftSlice {
  draft: EntryDraft;
  patch: (partial: Partial<EntryDraft>) => void;
}

const EXPENSE_OPTIONS: { value: ReimburseExpenseType; labelKey: TranslationKey }[] = [
  { value: 'purchase', labelKey: 'reimb.expenseType.purchase' },
  { value: 'taxi', labelKey: 'reimb.expenseType.taxi' },
  { value: 'ticket', labelKey: 'reimb.expenseType.ticket' },
  { value: 'other', labelKey: 'reimb.expenseType.other' },
];

const INVOICE_TYPES: InvoiceType[] = ['unknown', 'vatOrdinary', 'vatSpecial', 'railway', 'other'];

/** 金额 + 日期 + 支出类型。金额是本页视觉重心，日期紧随其后。 */
export function MoneySection({ draft, patch }: DraftSlice) {
  const { t } = useI18n();
  return <section className="panel rc-card">
    <header className="rc-card__head">
      <div>
        <h2>{t('reimb.create.fs.section.money')}</h2>
        <p>{t('reimb.create.fs.section.money.hint')}</p>
      </div>
      <div className="rc-presets" aria-label={t('reimb.create.fs.quick')}>
        <span>{t('reimb.create.fs.quick')}</span>
        {(['taxi', 'ticket', 'purchase'] as const).map(preset =>
          <button key={preset} type="button" className="rc-preset" onClick={() => patch({ expenseType: preset, kind: kindForExpenseType(preset) })}>
            {t(`reimb.expenseType.${preset}`)}
          </button>)}
      </div>
    </header>
    <div className="rc-money">
      <label className="rc-money__amount">
        <span className="rc-money__label">{t('reimb.create.field.total')}</span>
        <span className="rc-money__control">
          <span aria-hidden="true">¥</span>
          <input
            aria-label={t('reimb.create.field.total')}
            value={draft.totalYuan}
            placeholder="0.00"
            inputMode="decimal"
            autoComplete="off"
            onChange={event => patch({ totalYuan: event.target.value })}
          />
        </span>
      </label>
      <div className="rc-money__date">
        <Field as="div" label={t('reimb.create.field.invoiceDate')}>
          <input aria-label={t('reimb.create.field.invoiceDate')} type="date" value={draft.invoiceDate} onChange={event => patch({ invoiceDate: event.target.value })} />
        </Field>
      </div>
    </div>
    <div className="rc-field-label">{t('reimb.create.field.expenseType')}</div>
    <SegToggle<ReimburseExpenseType>
      value={draft.expenseType}
      onChange={expenseType => patch({ expenseType, kind: kindForExpenseType(expenseType) })}
      ariaLabel={t('reimb.create.field.expenseType')}
      options={EXPENSE_OPTIONS.map(option => ({ value: option.value, label: t(option.labelKey) }))}
    />
  </section>;
}

/** 票面字段 + 采购明细 + 折叠的备注/摘要；固定购买方是否放在这里由 layout 决定。 */
export function InvoiceSection({ draft, patch, fixed = true }: DraftSlice & { fixed?: boolean }) {
  const { t } = useI18n();
  const itemsTotal = entryItemsTotalFen(draft);
  return <section className="panel rc-card">
    <header className="rc-card__head">
      <div>
        <h2>{t('reimb.create.fs.section.invoice')}</h2>
        <p>{t('reimb.create.fs.section.invoice.hint')}</p>
      </div>
    </header>
    <FormGrid>
      <Field label={t('reimb.package.type')}>
        <select value={draft.invoiceType ?? 'unknown'} onChange={event => patch({ invoiceType: event.target.value as InvoiceType })}>
          {INVOICE_TYPES.map(type => <option key={type} value={type}>{t(`reimb.invoiceType.${type}`)}</option>)}
        </select>
      </Field>
      <Field as="div" label={t('reimb.create.field.invoiceNo')} hint={t('reimb.create.field.invoiceNo.hint')}>
        <input
          aria-label={t('reimb.create.field.invoiceNo')}
          className="rc-invoice-no"
          value={draft.invoiceNo}
          placeholder={t('reimb.create.field.invoiceNo.placeholder')}
          inputMode="numeric"
          onChange={event => patch({ invoiceNo: event.target.value })}
        />
      </Field>
      <Field as="div" label={t('reimb.create.field.seller')}>
        <input
          aria-label={t('reimb.create.field.seller')}
          value={draft.seller}
          placeholder={t('reimb.create.field.seller.placeholder')}
          onChange={event => patch({ seller: event.target.value })}
        />
      </Field>
      <Field as="div" label={t('reimb.create.field.actualItemName')}>
        <input
          aria-label={t('reimb.create.field.actualItemName')}
          value={draft.actualItemName}
          placeholder={t('reimb.create.field.actualItemName.placeholder')}
          onChange={event => patch({ actualItemName: event.target.value })}
        />
      </Field>
    </FormGrid>

    <ItemsEditor draft={draft} patch={patch} />

    <details className="rc-more">
      <summary>{t('reimb.create.fs.more')}</summary>
      <FormGrid>
        <Field as="div" label={t('reimb.create.field.note')}>
          <input
            aria-label={t('reimb.create.field.note')}
            value={draft.note}
            placeholder={t('reimb.create.field.note.placeholder')}
            onChange={event => patch({ note: event.target.value })}
          />
        </Field>
        <Field as="div" label={t('reimb.create.field.summary')} hint={draft.expenseType === 'purchase' ? t('reimb.create.field.summary.purchaseHint') : undefined}>
          <input aria-label={t('reimb.create.field.summary')} value={draft.summary} onChange={event => patch({ summary: event.target.value })} />
        </Field>
      </FormGrid>
    </details>

    {fixed && <FixedParty draft={draft} />}

    {draft.expenseType === 'purchase' && itemsTotal !== null && <p className="rc-items-total">{t('reimb.create.fs.itemsTotal', { amount: formatAmountFen(itemsTotal) })}</p>}
  </section>;
}

export function ItemsEditor({ draft, patch }: DraftSlice) {
  const { t } = useI18n();
  if (draft.expenseType !== 'purchase' && !(draft.expenseType === null && draft.kind === 'goods')) return null;
  const patchItem = (index: number, partial: Partial<EntryDraft['items'][number]>) =>
    patch({ items: draft.items.map((row, i) => (i === index ? updateEntryItemDraft(row, partial) : row)) });
  return <div className="reimb-items-editor rc-items">
    <p className="reimb-items-editor__title">{t('reimb.create.items.title')}</p>
    <p className="kb-field__hint">{t('reimb.create.items.requiredHint')}</p>
    <div className="rc-items__head" aria-hidden="true"><span>{t('reimb.create.items.name')}</span><span>{t('reimb.create.items.unit')}</span><span>{t('reimb.create.items.quantity')}</span><span>{t('reimb.create.items.unitPrice')}</span><span>{t('reimb.create.items.amount')}</span><span /></div>
    {draft.items.map((row, index) =>
      <div className="reimb-items-editor__row" key={index}>
        <input
          value={row.name}
          aria-label={t('reimb.create.items.name')}
          aria-required="true"
          placeholder={t('reimb.create.items.name')}
          onChange={event => patchItem(index, { name: event.target.value })}
        />
        <input
          value={row.unit}
          aria-label={t('reimb.create.items.unit')}
          placeholder={t('reimb.create.items.unit')}
          className="reimb-items-editor__cell--narrow"
          onChange={event => patchItem(index, { unit: event.target.value })}
        />
        <input
          value={row.quantity}
          aria-label={t('reimb.create.items.quantity')}
          aria-required="true"
          placeholder={t('reimb.create.items.quantity')}
          className="reimb-items-editor__cell--narrow"
          inputMode="decimal"
          onChange={event => patchItem(index, { quantity: event.target.value })}
        />
        <input
          value={row.unitPriceYuan}
          aria-label={t('reimb.create.items.unitPrice')}
          placeholder={t('reimb.create.items.unitPrice')}
          className="reimb-items-editor__cell--narrow"
          inputMode="decimal"
          onChange={event => patchItem(index, { unitPriceYuan: event.target.value })}
        />
        <input
          value={row.amountYuan}
          aria-label={t('reimb.create.items.amount')}
          aria-required="true"
          placeholder={t('reimb.create.items.amount')}
          className="reimb-items-editor__cell--narrow"
          inputMode="decimal"
          onChange={event => patchItem(index, { amountYuan: event.target.value })}
        />
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          aria-label={t('reimb.create.items.remove')}
          onClick={() => patch({ items: draft.items.filter((_, i) => i !== index) })}
        >
          <Trash2 size={14} strokeWidth={1.5} />
        </button>
      </div>)}
    <button type="button" className="btn btn--sm btn--dashed rc-items__add" onClick={() => patch({ items: [...draft.items, emptyItemDraft()] })}>
      <Plus size={14} strokeWidth={1.5} />{t('reimb.create.items.add')}
    </button>
  </div>;
}

/** 固定购买方：不占输入位，但始终在 draft 里，随 buildCreateEntryRequest 提交。 */
export function FixedParty({ draft }: { draft: EntryDraft }) {
  const { t } = useI18n();
  return <div className="rc-fixed">
    <div className="rc-fixed__head"><Lock size={13} strokeWidth={1.6} /><span>{t('reimb.create.fs.fixed')}</span><small>{t('reimb.create.fs.fixed.hint')}</small></div>
    <dl className="rc-fixed__rows">
      <div><dt>{t('reimb.create.field.purchaserName')}</dt><dd>{draft.purchaserName || '—'}</dd></div>
      <div><dt>{t('reimb.create.field.purchaserTaxNo')}</dt><dd><code>{draft.purchaserTaxNo || '—'}</code></dd></div>
    </dl>
  </div>;
}

export type EvidenceVariant = 'drop' | 'rail' | 'fold';

/** 票据证据区：三种形态共用同一 attachments 状态与上传路径。 */
export function EvidenceZone({ attachments, onAdd, onRemove, variant }: {
  attachments: PackageAttachment[];
  onAdd: (files: File[]) => void;
  onRemove: (index: number) => void;
  variant: EvidenceVariant;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const pick = () => inputRef.current?.click();
  const count = attachments.length;

  const list = count > 0
    ? <ul className="rc-evidence__list">
      {attachments.map((attachment, index) =>
        <li key={`${attachment.path}-${index}`}>
          <FileText size={14} strokeWidth={1.6} />
          <span title={attachment.path}>{attachment.path}</span>
          <button type="button" className="rc-evidence__remove" aria-label={t('reimb.create.fs.evidence.remove')} onClick={() => onRemove(index)}>
            <X size={13} strokeWidth={1.7} />
          </button>
        </li>)}
    </ul>
    : null;

  const input = <input
    ref={inputRef}
    type="file"
    multiple
    accept=".xml,.pdf,.ofd,.zip,image/*"
    className="rc-evidence__input"
    onChange={event => {
      onAdd(Array.from(event.target.files ?? []));
      event.target.value = '';
    }}
  />;

  if (variant === 'fold') {
    return <section className="panel rc-card rc-evidence rc-evidence--fold">
      <details>
        <summary>
          <span>{t('reimb.create.fs.section.evidence')}</span>
          <span className="rc-evidence__count">{t('reimb.create.fs.evidence.count', { count })}</span>
        </summary>
        <p className="rc-card__hint">{t('reimb.create.fs.evidence.hint')}</p>
        <button type="button" className="btn btn--secondary btn--sm" onClick={pick} aria-label={t('reimb.create.fs.evidence.pick')}><Upload size={14} />{t('reimb.create.fs.evidence.pick')}</button>
        {input}
        {list}
      </details>
    </section>;
  }

  return <section className={`panel rc-card rc-evidence${variant === 'rail' ? ' rc-evidence--rail' : ''}`}>
    <header className="rc-card__head">
      <div>
        <h2>{t('reimb.create.fs.section.evidence')}</h2>
        <p>{variant === 'rail' ? t('reimb.create.fs.evidence.hint') : t('reimb.create.fs.evidence.hint')}</p>
      </div>
      {count > 0 && <span className="rc-evidence__count">{t('reimb.create.fs.evidence.count', { count })}</span>}
    </header>
    <div
      className={`rc-drop${dragging ? ' rc-drop--over' : ''}${variant === 'rail' ? ' rc-drop--compact' : ''}`}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        onAdd(Array.from(event.dataTransfer.files ?? []));
      }}
    >
      <Upload size={variant === 'rail' ? 18 : 22} strokeWidth={1.5} />
      <p>{count === 0 ? t('reimb.create.fs.evidence.empty') : t('reimb.create.fs.evidence.count', { count })}</p>
      <button type="button" className="btn btn--secondary btn--sm" onClick={pick} aria-label={variant === 'rail' ? t('reimb.create.fs.evidence.add') : t('reimb.create.fs.evidence.pick')}>
        {variant === 'rail' ? t('reimb.create.fs.evidence.add') : t('reimb.create.fs.evidence.pick')}
      </button>
      {input}
    </div>
    {list}
  </section>;
}

/** 右栏 / 确认步的只读摘要。 */
export function SummaryCard({ children, title }: { children: ReactNode; title?: string }) {
  return <section className="panel rc-card rc-summary">
    <header className="rc-card__head"><div><h2>{title}</h2></div></header>
    {children}
  </section>;
}

export function SummaryList({ draft, attachments }: { draft: EntryDraft; attachments: PackageAttachment[] }) {
  const { t } = useI18n();
  const rows: { label: string; value: string }[] = [
    { label: t('reimb.create.field.expenseType'), value: draft.expenseType ? t(`reimb.expenseType.${draft.expenseType}`) : '—' },
    { label: t('reimb.create.field.total'), value: draft.totalYuan.trim() ? `¥${draft.totalYuan}` : '—' },
    { label: t('reimb.create.field.invoiceDate'), value: draft.invoiceDate || '—' },
    { label: t('reimb.create.field.seller'), value: draft.seller || '—' },
    { label: t('reimb.create.field.invoiceNo'), value: draft.invoiceNo || '—' },
    { label: t('reimb.create.fs.section.evidence'), value: t('reimb.create.fs.evidenceN', { count: attachments.length }) },
  ];
  return <dl className="rc-summary__list">
    {rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
  </dl>;
}

export function StepRail({ step, onStep }: { step: number; onStep: (step: number) => void }) {
  const { t } = useI18n();
  const labels = [
    t('reimb.create.fs.step.evidence'),
    t('reimb.create.fs.step.details'),
    t('reimb.create.fs.step.confirm'),
  ];
  return <ol className="rc-steps">
    {labels.map((label, index) =>
      <li key={label} className={index === step ? 'rc-steps__item rc-steps__item--active' : index < step ? 'rc-steps__item rc-steps__item--done' : 'rc-steps__item'}>
        <button type="button" onClick={() => onStep(index)} aria-current={index === step ? 'step' : undefined}>
          <span className="rc-steps__index">{index + 1}</span>
          <span>{label}</span>
        </button>
      </li>)}
  </ol>;
}
