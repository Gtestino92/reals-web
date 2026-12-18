import { AttestationDiagnostic } from './attestation';
import type { AppCheckTokenProvider } from './appCheck';
import { resolveEnvironment } from '../config/environment';
import type { TabOwnershipManager } from '../tabs/TabOwnershipManager';
import { maxRetryAfterSeconds } from './errors';
import type { Identity } from './firebase';
export type CounterpartAudioAccess = 'UNKNOWN' | 'ALLOWED' | 'RESTRICTED';
export type HistoryAccessListener = (access: CounterpartAudioAccess) => void;
export function historyAudioAccess(headers: Headers): CounterpartAudioAccess {
  const value = headers.get('X-Reals-Counterpart-Audio-Access');
  return value === 'ALLOWED' || value === 'RESTRICTED' ? value : 'UNKNOWN';
}
export class ApiError extends Error {
  constructor(public readonly kind: 'network' | 'invalid' | 'authorization' | 'attestation' | 'backend', public readonly status = 0, public readonly code = '', public readonly detail: { error?: string; message?: string; expiresAt?: string } = {}, public readonly retryAfterSeconds?: number, public readonly attestation?: AttestationDiagnostic) {
    super(kind);
  }
}
function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || !/^[0-9]+$/.test(value.trim())) return undefined;
  const seconds = Number(value.trim());
  return Number.isSafeInteger(seconds) && seconds <= maxRetryAfterSeconds ? seconds : undefined;
}
export function object(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) { signal.removeEventListener('abort', abort); abort(); }
  });
}
// These private reads depend on the API's Cache-Control: no-store response contract.
const protectedReads = new Set([
  '/me/bootstrap', '/me/home/snapshot', '/me', '/me/profile', '/me/profile/photos', '/me/profile/affinity-answers', '/me/profile/question-answers',
  '/me/home', '/me/home/status', '/me/home/pending', '/matchmaking/queue', '/me/legal-status', '/me/shared-contacts',
]);
const participantReads = [
  /^\/matches\/[\w-]+(?:\/(?:chat|visual-profile|personal-messages\/partner))?$/,
  /^\/connections\/[\w-]+(?:\/(?:chat|second-chat\/status|scheduling-snapshot|negotiation|proposals|scheduling-availability))?$/,
  /^\/chats\/[\w-]+(?:\/(?:exit-requests|messages(?:\/[\w-]+\/audio-url)?))?$/,
];
export class ApiClient {
  constructor(
    private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly ownership?: TabOwnershipManager,
    private readonly appCheckToken?: AppCheckTokenProvider,
    private readonly environment = resolveEnvironment(import.meta.env),
  ) {}
  withOwnership(ownership?: TabOwnershipManager) { return new ApiClient(this.fetcher, ownership, this.appCheckToken, this.environment); }
  withAppCheck(provider?: AppCheckTokenProvider) { return new ApiClient(this.fetcher, this.ownership, provider, this.environment); }
  async request(path: string, signal: AbortSignal, user?: Identity, method = 'GET', body?: unknown, expectedStatus?: number, refreshInvalidToken = true, adminGrant?: string, onHistoryAccess?: HistoryAccessListener, contactRevision?: string): Promise<unknown> {
    this.ownership?.assert();
    if (this.ownership) signal = AbortSignal.any([signal, this.ownership.signal]);
    const route = path.split('?', 1)[0] ?? '';
    const history = method === 'GET' && /^\/chats\/[^/]+\/messages(?:\/[^/]+\/audio-url)?$/.test(route ?? '');
    const telegramStart = method === 'POST' && route === '/me/phone-verification/telegram/attempts';
    const telegramExchange = method === 'POST' && /^\/me\/phone-verification\/telegram\/attempts\/[^/]+\/completion$/.test(route);
    const musicWrite = method !== 'GET' && route.startsWith('/me/profile/favorite-song');
    const telegram = telegramStart || telegramExchange;
    if (telegram && !user) throw new ApiError('authorization', 401, 'INVALID_TOKEN');
    if (telegram && !this.appCheckToken) throw new ApiError('attestation', 0, 'APP_CHECK_NOT_CONFIGURED');
    const sharedContacts = route === '/me/shared-contacts' || route?.startsWith('/me/shared-contacts/');
    const administrative = route === '/admin' || route === '/admin-auth' || path.startsWith('/admin/') || path.startsWith('/admin-auth/');
    const privateRead = method === 'GET' && (history ||
      /^\/connections\/[^/]+\/scheduling-snapshot$/.test(path) ||
      /^\/matches\/[^/]+(?:\/visual-profile|\/personal-messages\/partner)?$/.test(path));
    const ordinaryRead = user && method === 'GET' && !adminGrant &&
      (protectedReads.has(route) || participantReads.some(pattern => pattern.test(route)));
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      const headers: Record<string, string> = {};
      if (contactRevision !== undefined && method === 'PUT' && (path === '/me/shared-contacts/consent' || path === '/me/shared-contacts/selection' || path === '/me/shared-contacts/selection/additions')) {
        headers['X-Contact-Revision'] = contactRevision;
      }
      // Identity and attestation are independent, so both start before either is awaited. They are
      // still consumed in this order with unchanged validation: either failure rejects the request
      // before any fetch (fail-closed), and abort applies to both. The no-op handlers only prevent an
      // unhandled rejection of the second promise when the first one fails.
      const identity = user ? abortable(user.getIdToken(attempt === 1), signal) : null;
      const appCheck = this.appCheckToken && path !== '/ping' && !path.startsWith('/local-dev/')
        ? abortable(this.appCheckToken(administrative ? 'administrative' : telegram ? 'phone-verification' : 'ordinary'), signal) : null;
      identity?.catch(() => {}); appCheck?.catch(() => {});
      if (identity) {
        const token = await identity;
        if (!token.trim()) throw new ApiError('authorization', 401, 'INVALID_TOKEN');
        headers.Authorization = `Bearer ${token}`;
      }
      if (appCheck) {
        const attestation = await appCheck;
        if (attestation !== null && attestation.trim()) headers['X-Firebase-AppCheck'] = attestation;
        else if (attestation !== null || administrative || telegram || this.environment.name !== 'local') throw new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, new AttestationDiagnostic('empty'));
      }
      if (adminGrant && administrative) headers['X-Reals-Admin-Grant'] = adminGrant;
      signal.throwIfAborted();
      const multipart = body instanceof FormData;
      if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
      let response: Response;
      try {
        response = await this.fetcher(`${this.environment.apiOrigin}/api${path}`, {
          method, signal, headers, credentials: 'omit',
          ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
          ...(user || administrative || privateRead ? { cache: ordinaryRead ? 'default' : 'no-store' } : {}),
          ...(administrative || telegram || sharedContacts || headers['X-Firebase-AppCheck'] ? { redirect: 'error' } : {}),
        });
      }
      catch { signal.throwIfAborted(); throw new ApiError('network'); }
      signal.throwIfAborted();
      if (!response.ok) {
        const retryAfter = parseRetryAfter(response.headers.get('Retry-After'));
        let raw: unknown;
        try { raw = await response.json(); } catch { signal.throwIfAborted(); throw new ApiError('invalid', response.status, '', {}, retryAfter); }
        signal.throwIfAborted();
        if (!object(raw) || typeof raw.code !== 'string') throw new ApiError('invalid', response.status, '', {}, retryAfter);
        if (response.status === 401 && raw.code === 'INVALID_TOKEN' && user && attempt === 0 && refreshInvalidToken && !administrative && !telegramExchange && !musicWrite) continue;
        throw new ApiError(response.status === 401 || response.status === 403 ? 'authorization' : 'backend', response.status, raw.code, {
          ...(typeof raw.error === 'string' ? { error: raw.error } : {}),
          ...(typeof raw.message === 'string' ? { message: raw.message } : {}),
          ...(typeof raw.expiresAt === 'string' ? { expiresAt: raw.expiresAt } : {}),
        }, retryAfter);
      }
      if (history) onHistoryAccess?.(historyAudioAccess(response.headers));
      const requiredStatus = telegramStart ? 201 : telegramExchange || route === '/me/matchmaking-preferences' ? 200 : expectedStatus;
      if (requiredStatus !== undefined && response.status !== requiredStatus) throw new ApiError('invalid', response.status);
      if ((method === 'DELETE' && path === '/me' && response.status === 200) || response.status === 202 || response.status === 204) return undefined;
      try { const result: unknown = await response.json(); signal.throwIfAborted(); return result; } catch { signal.throwIfAborted(); throw new ApiError('invalid', response.status); }
    }
    throw new ApiError('invalid');
  }
}
export interface BackendUser { id: string; status: 'ACTIVE' | 'DELETED'; deletedAt?: string | null; deletionFinalizesAt?: string | null }
export interface Profile { countryCode?: string | null; id: string; userId: string; status: 'DRAFT' | 'ACTIVE' | 'INACTIVE' }
export function parseUser(raw: unknown): BackendUser {
  if (!object(raw) || typeof raw.id !== 'string' || !raw.id || (raw.status !== 'ACTIVE' && raw.status !== 'DELETED')) throw new ApiError('invalid');
  const date = (value: unknown): string | null => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) return null;
    // Date.parse normalizes impossible calendar dates such as February 31.
    const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
    return day.toISOString().slice(0, 10) === value.slice(0, 10) ? value : null;
  };
  return { id: raw.id, status: raw.status, ...(raw.status === 'DELETED' ? { deletedAt: date(raw.deletedAt), deletionFinalizesAt: date(raw.deletionFinalizesAt) } : {}) };
}
export function parseProfile(raw: unknown, userId: string): Profile {
  if (!object(raw) || typeof raw.id !== 'string' || !raw.id || raw.userId !== userId || (raw.status !== 'DRAFT' && raw.status !== 'ACTIVE' && raw.status !== 'INACTIVE')) throw new ApiError('invalid');
  return { id: raw.id, userId, status: raw.status, ...(typeof raw.countryCode === 'string' ? { countryCode: raw.countryCode } : {}) };
}
export class DeletedAccountError extends ApiError {
  constructor(public readonly account: BackendUser) { super('backend', 403, 'ACCOUNT_PENDING_DELETION'); }
}
