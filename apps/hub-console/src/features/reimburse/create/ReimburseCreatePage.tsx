import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ReceiptText } from 'lucide-react';
import { kindForExpenseType, type ReimburseExpenseType, type ReimburseProfile } from '@teamhub/hub-contracts';
import { SegToggle } from '../../../components/SegToggle';
import { useI18n, type TranslationKey } from '../../../i18n';
import { humanizeFormError } from '../../../utils';
import type { ReimburseSegment } from '../api';
import { useSaveReimbursePackage } from '../hooks';
import { buildCreateEntryRequest, emptyEntryDraft, entryDraftValidationIssue, entryItemsTotalFen, formatAmountFen, type EntryDraft } from '../reimburse-utils';
import type { PackageAttachment } from '../lib/package-import';
import type { PackageSaveState } from '../lib/package-save';
import { readCreateLayout, writeCreateLayout, type CreateLayout } from './create-layout';
import { hasCreateEntryContent } from './create-state';
import { LayoutA, LayoutB, LayoutC } from './CreateLayouts';

const ISSUE_KEYS: Record<NonNullable<ReturnType<typeof entryDraftValidationIssue>>, TranslationKey> = {
  'total-invalid': 'reimb.create.invalid.total',
  'item-name-required': 'reimb.create.invalid.itemName',
  'item-quantity-invalid': 'reimb.create.invalid.itemQuantity',
  'item-amount-required': 'reimb.create.invalid.itemAmountRequired',
  'item-amount-invalid': 'reimb.create.invalid.itemAmount',
  'item-unit-price-invalid': 'reimb.create.invalid.itemUnitPrice',
};

const LAYOUTS: { value: CreateLayout; labelKey: 'reimb.create.fs.layoutA' | 'reimb.create.fs.layoutB' | 'reimb.create.fs.layoutC' }[] = [
  { value: 'a', labelKey: 'reimb.create.fs.layoutA' },
  { value: 'b', labelKey: 'reimb.create.fs.layoutB' },
  { value: 'c', labelKey: 'reimb.create.fs.layoutC' },
];

/**
 * 「新建一笔」全屏页，三种正式版式可切换并记住用户选择。
 *
 * 版式只决定分区/证据区/动作条怎么摆；字段集合、校验与装配仍是
 * emptyEntryDraft + buildCreateEntryRequest + useSaveReimbursePackage。
 * 购买方名称与税号只读展示，但保留在 draft 中随请求提交。
 */
