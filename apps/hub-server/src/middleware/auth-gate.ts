import type { FastifyInstance } from 'fastify';
import type { IdentityMode } from '@teamhub/hub-contracts';
import { fail } from '../lib/fail.js';
import { isReadonlyTaskWrite } from '../http/read-only-task-routes.js';

export interface AuthGateOptions { identityMode: IdentityMode }

function isPreLoginAllowed(method: string, path: string): boolean {
  if (path === '/api/session') return true;
  if (method === 'GET' && (path === '/api/setup/state' || path === '/api/auth/feishu/start' || path === '/api/auth/feishu/callback')) return true;
  if (method === 'POST' && (path === '/api/roster/import' || path === '/api/roster/preview')) return true;
  if (method === 'GET' && path === '/api/roster/template') return true;
  return false;
}

/** Identity mode exposes only OAuth/bootstrap endpoints before authentication. */
export function registerAuthGate(app: FastifyInstance, opts: AuthGateOptions): void {
  app.addHook('onRequest', async (request, reply) => {
    if (opts.identityMode !== 'identity') return;
    const path = request.url.split('?')[0];
    if (isReadonlyTaskWrite(request.method, path)) return;
    if (!path.startsWith('/api/')) return;
    if (!request.identity && !isPreLoginAllowed(request.method, path)) {
      void fail(reply, 'UNAUTHENTICATED', { status: 401, detail: 'login required' });
      return reply;
    }
  });
}
