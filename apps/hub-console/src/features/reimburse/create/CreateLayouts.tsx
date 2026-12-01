import { useI18n } from '../../../i18n';
import type { PackageAttachment } from '../lib/package-import';
import {
  EvidenceZone, FixedParty, InvoiceSection, MoneySection, StepRail, SummaryCard, SummaryList,
  type DraftSlice,
} from './CreateSections';

export interface LayoutProps extends DraftSlice {
  attachments: PackageAttachment[];
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
}

/** A · 单列分区：票据 → 这笔钱 → 票据信息，底部固定操作条。 */
export function LayoutA({ draft, patch, attachments, onAddFiles, onRemoveFile }: LayoutProps) {
  return <div className="rc-layout rc-layout--a">
    <div className="rc-column">
      <EvidenceZone variant="drop" attachments={attachments} onAdd={onAddFiles} onRemove={onRemoveFile} />
      <MoneySection draft={draft} patch={patch} />
      <InvoiceSection draft={draft} patch={patch} />
    </div>
  </div>;
}

/** B · 左表单右票据：右侧常驻证据区 + 实时摘要，底部双动作（草稿/提交）。 */
export function LayoutB({ draft, patch, attachments, onAddFiles, onRemoveFile }: LayoutProps) {
  const { t } = useI18n();
  return <div className="rc-layout rc-layout--b">
    <div className="rc-column">
      <MoneySection draft={draft} patch={patch} />
      <InvoiceSection draft={draft} patch={patch} fixed={false} />
    </div>
    <aside className="rc-b__rail" aria-label={t('reimb.create.fs.summary')}>
      <EvidenceZone variant="rail" attachments={attachments} onAdd={onAddFiles} onRemove={onRemoveFile} />
      <SummaryCard title={t('reimb.create.fs.summary')}>
        <SummaryList draft={draft} attachments={attachments} />
      </SummaryCard>
      <section className="panel rc-card rc-b__fixed"><FixedParty draft={draft} /></section>
    </aside>
  </div>;
}

/** C · 分步：票据 → 明细 → 确认，证据区默认折叠。 */
export function LayoutC({ draft, patch, attachments, onAddFiles, onRemoveFile, step, onStep }: LayoutProps & { step: number; onStep: (step: number) => void }) {
  const { t } = useI18n();

  return <div className="rc-layout rc-layout--c">
    <StepRail step={step} onStep={onStep} />
    <div className="rc-c__body">
      {step === 0 && <>
        <EvidenceZone variant="fold" attachments={attachments} onAdd={onAddFiles} onRemove={onRemoveFile} />
        <MoneySection draft={draft} patch={patch} />
      </>}
      {step === 1 && <InvoiceSection draft={draft} patch={patch} fixed={false} />}
      {step === 2 && <section className="panel rc-card rc-review">
        <header className="rc-card__head"><div><h2>{t('reimb.create.fs.review.title')}</h2><p>{draft.summary || draft.actualItemName || ''}</p></div></header>
        <SummaryList draft={draft} attachments={attachments} />
        <FixedParty draft={draft} />
      </section>}
    </div>
  </div>;
}
