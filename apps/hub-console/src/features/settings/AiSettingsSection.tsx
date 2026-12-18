import { useEffect, useState, type FormEvent } from 'react';
import type { HubApiClient } from '../../api/client';
import { useAiSettings, useAiSettingsActions } from './hooks';
import { useI18n } from '../../i18n';
import { humanizeFormError } from '../../utils';
import { Field } from '../../components/Field';
import { FormActions } from '../../components/FormActions';

export function AiSettingsSection({ client }: { client: HubApiClient }) {
  const { t } = useI18n();
  const settings = useAiSettings(client);
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:3001');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  useEffect(() => {
    if (settings.data) { setBaseUrl(settings.data.baseUrl); setModel(settings.data.model); }
  }, [settings.data]);
  const { saveMutation, testMutation } = useAiSettingsActions(client, () => setApiKey(''));
  function submit(event: FormEvent) {
    event.preventDefault();
    saveMutation.mutate({ baseUrl, model, ...(apiKey ? { apiKey } : {}) });
  }
  return <section className="panel settings-panel"><div className="panel-header"><h2>{t('settings.ai.title')}</h2></div>
    <form className="settings-section" onSubmit={submit}>
      <p className="settings-desc">{t('settings.ai.desc')}</p>
      <Field label={t('settings.ai.baseUrl')} required><input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} type="url" required /></Field>
      <Field label={t('settings.ai.model')}><input value={model} onChange={(event) => setModel(event.target.value)} placeholder="gpt-4.1-mini" /></Field>
      <Field label={t('settings.ai.apiKey')}><input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)}
        placeholder={settings.data?.hasApiKey ? settings.data.apiKey : t('settings.ai.apiKeyPlaceholder')} autoComplete="new-password" /></Field>
      <p className="form-hint">{t('settings.ai.keyHint')}</p>
      <FormActions submitLabel={t('settings.ai.save')} submittingLabel={t('settings.ai.saving')}
        submitting={saveMutation.isPending} disabled={!baseUrl}
        error={saveMutation.error ? humanizeFormError(saveMutation.error, t, 'settings.ai.saveFailed') : null}
        success={saveMutation.isSuccess ? t('settings.ai.saved') : null} />
    </form>
    <div className="settings-section">
      <button type="button" className="btn btn--secondary" onClick={() => testMutation.mutate()} disabled={testMutation.isPending}>
        {testMutation.isPending ? t('settings.ai.testing') : t('settings.ai.test')}
      </button>
      {testMutation.data ? <p className="form-hint" role="status">{t('settings.ai.testSuccess', { models: testMutation.data.models.join(', ') || '—' })}</p> : null}
      {testMutation.error ? <p className="form-hint form-hint--warn" role="alert">{humanizeFormError(testMutation.error, t, 'settings.ai.testFailed')}</p> : null}
    </div>
  </section>;
}
