import { LogIn } from 'lucide-react';
import { useI18n } from '../../i18n';

export function LoginGate() {
  const { t } = useI18n();
  return <div className="auth-gate"><div className="auth-gate__card">
    <h1 className="auth-gate__title"><LogIn aria-hidden="true" size={20} /> {t('identity.gate.title')}</h1>
    <p className="auth-gate__subtitle">{t('identity.gate.subtitle')}</p>
    <a className="btn btn--primary" href="/api/auth/feishu/start?returnTo=%2F">{t('identity.login.feishu')}</a>
  </div></div>;
}
