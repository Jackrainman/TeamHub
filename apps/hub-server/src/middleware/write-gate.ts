import type { FastifyInstance } from 'fastify';
import type { IdentityMode } from '@teamhub/hub-contracts';
import { fail } from '../lib/fail.js';
import { isReadonlyTaskWrite } from '../http/read-only-task-routes.js';

export interface WriteGateOptions {
  writeToken?: string;
  rateLimit: { max: number; windowMs: number };
  identityMode: IdentityMode;
}

export function registerWriteGate(app: FastifyInstance, opts: WriteGateOptions): void {
  const { writeToken, rateLimit, identityMode } = opts;
  const rateHits = new Map<string, { count: number; resetAt: number }>();
  const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

  app.addHook('onRequest', async (request, reply) => {
    if (!WRITE_METHODS.has(request.method) || !request.url.startsWith('/api/')) return;
    if (request.url.split('?')[0] === '/api/setup/init') return;
    const path = request.url.split('?')[0];
    if (isReadonlyTaskWrite(request.method, path)) return;
    const isSessionAuthEndpoint = path === '/api/session' && (request.method === 'POST' || request.method === 'DELETE');
    const isRosterBootstrap = (path === '/api/roster/import' || path === '/api/roster/preview') && request.method === 'POST';
    if (request.identity?.readOnly && !(path === '/api/session' && request.method === 'DELETE')) {
      void fail(reply, 'READ_ONLY_GUEST', { status: 403, detail: '未绑定的飞书账号只有只读权限' });
      return reply;
    }
    const sessionAuthed = identityMode === 'identity' && request.identity != null;
    if (writeToken && !isSessionAuthEndpoint && !isRosterBootstrap && !sessionAuthed && request.headers.authorization !== `Bearer ${writeToken}`) {
      void fail(reply, 'UNAUTHENTICATED', { status: 401, detail: 'unauthorized' });
      return reply;
    }
    if (identityMode === 'identity' && !isSessionAuthEndpoint && !isRosterBootstrap && !request.identity) {
      void fail(reply, 'UNAUTHENTICATED', { status: 401, detail: 'login required' });
      return reply;
    }
    const ip = request.ip;
    const nowMs = Date.now();
    const hit = rateHits.get(ip);
    if (!hit || nowMs >= hit.resetAt) {
      if (rateHits.size > 10_000) for (const [k, v] of rateHits) if (v.resetAt <= nowMs) rateHits.delete(k);
      rateHits.set(ip, { count: 1, resetAt: nowMs + rateLimit.windowMs });
    } else if (hit.count >= rateLimit.max) {
      void fail(reply, 'FORBIDDEN', { status: 429, detail: 'rate limit exceeded' });
      return reply;
    } else {
      hit.count += 1;
    }
  });
}
