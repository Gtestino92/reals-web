import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { ApiError } from '../auth/api';
import { controllerFixture } from '../chat/fixtures';
import { parseStatus, startableProviders } from './contracts';
import { PhoneVerificationFlow } from './flow';
import { abandonRedirect, authorization, captureReturn, correlate, invalidateReturn, prepareRedirect, takeReturn, telegramAttempts } from './telegram';
import { resolveEnvironment } from '../config/environment';

const attemptId = '00000000-0000-4000-8000-000000000001';
const callbackUri = 'https://reals-web.pages.dev/phone-verification/telegram/callback';
const state = 's'.repeat(43);
const query = '?code=synthetic-code&state=' + state;
const owner = JSON.stringify(['me', 1000]);
const auth = new URL('https://oauth.telegram.org/auth');
auth.search = new URLSearchParams({ state, nonce: 'n'.repeat(43), response_type: 'code', client_id: '123',
  scope: 'openid phone', code_challenge_method: 'S256', code_challenge: 'a'.repeat(43), redirect_uri: callbackUri }).toString();
const attempt = { attemptId, authorizationUrl: auth.href, expiresAt: '2026-12-13T00:01:00Z', serverTime: '2026-12-13T00:00:00Z' };
const original = { available: true, availableProviders: ['FIREBASE', 'TELEGRAM'], verified: true, provider: 'FIREBASE', verifiedAt: attempt.serverTime,
  countryCode: 'AR', lastDigits: '42', supportedCountries: ['AR'], recentAuthenticationRequired: true, recentAuthenticationMaxAgeSeconds: 300, attemptTtlSeconds: 60 };

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubEnv('VITE_PHONE_VERIFICATION_ENABLED', 'true');
  vi.stubEnv('VITE_PHONE_TELEGRAM_ENABLED', 'true');
  sessionStorage.clear();
  captureReturn();
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function outgoing() {
  const navigate = vi.fn();
  (await prepareRedirect(attempt, owner, Date.now()))(navigate);
  expect(navigate).toHaveBeenCalledWith(auth.href);
  const stored = sessionStorage.getItem('reals:telegram-attempt')!;
  expect(Object.keys(JSON.parse(stored)).sort()).toEqual(['attemptId', 'deadline', 'owner', 'stateHash']);
  expect(stored).not.toContain(state);
}
async function incoming(input = query) {
  await outgoing();
  window.realsTelegramReturn = input;
  captureReturn();
  expect(sessionStorage.length).toBe(0);
  expect(window.realsTelegramReturn).toBeUndefined();
}

it('accepts the frozen request and consumes the return exactly once', async () => {
  await incoming();
  await expect(correlate(takeReturn()!, owner)).resolves.toEqual({ path: telegramAttempts + '/' + attemptId + '/completion', body: { code: 'synthetic-code', state } });
  expect(takeReturn()).toBeNull();
});
it.each(['?code=A&code=B&state=' + state, '?code=A&state=x', '?state=' + state, '?code=A&error=denied&state=' + state,
  '?code=%00&state=' + state, query + '&state=x', query + '&token=A'])('rejects malformed return %s', async input => {
  await incoming(input);
  await expect(correlate(takeReturn()!, owner)).rejects.toThrow();
});
it('accepts a fully percent-encoded 2048-character code and rejects a longer code', async () => {
  await incoming('?state=' + state + '&code=' + '%2B'.repeat(2048));
  expect((await correlate(takeReturn()!, owner))?.body.code).toHaveLength(2048);
  await incoming('?state=' + state + '&code=' + 'a'.repeat(2049));
  await expect(correlate(takeReturn()!, owner)).rejects.toThrow();
});

