import { randomBytes } from 'node:crypto';
import { SessionIdentitySchema, type SessionIdentity } from '@teamhub/hub-contracts';

export interface SessionEntry {
  identity: SessionIdentity;
  expiresAt: number;
}

export interface SessionStore {
  create(token: string, entry: SessionEntry): void;
  find(token: string): SessionEntry | undefined;
  delete(token: string): void;
  touch(token: string, expiresAt: number): void;
}

/** TeamHub sessions persist only the public identity projection in SQLite. */
export class SessionManager {
  constructor(
    private readonly store: SessionStore,
    private readonly ttlMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  create(identity: SessionIdentity): string {
    const token = randomBytes(32).toString('hex');
    this.store.create(token, {
      identity: SessionIdentitySchema.parse(identity),
      expiresAt: this.now() + this.ttlMs,
    });
    return token;
  }

  resolve(token: string): SessionIdentity | null {
    return this.findActive(token)?.identity ?? null;
  }

  destroy(token: string): void {
    this.store.delete(token);
  }

  /** 剩余不足半个 TTL 才写库；返回 true 时调用方须同步重发 cookie。 */
  touch(token: string): boolean {
    const now = this.now();
    const entry = this.findActive(token, now);
    if (!entry || entry.expiresAt - now >= this.ttlMs / 2) return false;
    this.store.touch(token, now + this.ttlMs);
    return true;
  }

  private findActive(token: string, now = this.now()): SessionEntry | undefined {
    const entry = this.store.find(token);
    if (entry && now >= entry.expiresAt) {
      this.store.delete(token);
      return undefined;
    }
    return entry;
  }
}
