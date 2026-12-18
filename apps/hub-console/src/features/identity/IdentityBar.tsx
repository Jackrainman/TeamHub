import { LogIn, LogOut } from 'lucide-react';
import type { IdentityMode, SessionIdentity } from '@teamhub/hub-contracts';
import type { HubApiClient } from '../../api/client';
import { useSessionMutations } from './hooks';
import { useI18n } from '../../i18n';

export function IdentityBar({ client, mode, session }: {
  client: HubApiClient; mode: IdentityMode; session: SessionIdentity | null;
}) {
  const { t } = useI18n();
  const { logoutMutation } = useSessionMutations(client);
  if (mode !== 'identity') {
    return <span className="badge badge--neutral identity-bar__mode" title={t('identity.anon.hint')}>{t('identity.anon.badge')}</span>;
  }
  if (session) {
    return <div className="identity-bar" aria-label={t('identity.bar.aria')}>
      <span className="identity-bar__name">{session.displayName}{session.readOnly ? ` · ${t('identity.readOnly')}` : ''}</span>
      <button type="button" className="icon-button" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending}
        aria-label={t('identity.logout')} title={t('identity.logout')}><LogOut aria-hidden="true" size={16} /></button>
    </div>;
  }
  return <a className="identity-bar__login-trigger" href="/api/auth/feishu/start?returnTo=%2F">
    <LogIn aria-hidden="true" size={16} /> {t('identity.login.open')}
  </a>;
}
