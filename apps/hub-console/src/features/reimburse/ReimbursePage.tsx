import { ReceiptText, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import type { ReimburseImportJob, ReimburseImportPair, ReimburseProfile } from '@teamhub/hub-contracts';
import { useQueryGuard } from '../../shared/QueryGate';
import { SideDrawer } from '../../components/SideDrawer';
import {
  useCloseReimburseImport, useConfirmReimburseImport, useDeleteReimburseImportFile,
  useDismissReimburseImportPair, useReimburseImportJobs, useReimburseProfile,
  useReparseReimburseImport, useUploadReimburseImport, useUploadAiReimburseImport,
  usePurgeReimburseImport,
} from './hooks';
import type { ReimburseSegment } from './api';
import type { HubApiClient } from '../../api/client';
import type { PageIdentityCtx } from '../../console-pages';
import { useI18n } from '../../i18n';
import { identityCacheKey } from '../../shared/lib/identity-utils';
import { ReimburseEntryForm } from './components/ReimburseEntryForm';
import { ReimburseImportZone } from './components/ReimburseImportZone';
import { ReimburseImportJobs } from './components/ReimburseImportJobs';
import { draftFromParsedInvoice } from './reimburse-import';
import { candidatesForImportPair } from './reimburse-review-candidates';
import { ReimburseImportPreview } from './components/ReimburseImportPreview';
import { humanizeFormError } from '../../utils';

function importFormInitial(job: ReimburseImportJob, pair: ReimburseImportPair, profile: ReimburseProfile) {
  const draft = pair.draft;
  const base = draftFromParsedInvoice({
    invoiceNo: draft.invoiceNo ?? '', invoiceType: draft.invoiceType ?? 'unknown', invoiceDate: draft.invoiceDate ?? null,
    seller: draft.seller ?? null, purchaserName: draft.purchaserName ?? null, purchaserTaxNo: draft.purchaserTaxNo ?? null,
    recognitionSource: draft.recognitionSource, totalAmountFen: draft.totalAmountFen, items: draft.items,
  }, profile);
  const firstFile = job.files.find(file => pair.fileIds.includes(file.id));
  return {
    draft: {
      ...base, kind: draft.kind, expenseType: draft.expenseType, summary: draft.summary ?? '',
      invoiceType: draft.invoiceType ?? 'unknown', actualItemName: draft.actualItemName ?? '', note: draft.note ?? '',
    },
    fileName: firstFile?.displayName ?? pair.id,
    notice: pair.status === 'matched' ? 'recognized' as const : 'unrecognized' as const,
  };
}

/** PC 录入薄壳：上传与核对留在 TeamHub，确认后的唯一主账记录写入飞书。 */
export function ReimbursePage({ client, source, identity }: {
  client: ReimburseSegment & Pick<HubApiClient, 'getMembers'>;
  source: string;
  identity: PageIdentityCtx;
}) {
  const { t } = useI18n();
  const session = identity.session;
  const enabled = identity.mode !== 'identity' || session !== null;
  const importsEnabled = identity.mode === 'identity' && session !== null;
  const cacheSource = `${source}:${identityCacheKey(session)}`;
  const profileQuery = useReimburseProfile(client, cacheSource, enabled);
  const importsQuery = useReimburseImportJobs(client, cacheSource, importsEnabled);
  const uploadImport = useUploadReimburseImport(client, cacheSource);
  const uploadAiImport = useUploadAiReimburseImport(client, cacheSource);
  const reparseImport = useReparseReimburseImport(client, cacheSource);
  const deleteImportFile = useDeleteReimburseImportFile(client, cacheSource);
  const dismissImportPair = useDismissReimburseImportPair(client, cacheSource);
  const closeImport = useCloseReimburseImport(client, cacheSource);
  const purgeImport = usePurgeReimburseImport(client, cacheSource);
  const [importMode, setImportMode] = useState<'rules' | 'ai' | null>(null);
  const [aiConfigNotice, setAiConfigNotice] = useState(false);
  const [review, setReview] = useState<{ jobId: string; pairId: string } | null>(null);
  const confirmImport = useConfirmReimburseImport(client, cacheSource, () => setReview(null));

  if (identity.isLoading) return <div className="state-band" role="status">{t('reimb.loading')}</div>;
  if (identity.mode === 'identity' && !session) {
    return <div className="reimb-page"><div className="state-band state-band--page">{t('reimb.needLogin')}</div></div>;
  }
  const profileGate = useQueryGuard(profileQuery, t('reimb.profile.loading'), t('reimb.profile.error'));
  if (profileGate.guard) return profileGate.guard;
  const profile = profileGate.data.profile;
  const jobs = importsQuery.data?.jobs ?? [];
  const reviewJob = review ? jobs.find(job => job.id === review.jobId) : undefined;
  const reviewPair = reviewJob?.pairs.find(pair => pair.id === review?.pairId);
  const importBusy = uploadImport.isPending || uploadAiImport.isPending;
  const openAiImport = () => {
    if (!importsQuery.data?.aiGroupingConfigured) {
      setAiConfigNotice(true);
      return;
    }
    setAiConfigNotice(false);
    setImportMode('ai');
  };

  return <div className="reimb-page">
    <div className="reimb-page__title-row"><h1>报销</h1></div>
    <div className="reimb-page__head"><p className="gaps-intro">{t('reimb.intro')}</p>
      <div className="reimb-page__actions">
        <button className="btn btn--secondary" onClick={() => { setAiConfigNotice(false); setImportMode('rules'); }}
          disabled={!identity.canWrite || !importsEnabled}><Upload size={16} />{t('expected.reimburseImport')}</button>
        <button className="btn btn--secondary" onClick={openAiImport}
          disabled={!identity.canWrite || !importsEnabled || importsQuery.isLoading}><Sparkles size={16} />AI 自动分组</button>
      </div>
    </div>
    {aiConfigNotice && <p className="form-hint form-hint--warn" role="alert">
      尚未配置全局 AI，请队长或组长到「设置 → AI 发票识别」配置 base_url、model 和 api_key 后重试。
    </p>}

    <SideDrawer open={importMode !== null} onClose={() => setImportMode(null)}
      title={importMode === 'ai' ? 'AI 自动分组' : t('expected.reimburseImport')} placement="center">
      <div className="reimb-import-modal">
        <ReimburseImportZone onFiles={files => importMode === 'ai' ? uploadAiImport.mutate(files) : uploadImport.mutate(files)} busy={importBusy} />
        <p className="reimb-import-modal__note">{importMode === 'ai'
          ? '使用全队共享 AI 补全票面字段，再按金额与时间配对；付款截图不发送给 AI。'
          : '上传后由服务器解析与 OCR；可直接关闭此弹窗，在下方「导入任务」继续处理。'}</p>
      </div>
    </SideDrawer>

    <ReimburseImportJobs jobs={jobs} canWrite={identity.canWrite && importsEnabled}
      onReview={(jobId, pairId) => setReview({ jobId, pairId })}
      onReparse={jobId => reparseImport.mutate(jobId)}
      onDeleteFile={(jobId, fileId) => deleteImportFile.mutate({ id: jobId, fileId })}
      onDismiss={(jobId, pairId) => dismissImportPair.mutate({ id: jobId, pairId })}
      onClose={jobId => closeImport.mutate(jobId)} onPurge={jobId => purgeImport.mutate(jobId)} />
    {jobs.length === 0 && !importsQuery.isLoading && <div className="empty-state"><ReceiptText size={24} /><p>从电脑批量上传混杂的发票与付款截图开始。</p></div>}

    <SideDrawer open={!!reviewPair && !!reviewJob} onClose={() => setReview(null)}
      title={reviewPair?.status === 'pending' ? '手动建单' : '核对并建单'} placement="center">
      {reviewPair && reviewJob && <div className="reimb-import-review">
        {reviewPair.reasons.includes('ocr-recognition') && <p className="form-hint form-hint--warn">字段来自 OCR，请逐项核对；无法可靠识别的发票号已留空。</p>}
        <p className="form-hint">确认后写入飞书「报销台账」，TeamHub 不再生成或保存本地报销主账。</p>
        {(reviewPair.confirmError || confirmImport.error) && <p className="form-hint form-hint--warn" role="alert">
          {confirmImport.error ? humanizeFormError(confirmImport.error, t, 'reimb.create.error') : '飞书写入失败，候选与原件已保留，可直接重试。'}
        </p>}
        <div className="reimb-import-review__content">
          <ReimburseImportPreview job={reviewJob} pair={reviewPair} contentUrl={client.reimburseImportFileContentUrl} />
          <ReimburseEntryForm key={reviewPair.id} client={client} source={cacheSource} profile={profile} canWrite={identity.canWrite}
            writeLockedHint={identity.canWrite ? null : t('identity.writeHint')} initial={importFormInitial(reviewJob, reviewPair, profile)}
            candidates={candidatesForImportPair(reviewJob, reviewPair)}
            submitLabel={reviewPair.status === 'pending' ? '手动建单' : '确认并建单'} requestPending={confirmImport.isPending}
            onSubmitRequest={(request, clientRequestId) => confirmImport.mutate({ id: reviewJob.id, request: { items: [{
              pairId: reviewPair.id, draft: request, clientRequestId, batchId: null,
            }] } })} />
        </div>
      </div>}
    </SideDrawer>
  </div>;
}