it('rejects missing tab context, changed session, expiry and revocation', async () => {
  window.realsTelegramReturn = query;
  captureReturn();
  await expect(correlate(takeReturn()!, owner)).rejects.toThrow();
  await incoming();
  const current = takeReturn()!;
  await expect(correlate(current, 'other')).rejects.toThrow();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000);
  await expect(correlate(current, owner)).rejects.toThrow();
  await incoming();
  invalidateReturn();
  await expect(correlate(takeReturn()!, owner)).rejects.toThrow();
});
it('turns a bfcache return to the outbound page into an explicit restart', async () => {
  await outgoing();
  abandonRedirect();
  expect(sessionStorage.length).toBe(0);
  await expect(correlate(takeReturn()!, owner)).rejects.toThrow();
});

it.each([true, false])('guards live start by origin and preserves the association (hosted=%s)', async hosted => {
  if (hosted) vi.stubGlobal('location', new URL('https://reals-web.pages.dev'));
  const controller = controllerFixture();
  vi.spyOn(controller, 'primaryAuthentication').mockImplementation(async () => ({ provider: 'password', authTime: Date.now() }));
  const request = vi.spyOn(controller, 'request').mockImplementation(async (_path, _signal, method) => {
    if (method === 'POST') throw new ApiError('attestation');
    return original;
  });
  const flow = new PhoneVerificationFlow(controller, vi.fn(), () => null);
  flow.attach();
  await vi.waitFor(() => expect(flow.snapshot.load).toBe('ready'));
  flow.begin();
  vi.spyOn(window, 'open').mockReturnValue(null);
  flow.submitTelegram();
  if (hosted) expect(flow.snapshot.stage).toBe('telegramFallback');
  flow.submitTelegram(true);
  flow.submitTelegram(true);
  await vi.waitFor(() => expect(flow.snapshot.error).not.toBeNull());
  expect(request.mock.calls.filter(call => call[2] === 'POST')).toEqual(hosted ? [
    [telegramAttempts, expect.any(AbortSignal), 'POST', {}],
  ] : []);
  if (!hosted) expect(flow.snapshot.error?.message).toContain('reals-web.pages.dev');
  expect(flow.snapshot.status?.provider).toBe('FIREBASE');
  expect(sessionStorage.length).toBe(0);
  flow.detach();
});

it('accepts a correlated denial and refuses navigation without storage', async () => {
  await incoming('?error=access_denied&state=' + state);
  await expect(correlate(takeReturn()!, owner)).resolves.toBeNull();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('unavailable'); });
  const navigate = vi.fn();
  const redirect = await prepareRedirect(attempt, owner, Date.now());
  expect(() => redirect(navigate)).toThrow();
  expect(navigate).not.toHaveBeenCalled();
});
it.each(['http://oauth.telegram.org/auth', 'https://oauth.telegram.org.evil.invalid/auth', 'https://x@oauth.telegram.org/auth',
  'https://oauth.telegram.org/auth/', 'https://oauth.telegram.org:444/auth'])('rejects off-contract endpoint %s', endpoint => {
  expect(() => authorization({ ...attempt, authorizationUrl: endpoint + auth.search })).toThrow();
});
it('checks the callback, PKCE, nonce, unique state, timestamps and UUID', () => {
  for (const [key, value] of [['redirect_uri', 'https://elsewhere.invalid/'], ['code_challenge_method', 'plain'], ['nonce', ''], ['scope', 'openid profile']] as const) {
    const url = new URL(auth);
    url.searchParams.set(key, value);
    expect(() => authorization({ ...attempt, authorizationUrl: url.href })).toThrow();
  }
  for (const patch of [{ attemptId: '..' }, { expiresAt: attempt.serverTime }, { authorizationUrl: auth.href + '#' }, { authorizationUrl: auth.href + '&state=x' }])
    expect(() => authorization({ ...attempt, ...patch })).toThrow();
});
it('filters unknown providers, preserves disabled associations and refuses prod activation', () => {
  expect(startableProviders(parseStatus({ ...original, availableProviders: ['UNKNOWN', 'TELEGRAM'] }))).toEqual(['TELEGRAM']);
  vi.stubEnv('VITE_PHONE_TELEGRAM_ENABLED', 'false');
  const status = parseStatus({ ...original, provider: 'TELEGRAM', availableProviders: [] });
  expect(status.provider).toBe('TELEGRAM');
  expect(startableProviders(status)).toEqual([]);
  expect(startableProviders(parseStatus(original))).toEqual(['FIREBASE']);
  expect(() => resolveEnvironment({ VITE_REALS_ENVIRONMENT: 'prod', VITE_PHONE_TELEGRAM_ENABLED: 'true' }, true)).toThrow('VITE_PHONE_TELEGRAM_ENABLED');
});