export function ReimburseCreatePage({
  client, source, profile, canWrite, writeLockedHint, initialPreset, onClose,
}: {
  client: ReimburseSegment;
  source: string;
  profile: ReimburseProfile;
  canWrite: boolean;
  writeLockedHint: string | null;
  initialPreset: ReimburseExpenseType | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [layout, setLayout] = useState<CreateLayout>(() => readCreateLayout());
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<EntryDraft>(() => {
    const next = emptyEntryDraft(profile);
    if (initialPreset) {
      next.expenseType = initialPreset;
      next.kind = kindForExpenseType(initialPreset);
    }
    return next;
  });
  const [attachments, setAttachments] = useState<PackageAttachment[]>([]);
  const initialDraftRef = useRef<EntryDraft>(draft);
  const savedRef = useRef(false);
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef<PackageSaveState>({ clientRequestId: crypto.randomUUID() });
  const saveMutation = useSaveReimbursePackage(client, source, () => { /* 关闭由 persist 统一处理 */ });

  const patch = (partial: Partial<EntryDraft>) => setDraft(current => ({ ...current, ...partial }));
  const request = buildCreateEntryRequest(draft);
  const valid = request !== null;
  const issue = entryDraftValidationIssue(draft);
  const itemsTotal = entryItemsTotalFen(draft);
  const mismatch = valid && request.totalAmountFen !== null && itemsTotal !== null && itemsTotal !== request.totalAmountFen;
  const hasUnsavedContent = !savedRef.current && hasCreateEntryContent(draft, initialDraftRef.current, attachments.length);

  useEffect(() => {
    if (!hasUnsavedContent) return;
    const guard = (event: BeforeUnloadEvent) => {
      if (savedRef.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [hasUnsavedContent]);

  function changeLayout(next: CreateLayout) {
    setLayout(next);
    writeCreateLayout(next);
  }

  function addFiles(files: File[]) {
    if (files.length === 0) return;
    setAttachments(current => {
      const next = [...current];
      for (const file of files) {
        let path = file.name;
        let suffix = 2;
        while (next.some(item => item.path === path)) path = `${file.name} (${suffix++})`;
        next.push({ path, role: 'invoice', invoice: null, invoiceType: 'unknown', file, included: true });
      }
      return next.slice(0, 12);
    });
  }

  function removeFile(index: number) {
    setAttachments(current => current.filter((_, i) => i !== index));
  }

  async function persist(mode: 'draft' | 'submit') {
    if (!request || !canWrite || busy) return;
    setError(null);
    setBusy(mode);
    try {
      await saveMutation.mutateAsync({ request, attachments, state: stateRef.current });
      if (mode === 'submit') {
        const entryId = stateRef.current.entryId;
        if (!entryId) throw new Error('REIMBURSE_ENTRY_ID_MISSING');
        await client.reimburseEntryAction(entryId, 'submit', { expectedRevision: stateRef.current.revision ?? 1 });
      }
      savedRef.current = true;
      onClose();
    } catch (caught) {
      setError(humanizeFormError(caught, t, 'reimb.create.fs.error'));
    } finally {
      setBusy(null);
    }
  }

  const layoutProps = { draft, patch, attachments, onAddFiles: addFiles, onRemoveFile: removeFile };
  const submitDisabled = !valid || !canWrite || busy !== null;

  const footer = layout === 'b'
    ? <>
      <button type="button" className="btn btn--secondary" onClick={() => void persist('draft')} disabled={!valid || !canWrite || busy !== null}>
        {busy === 'draft' ? t('reimb.create.fs.processing') : t('reimb.create.fs.saveDraft')}
      </button>
      <button type="button" className="btn btn--primary" onClick={() => void persist('submit')} disabled={submitDisabled}>
        {busy === 'submit' ? t('reimb.create.fs.processing') : t('reimb.create.fs.submit')}
      </button>
    </>
    : layout === 'c'
      ? step < 2
        ? <>
          <button type="button" className="btn btn--secondary" onClick={() => setStep(step - 1)} disabled={step === 0}>{t('reimb.create.fs.prev')}</button>
          <button type="button" className="btn btn--primary" onClick={() => setStep(step + 1)}>{t('reimb.create.fs.next')}</button>
        </>
        : <>
          <button type="button" className="btn btn--secondary" onClick={() => setStep(1)}>{t('reimb.create.fs.prev')}</button>
          <button type="button" className="btn btn--primary" onClick={() => void persist('submit')} disabled={submitDisabled}>
            {busy === 'submit' ? t('reimb.create.fs.processing') : t('reimb.create.fs.submit')}
          </button>
        </>
      : <>
        <button type="button" className="btn btn--secondary" onClick={onClose} disabled={busy !== null}>{t('reimb.create.fs.cancel')}</button>
        <button type="button" className="btn btn--primary" onClick={() => void persist('submit')} disabled={submitDisabled}>
          {busy === 'submit' ? t('reimb.create.fs.processing') : t('reimb.create.fs.submit')}
        </button>
      </>;

  return <div className={`rc-page rc-page--${layout}`} data-testid="reimburse-create" data-layout={layout}>
    <header className="rc-topbar">
      <button type="button" className="btn btn--ghost btn--sm rc-topbar__back" onClick={onClose} aria-label={t('reimb.create.fs.back')}>
        <ArrowLeft size={16} strokeWidth={1.7} />{t('reimb.create.fs.back')}
      </button>
      <div className="rc-topbar__title">
        <ReceiptText size={17} strokeWidth={1.6} />
        <span>报销</span>
        <strong>{t('reimb.create.title')}</strong>
      </div>
      <div className="rc-topbar__layout">
        <span>{t('reimb.create.fs.layout')}</span>
        <SegToggle<CreateLayout>
          value={layout}
          onChange={changeLayout}
          ariaLabel={t('reimb.create.fs.layout')}
          options={LAYOUTS.map(option => ({ value: option.value, label: t(option.labelKey) }))}
        />
      </div>
    </header>

    <main className="rc-main">
      {layout === 'a' && <LayoutA {...layoutProps} />}
      {layout === 'b' && <LayoutB {...layoutProps} />}
      {layout === 'c' && <LayoutC {...layoutProps} step={step} onStep={setStep} />}
    </main>

    <footer className="rc-footer">
      <div className="rc-footer__meta">
        <div className="rc-footer__total">
          <span>{t('reimb.create.fs.total')}</span>
          <b>{draft.totalYuan.trim() ? `¥${draft.totalYuan}` : '—'}</b>
        </div>
        {draft.expenseType === 'purchase' && itemsTotal !== null && <span className="rc-footer__items">{t('reimb.create.fs.itemsTotal', { amount: formatAmountFen(itemsTotal) })}</span>}
        {layout === 'b' && <span className="rc-footer__note">{t('reimb.create.fs.draftNote')}</span>}
        {!canWrite && writeLockedHint && <span className="form-hint form-hint--warn">{writeLockedHint}</span>}
        {issue && <span className="form-hint form-hint--warn" role="status">{t(ISSUE_KEYS[issue])}</span>}
        {mismatch && <span className="form-hint form-hint--warn">{t('reimb.create.items.totalMismatch', { items: formatAmountFen(itemsTotal ?? 0), total: formatAmountFen(request.totalAmountFen ?? 0) })}</span>}
        {error && <span className="form-hint form-hint--warn" role="alert">{error}</span>}
      </div>
      <div className="rc-footer__actions">{footer}</div>
    </footer>
  </div>;
}
