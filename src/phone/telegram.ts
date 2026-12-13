import { ApiError, object } from '../auth/api';
import { instant, uuid } from './contracts';

declare global {
  interface Window { realsTelegramReturn?: string }
}

export const telegramAttempts = '/me/phone-verification/telegram/attempts';
export const telegramOrigin = 'https://reals-web.pages.dev';
const callbackUri = telegramOrigin + '/phone-verification/telegram/callback';
const storageKey = 'reals:telegram-attempt';
export const restartMessage = 'Volvé a Verificación telefónica en la pestaña original y empezá de nuevo.';
const invalid = () => new ApiError('invalid');
const stateValue = /^[A-Za-z0-9_-]{43}$/;

function single(params: URLSearchParams, name: string, pattern: RegExp) {
  const values = params.getAll(name);
  if (values.length !== 1 || !values[0] || !pattern.test(values[0])) throw invalid();
  return values[0];
}

export function authorization(raw: unknown) {
  if (!object(raw) || typeof raw.attemptId !== 'string' || !uuid.test(raw.attemptId) ||
      typeof raw.authorizationUrl !== 'string' || raw.authorizationUrl.length > 4096 ||
      !raw.authorizationUrl.startsWith('https://oauth.telegram.org/auth?') || raw.authorizationUrl.includes('#')) throw invalid();
  const expiresAt = instant(raw.expiresAt), serverTime = instant(raw.serverTime);
  if (expiresAt === null || serverTime === null || expiresAt <= serverTime) throw invalid();
  const url = new URL(raw.authorizationUrl);
  const p = url.searchParams;
  if (Array.from(p.keys()).some(key => p.getAll(key).length !== 1)) throw invalid();
  const state = single(p, 'state', stateValue);
  single(p, 'nonce', stateValue);
  single(p, 'code_challenge', /^[A-Za-z0-9_-]{43}$/);
  single(p, 'code_challenge_method', /^S256$/);
  single(p, 'response_type', /^code$/);
  single(p, 'client_id', /^[A-Za-z0-9_-]{1,128}$/);
  single(p, 'scope', /^(openid phone|phone openid)$/);
  if (p.get('redirect_uri') !== callbackUri) throw invalid();
  return { attemptId: raw.attemptId, ttl: expiresAt - serverTime, state, url };
}

async function digest(state: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function prepareRedirect(raw: unknown, owner: string, started: number) {
  const { attemptId, ttl, state, url } = authorization(raw);
  if (!owner || owner.length > 256) throw invalid();
  const metadata = { attemptId, owner, deadline: started + ttl, stateHash: await digest(state) };
  return (navigate: (url: string) => void = url => window.location.assign(url)) => {
    if (Date.now() >= metadata.deadline) throw invalid();
    sessionStorage.setItem(storageKey, JSON.stringify(metadata));
    try { navigate(url.href); }
    catch (error) { sessionStorage.removeItem(storageKey); throw error; }
  };
}

function takeMetadata(): unknown {
  const raw = sessionStorage.getItem(storageKey);
  sessionStorage.removeItem(storageKey);
  return raw && raw.length <= 1024 ? JSON.parse(raw) : null;
}

type Callback = { query: string; metadata: unknown; signal: AbortSignal };
let lifetime = new AbortController();
let callback: Callback | null = null;
export function captureReturn() {
  const query = window.realsTelegramReturn;
  delete window.realsTelegramReturn;
  let metadata: unknown;
  try { metadata = takeMetadata(); } catch { metadata = null; }
  lifetime.abort();
  lifetime = new AbortController();
  callback = query === undefined && !metadata ? null : { query: query ?? '', metadata, signal: lifetime.signal };
}
/** The outbound document can be restored by Back without running main again. */
export function abandonRedirect() {
  try {
    if (takeMetadata()) callback = { query: '', metadata: null, signal: lifetime.signal };
  } catch { invalidateReturn(); }
}
export const hasReturn = () => callback !== null;
export function invalidateReturn() {
  lifetime.abort();
  if (callback) callback = { ...callback, query: '', metadata: null };
}
export function takeReturn() {
  const current = callback;
  callback = null;
  return current;
}

export async function correlate(current: Pick<Callback, 'query' | 'metadata'>, owner: string | undefined) {
  const { query, metadata } = current;
  if (!object(metadata) || !owner || owner !== metadata.owner || typeof metadata.attemptId !== 'string' ||
      !uuid.test(metadata.attemptId) || typeof metadata.deadline !== 'number' ||
      !Number.isSafeInteger(metadata.deadline) || typeof metadata.stateHash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(metadata.stateHash) || query.length > 8192 || /%(?![a-fA-F0-9]{2})/.test(query)) throw invalid();
  const params = new URLSearchParams(query);
  const state = single(params, 'state', stateValue);
  if (await digest(state) !== metadata.stateHash || Date.now() >= metadata.deadline) throw invalid();
  if (params.has('error')) {
    single(params, 'error', /^[A-Za-z0-9_-]{1,128}$/);
    if ([...params.keys()].some(key => !['error', 'state', 'error_description'].includes(key)) ||
        params.getAll('error_description').length > 1) throw invalid();
    return null;
  }
  if ([...params.keys()].some(key => key !== 'code' && key !== 'state')) throw invalid();
  const code = single(params, 'code', /^[\x21-\x7e]{1,2048}$/);
  return { path: telegramAttempts + '/' + metadata.attemptId + '/completion', body: { code, state } };
}
