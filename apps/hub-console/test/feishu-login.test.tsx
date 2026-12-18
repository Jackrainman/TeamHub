import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LoginGate } from '../src/features/identity/LoginGate';
import { LanguageProvider } from '../src/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { canWriteIdentity } from '../src/shared/lib/identity-utils';

describe('Feishu login UI', () => {
  it('links to OAuth and has no PIN form', () => {
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><LanguageProvider><LoginGate /></LanguageProvider></QueryClientProvider>);
    expect(html).toContain('/api/auth/feishu/start');
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain('auth-gate__username');
  });

  it('makes a read-only guest read-only in the UI permission model', () => {
    expect(canWriteIdentity('identity', {
      memberId: 'feishu-guest:1', displayName: 'guest', groupId: 'unassigned', role: 'member', readOnly: true,
    })).toBe(false);
  });
});
