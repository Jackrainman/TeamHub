import { useI18n } from '../../i18n';

export function BootstrapGate({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  return <div className="setup-wizard setup-wizard--center"><div className="setup-wizard__inner setup-wizard__inner--qa">
    <header className="setup-wizard__head"><p className="eyebrow">{t('toolbar.eyebrow')}</p>
      <h1 className="setup-wizard__title">{t('gate.title')}</h1>
      <p className="setup-wizard__subtitle">{t('identity.bootstrap.adminHint')}</p>
    </header>
    <button type="button" className="btn btn--secondary" onClick={onDone}>{t('identity.bootstrap.readOnly')}</button>
  </div></div>;
}