it.each([
  ['PHONE_NUMBER_MISMATCH', 'número asociado', 422],
  ['PHONE_PROOF_INVALID', 'autorizá a Telegram', 422],
  ['PHONE_NUMBER_ALREADY_ASSOCIATED', 'otro número', 409],
  ['PHONE_VERIFICATION_ATTEMPT_EXPIRED', 'venció', 409],
  ['PHONE_VERIFICATION_ATTEMPT_STALE', 'ya no es válido', 409],
  ['PHONE_VERIFICATION_RATE_LIMITED', '2 minutos', 429],
] as const)('explains %s and reconciles without replay', async (code, message, http) => {
  await incoming();
  const controller = controllerFixture();
  vi.spyOn(controller, 'primaryAuthentication').mockResolvedValue({ provider: 'password', authTime: 1000 });
  const request = vi.spyOn(controller, 'request').mockImplementation(async (_path, _signal, method) => {
    if (method === 'POST') throw new ApiError('backend', http, code, {}, 120);
    return original;
  });
  const flow = new PhoneVerificationFlow(controller, vi.fn(), () => null);
  flow.attach();
  await vi.waitFor(() => expect(flow.snapshot.error?.message).toContain(message));
  expect(request.mock.calls.map(call => call[2] ?? 'GET')).toEqual(['GET', 'POST', 'GET']);
  expect(flow.snapshot.status?.provider).toBe('FIREBASE');
  flow.detach();
});

it.each(['success', 'network', 'attestation', 'reauth'] as const)('consumes one code across attach, resume and %s', async outcome => {
  await incoming();
  const controller = controllerFixture();
  vi.spyOn(controller, 'primaryAuthentication').mockResolvedValue({ provider: 'password', authTime: 1000 });
  vi.spyOn(controller, 'reauthenticatePrimary').mockResolvedValue();
  const request = vi.spyOn(controller, 'request').mockImplementation(async (_path, _signal, method, body) => {
    if (method !== 'POST') return original;
    expect(body).toEqual({ state, code: 'synthetic-code' });
    if (outcome === 'success') return { ...original, provider: 'TELEGRAM' };
    if (outcome === 'reauth') throw new ApiError('authorization', 403, 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED');
    throw new ApiError(outcome);
  });
  const flow = new PhoneVerificationFlow(controller, vi.fn(), () => null);
  flow.attach()();
  flow.attach();
  await vi.waitFor(() => expect(request.mock.calls.filter(call => call[2] === 'POST')).toHaveLength(1));
  if (outcome === 'reauth') {
    expect(flow.snapshot.stage).toBe('reauth');
    flow.reauthenticate('synthetic');
    await vi.waitFor(() => expect(flow.snapshot.stage).toBe('editing'));
  } else {
    expect(flow.snapshot.status?.provider).toBe(outcome === 'success' ? 'TELEGRAM' : 'FIREBASE');
    if (outcome === 'network') expect(flow.snapshot.notice).toContain('No pudimos confirmar');
    if (outcome === 'attestation') expect(flow.snapshot.error?.message).toBeTruthy();
  }
  flow.resume();
  flow.detach();
  flow.attach();
  expect(request.mock.calls.filter(call => call[2] === 'POST')).toHaveLength(1);
  flow.detach();
});
