import { bootstrap } from './bootstrap';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './api';
import type { Identity } from './firebase';
const account = { id: 'user-1', status: 'ACTIVE' };
const profile = { id: 'profile-1', userId: 'user-1', status: 'DRAFT', countryCode: 'AR' };
const sample = { account, profile, legalStatus: { requirementsSatisfied: true, documents: [] }, currentDocuments: { documents: [] } };
export function identity(): Identity { return { uid: 'firebase-1', emailVerified: false, getIdToken: vi.fn().mockResolvedValue('fake-token'), reload: vi.fn().mockResolvedValue(undefined) }; }
const response = (body: unknown, status = 200) => new Response(status === 204 || status === 202 ? null : JSON.stringify(body), { status });
const failure = (status: number, code: string) => response({ code, error: 'Forbidden', message: 'private server detail', expiresAt: 'tomorrow' }, status);
function harness(...responses: Response[]) {
  const fetcher = vi.fn<typeof fetch>();
  responses.forEach(item => fetcher.mockResolvedValueOnce(item));
  return { fetcher, api: new ApiClient(fetcher), user: identity(), signal: new AbortController().signal };
}
it.each([
  ['GET', '/me/shared-contacts', 'error'],
  ['PUT', '/me/shared-contacts/consent', 'error'],
  ['PUT', '/me/shared-contacts/selection', 'error'],
  ['PUT', '/me/shared-contacts/selection/additions', 'error'],
  ['DELETE', '/me/shared-contacts/consent', 'error'],
  ['DELETE', '/me/shared-contacts/selection', 'error'],
  ['GET', '/me/profile', undefined],
  ['GET', '/me/shared-contacts-preview', undefined],
  ['GET', '/admin-auth/status', 'error'],
])('applies the destination policy for %s %s', async (method, path, redirect) => {
  const { api, fetcher, user, signal } = harness(response({}));
  await api.request(path!, signal, user, method);
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api' + path);
  expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe(redirect);
});
it('requires a primary session and an App Check token even for a local Telegram start', async () => {
  const { api, user, fetcher, signal } = harness(response({}, 201));
  const path = '/me/phone-verification/telegram/attempts';
  await expect(api.request(path, signal, undefined, 'POST')).rejects.toMatchObject({ kind: 'authorization' });
  await expect(api.request(path, signal, user, 'POST')).rejects.toMatchObject({ kind: 'attestation' });
  await expect(api.withAppCheck(async () => null).request(path, signal, user, 'POST')).rejects.toMatchObject({ kind: 'attestation' });
  expect(fetcher).not.toHaveBeenCalled();
});

it('posts a Telegram exchange once with primary bearer, attestation and no-store', async () => {
  const { api, user, fetcher, signal } = harness(failure(401, 'INVALID_TOKEN'), response(account));
  const client = api.withAppCheck(async () => 'synthetic-check');
  const path = '/me/phone-verification/telegram/attempts/00000000-0000-4000-8000-000000000001/completion';
  const body = { code: 'synthetic-code', state: 'synthetic-state' };
  await expect(client.request(path, signal, user, 'POST', body)).rejects.toMatchObject({ status: 401 });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(body), cache: 'no-store', redirect: 'error',
    headers: { Authorization: 'Bearer fake-token', 'X-Firebase-AppCheck': 'synthetic-check' } });
  await expect(client.request('/me/phone-verification/telegram/attempts', signal, user, 'POST', { phoneNumber: '+5491100000042' })).rejects.toMatchObject({ kind: 'invalid' });
});

it('delivers only history access on success after token refresh and keeps the JSON return contract', async () => {
  const success = Response.json([], {headers:{'X-Reals-Counterpart-Audio-Access':'RESTRICTED'}});
  const {api, user, fetcher, signal} = harness(failure(401,'INVALID_TOKEN'),success,response(account));
  const observe = vi.fn();
  const client = api.withAppCheck(async () => 'synthetic-check');
  await expect(client.request('/chats/c/messages?limit=500',signal,user,'GET',undefined,undefined,true,undefined,observe)).resolves.toEqual([]);
  expect(observe).toHaveBeenCalledExactlyOnceWith('RESTRICTED');
  expect(user.getIdToken).toHaveBeenLastCalledWith(true);
  expect(fetcher.mock.calls.map(([,init]) => init?.cache)).toEqual(['default','default']);
  await expect(client.request('/me',signal,user)).resolves.toEqual(account);
  expect(fetcher.mock.lastCall?.[1]?.cache).toBe('default');
});
it('refreshes credentials for the same private resource across accounts while preserving public requests', async () => {
  const { api, user, fetcher, signal } = harness(response([]), response([]), response({}));
  const next = { ...user, uid: 'firebase-2', getIdToken: vi.fn().mockResolvedValue('next-token') };
  await api.request('/me/profile/photos', signal, user);
  await api.request('/me/profile/photos', signal, next);
  await api.request('/ping', signal);
  expect(fetcher.mock.calls.map(([, init]) => [init?.cache, new Headers(init?.headers).get('Authorization')])).toEqual([
    ['default', 'Bearer fake-token'], ['default', 'Bearer next-token'], [undefined, null],
  ]);
});
it('fetches the scheduling snapshot once with default request caching', async () => {
  const { api, user, fetcher, signal } = harness(response({}));
  await api.request('/connections/c/scheduling-snapshot',signal,user);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/api\/connections\/c\/scheduling-snapshot$/),expect.objectContaining({method:'GET',cache:'default'}));
});
it.each([
  ['/me/bootstrap', 'GET', 'default'],
  ['/me/home/snapshot', 'GET', 'default'],
  ['/me/home/status', 'GET', 'default'],
  ['/matchmaking/queue', 'GET', 'default'],
  ['/me/legal-status', 'GET', 'default'],
  ['/matches/m/visual-profile', 'GET', 'default'],
  ['/matches/m/chat', 'GET', 'default'],
  ['/connections/c/second-chat/status', 'GET', 'default'],
  ['/chats/c', 'GET', 'default'],
  ['/chats/c/messages/m/audio-url', 'GET', 'default'],
  ['/me/shared-contacts', 'GET', 'default'],
  ['/me/home', 'POST', 'no-store'],
  ['/admin/status', 'GET', 'no-store'],
  ['/me/local-dev/status', 'GET', 'no-store'],
  ['/me/unknown', 'GET', 'no-store'],
] as const)('selects the cache policy for %s %s', async (path, method, cache) => {
  const { api, fetcher, user, signal } = harness(response({}));
  await api.request(path, signal, user, method);
  expect(fetcher.mock.lastCall?.[1]?.cache).toBe(cache);
});
describe('remote API routing', () => {
  const railwayOrigin = 'https://reals-backend-dev.up.railway.app';
  function remote(name: 'dev' | 'prod', origin = `${railwayOrigin}/`) {
    vi.stubEnv('DEV', false);
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_REALS_ENVIRONMENT', name);
    vi.stubEnv('VITE_API_BASE_URL', origin);
    vi.stubEnv('VITE_FIREBASE_APP_CHECK_DEBUG', 'false');
    vi.stubEnv('VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION', 'false');
  }
  afterEach(() => vi.unstubAllEnvs());

  it.each(['dev', 'prod'] as const)('keeps the %s destination across both client clones and a token refresh', async name => {
    remote(name);
    const { api, fetcher, user, signal } = harness(failure(401, 'INVALID_TOKEN'), response(account));
    vi.stubEnv('VITE_API_BASE_URL', '');
    const tokens = vi.fn().mockResolvedValue('synthetic-app-check');
    const client = api.withAppCheck(tokens).withOwnership();
    await expect(client.request('/me', signal, user)).resolves.toEqual(account);
    expect(user.getIdToken).toHaveBeenNthCalledWith(1, false);
    expect(user.getIdToken).toHaveBeenNthCalledWith(2, true);
    expect(tokens).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls).toEqual(Array(2).fill([`${railwayOrigin}/api/me`, expect.objectContaining({
      signal, credentials: 'omit', headers: { Authorization: 'Bearer fake-token', 'X-Firebase-AppCheck': 'synthetic-app-check' },
    })]));
  });

  it('preserves multipart, admin grant, and Retry-After on a remote request', async () => {
    remote('dev');
    const { api, fetcher, user, signal } = harness(new Response('{"code":"RATE_LIMIT_EXCEEDED"}', {
      status: 429, headers: { 'Retry-After': '5' },
    }));
    const body = new FormData();
    body.append('file', new File(['test'], 'fixture.jpg'));
    const client = api.withOwnership().withAppCheck(async () => 'synthetic-app-check');
    await expect(client.request('/admin/photos', signal, user, 'POST', body, undefined, true, 'synthetic-grant'))
      .rejects.toMatchObject({ kind: 'backend', status: 429, code: 'RATE_LIMIT_EXCEEDED', retryAfterSeconds: 5 });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${railwayOrigin}/api/admin/photos`, {
      method: 'POST', signal, body, credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer fake-token', 'X-Firebase-AppCheck': 'synthetic-app-check', 'X-Reals-Admin-Grant': 'synthetic-grant' },
    });
  });

  it('rejects missing remote routing and stops an aborted remote request before fetch', async () => {
    remote('prod', '');
    const fetcher = vi.fn<typeof fetch>();
    expect(() => new ApiClient(fetcher)).toThrow('VITE_API_BASE_URL');
    remote('prod');
    const controller = new AbortController();
    const api = new ApiClient(fetcher).withAppCheck(async () => { controller.abort(); return 'obsolete'; });
    await expect(api.request('/me', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
describe('backend contracts', () => {
  it.each(['ACCOUNT_PROVISIONING_LIMIT_EXCEEDED', 'RATE_LIMIT_EXCEEDED'])('parses 429 %s without retrying or refreshing the token', async code => {
    const { api, fetcher, user, signal } = harness(new Response(JSON.stringify({ code, error: 'Too Many Requests', message: 'private diagnostic' }), { status: 429, headers: { 'Retry-After': '120' } }));
    await expect(api.request('/me/provision', signal, user, 'POST')).rejects.toMatchObject({ kind: 'backend', status: 429, code, retryAfterSeconds: 120, detail: { error: 'Too Many Requests' } });
    expect(fetcher).toHaveBeenCalledOnce(); expect(user.getIdToken).toHaveBeenCalledExactlyOnceWith(false);
  });
  it.each([
    [null, undefined], ['', undefined], ['0', 0], ['1', 1], ['0009', 9], [' 120 ', 120], ['604800', 604800], ['31536000', 31536000],
    ['-1', undefined], ['-0', undefined], ['+1', undefined], ['1.5', undefined], ['NaN', undefined], ['Infinity', undefined], ['1e3', undefined],
    ['30 seconds', undefined], ['60, 30', undefined], ['Wed, 21 Oct 2026 07:28:00 GMT', undefined], ['31536001', undefined], ['9007199254740992', undefined], ['9'.repeat(100), undefined],
  ])('safely handles Retry-After %j as %j', async (header, expected) => {
    const headers = new Headers(); if (header !== null) headers.set('Retry-After', String(header));
    const h = harness(new Response(JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED' }), { status: 429, headers }));
    await expect(h.api.request('/me', h.signal, h.user)).rejects.toMatchObject({ status: 429, retryAfterSeconds: expected });
    expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it('retains retry metadata on malformed error JSON without treating it as a successful DTO', async () => {
    const h = harness(new Response('not json', { status: 429, headers: { 'Retry-After': '5' } }));
    await expect(h.api.request('/me', h.signal, h.user)).rejects.toMatchObject({ kind: 'invalid', status: 429, retryAfterSeconds: 5 });
  });
  it('propagates provisioning quota failure before fetching a profile or running local verification', async () => {
    const h = harness(failure(404, 'USER_NOT_FOUND'), new Response(JSON.stringify({ code: 'ACCOUNT_PROVISIONING_LIMIT_EXCEEDED' }), { status: 429 }));
    await expect(bootstrap(h.api, h.user, h.signal, true)).rejects.toMatchObject({ status: 429, code: 'ACCOUNT_PROVISIONING_LIMIT_EXCEEDED' });
    expect(h.fetcher.mock.calls.map(([path]) => path)).toEqual(['/api/me/bootstrap', '/api/me/provision']); expect(h.user.reload).not.toHaveBeenCalled();
  });
  it('ignores Retry-After on successful responses and preserves successful bodies', async () => {
    const h = harness(new Response(JSON.stringify(account), { headers: { 'Retry-After': '120' } }));
    await expect(h.api.request('/me', h.signal, h.user)).resolves.toEqual(account);
  });
  it('accepts the empty 200 recoverable-deletion response without requiring JSON', async () => {
    const { api, user, signal, fetcher } = harness(new Response(null, { status: 200 }));
    await expect(api.request('/me', signal, user, 'DELETE')).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('calls default native fetch with the global receiver', async () => {
    const nativeFetch = vi.fn(function (this: unknown, ...args: Parameters<typeof fetch>) {
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      expect(args[0]).toBe('/api/me');
      return Promise.resolve(response(account));
    });
    vi.stubGlobal('fetch', nativeFetch);
    try {
      const api = new ApiClient();
      await expect(api.request('/me', new AbortController().signal, identity())).resolves.toEqual(account);
      expect(nativeFetch).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('loads active user/profile with bearer and relative URLs', async () => {
    const h = harness(response(sample));
    expect(await bootstrap(h.api, h.user, h.signal, false)).toEqual({ account, profile, legalSample: { satisfied: true, documents: [] } });
    expect(h.fetcher).toHaveBeenCalledWith('/api/me/bootstrap', expect.objectContaining({ headers: { Authorization: 'Bearer fake-token' }, credentials: 'omit' }));
  });
  it.each([[404, 'USER_NOT_FOUND'], [403, 'ACCESS_DENIED']])('provisions only missing user %s/%s', async (status, code) => {
    const h = harness(failure(Number(status), String(code)), response(account), response({ ...sample, profile: null }));
    expect((await bootstrap(h.api, h.user, h.signal, false)).profile).toBeNull();
    expect(h.fetcher.mock.calls.map(call => call[0])).toEqual(['/api/me/bootstrap', '/api/me/provision', '/api/me/bootstrap']);
    expect(h.fetcher.mock.calls[1]?.[1]?.method).toBe('POST');
  });
  it.each(['FORBIDDEN', 'ACCOUNT_PENDING_DELETION', 'ACCOUNT_TEMPORARILY_BANNED', 'ACCOUNT_PERMANENTLY_BANNED', 'AUTH_METHOD_NOT_ALLOWED', 'EMAIL_ALREADY_LINKED_TO_DIFFERENT_FIREBASE_USER'])('never provisions for %s', async code => {
    const h = harness(failure(403, code));
    await expect(bootstrap(h.api, h.user, h.signal, false)).rejects.toMatchObject({ code });
    expect(h.fetcher).toHaveBeenCalledTimes(1);
  });
  it('refreshes once only on INVALID_TOKEN including authorized mutation', async () => {
    const h = harness(failure(401, 'INVALID_TOKEN'), failure(401, 'INVALID_TOKEN'));
    await expect(h.api.request('/me/provision', h.signal, h.user, 'POST')).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    expect(h.user.getIdToken).toHaveBeenNthCalledWith(1, false);
    expect(h.user.getIdToken).toHaveBeenNthCalledWith(2, true);
    expect(h.fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not refresh arbitrary authorization failures', async () => {
    const h = harness(failure(401, 'AUTH_METHOD_NOT_ALLOWED'));
    await expect(h.api.request('/me', h.signal, h.user)).rejects.toMatchObject({ kind: 'authorization' });
    expect(h.user.getIdToken).toHaveBeenCalledTimes(1);
  });
  it('distinguishes network, malformed JSON and domain errors', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(new Response('bad')).mockResolvedValueOnce(failure(409, 'CONFLICT'));
    const api = new ApiClient(fetcher); const signal = new AbortController().signal;
    await expect(api.request('/me', signal)).rejects.toMatchObject({ kind: 'network' });
    await expect(api.request('/me', signal)).rejects.toMatchObject({ kind: 'invalid' });
    await expect(api.request('/me', signal)).rejects.toMatchObject({ kind: 'backend', detail: { expiresAt: 'tomorrow' } });
  });
  it.each([{}, { id: 'x' }, { id: 'x', status: 'UNKNOWN' }])('rejects malformed user %j', async raw => {
    const h = harness(response({ ...sample, account: raw })); await expect(bootstrap(h.api, h.user, h.signal, false)).rejects.toBeInstanceOf(ApiError);
  });
  it('rejects deleted account before loading profile', async () => {
    const h = harness(response({ account: { ...account, status: 'DELETED' }, profile: null, legalStatus: null, currentDocuments: null }));
    await expect(bootstrap(h.api, h.user, h.signal, false)).rejects.toMatchObject({ code: 'ACCOUNT_PENDING_DELETION' });
    expect(h.fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects malformed/cross-account profile', async () => {
    const h = harness(response({ ...sample, profile: { ...profile, userId: 'other' } }));
    await expect(bootstrap(h.api, h.user, h.signal, false)).rejects.toMatchObject({ kind: 'invalid' });
  });
  it('verifies locally after profile, reloads then forces token refresh', async () => {
    const h = harness(response({ ...sample, profile: null }), response(null, 204));
    vi.mocked(h.user.reload).mockImplementation(async () => { Object.defineProperty(h.user, 'emailVerified', { value: true, configurable: true }); });
    await bootstrap(h.api, h.user, h.signal, true);
    expect(h.fetcher.mock.calls[1]?.[0]).toBe('/api/me/local-dev/email-verification');
    expect(h.fetcher.mock.calls[1]?.[1]?.body).toBeUndefined();
    expect(h.user.reload).toHaveBeenCalledOnce();
    expect(h.user.getIdToken).toHaveBeenLastCalledWith(true);
  });
  it('local verification fails recoverably if Firebase remains unverified', async () => {
    const h = harness(response(sample), response(null, 204));
    await expect(bootstrap(h.api, h.user, h.signal, true)).rejects.toMatchObject({ code: 'LOCAL_VERIFICATION_FAILED' });
  });
  it('disabled/already verified never calls helper', async () => {
    for (const enabled of [false, true]) {
      const h = harness(response(sample)); Object.defineProperty(h.user, 'emailVerified', { value: enabled, configurable: true });
      await bootstrap(h.api, h.user, h.signal, enabled); expect(h.fetcher).toHaveBeenCalledTimes(1);
    }
  });
  it('does not fetch after cancellation while getting token', async () => {
    const h = harness(); const abort = new AbortController();
    vi.mocked(h.user.getIdToken).mockImplementation(async () => { abort.abort(); return 'token'; });
    await expect(h.api.request('/me', abort.signal, h.user)).rejects.toMatchObject({ name: 'AbortError' });
    expect(h.fetcher).not.toHaveBeenCalled();
  });
});
it.each(['ACCOUNT_DELETED', 'ACCOUNT_TEMPORARILY_BANNED', 'AUTH_METHOD_NOT_ALLOWED'])('does not mistake a 404 %s for a missing backend user', async code => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code }), { status: 404 }));
  await expect(bootstrap(new ApiClient(fetcher), identity(), new AbortController().signal, false)).rejects.toMatchObject({ code });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('does not mistake account errors on profile for missing profile', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ code: 'ACCOUNT_DELETED' }), { status: 404 }));
  await expect(bootstrap(new ApiClient(fetcher), identity(), new AbortController().signal, false)).rejects.toMatchObject({ code: 'ACCOUNT_DELETED' });
});
it('successful retry installs refreshed bearer only after INVALID_TOKEN', async () => {
  const user = identity(); vi.mocked(user.getIdToken).mockResolvedValueOnce('old').mockResolvedValueOnce('fresh');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ code: 'INVALID_TOKEN' }), { status: 401 })).mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u', status: 'ACTIVE' })));
  await expect(new ApiClient(fetcher).request('/me', new AbortController().signal, user)).resolves.toMatchObject({ id: 'u' });
  expect(fetcher.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: 'Bearer fresh' });
});
it('reset never retries unauthorized responses', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ code: 'INVALID_TOKEN' }), { status: 401 }));
  await expect(new ApiClient(fetcher).request('/auth/password-reset', new AbortController().signal, undefined, 'POST', { email: 'fake@example.com' }, 202)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  expect(fetcher).toHaveBeenCalledOnce();
});

it.each([
  { ...sample, profile: undefined }, { ...sample, profile: { ...profile, countryCode: null } },
  { ...sample, legalStatus: { requirementsSatisfied:false, documents:[] } },
  { ...sample, currentDocuments: null }, { ...sample, account: { ...account, status:'DELETED' } },
])('rejects malformed bootstrap fields without provisioning or legacy reads', async raw => {
  const h = harness(response(raw));
  await expect(bootstrap(h.api, h.user, h.signal, false)).rejects.toMatchObject({ kind:'invalid' });
  expect(h.fetcher.mock.calls.map(([path]) => path)).toEqual(['/api/me/bootstrap']);
});

it('authenticates phone verification with the primary token and carries the phone proof only in the body', async () => {
  const status = { available: true, verified: false, provider: null, verifiedAt: null, countryCode: null, lastDigits: null, supportedCountries: ['AR'], recentAuthenticationRequired: false, recentAuthenticationMaxAgeSeconds: 300, attemptTtlSeconds: 600 };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response(status)).mockResolvedValueOnce(response(status));
  const appCheck = vi.fn(async () => 'fake-attestation');
  const api = new ApiClient(fetcher, undefined, appCheck, { name: 'dev', apiOrigin: 'https://api.reals-fixture.app', legalDocumentOrigin: null });
  const user = identity(), signal = new AbortController().signal;
  const path = '/me/phone-verification/attempts/00000000-0000-4000-8000-000000000001/completion';
  await api.request(path, signal, user, 'POST', { idToken: 'fake-secondary-proof' });
  await api.request('/me/phone-verification', signal, user);
  const [[url, init], [, read]] = fetcher.mock.calls as [[string, RequestInit], [string, RequestInit]];
  expect(url).toBe(`https://api.reals-fixture.app/api${path}`);
  expect(init.headers).toEqual({ Authorization: 'Bearer fake-token', 'X-Firebase-AppCheck': 'fake-attestation', 'Content-Type': 'application/json' });
  expect(init.body).toBe('{"idToken":"fake-secondary-proof"}');
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error' });
  expect(read).toMatchObject({ method: 'GET', cache: 'no-store' });
  expect(appCheck).toHaveBeenCalledWith('ordinary');
});

it('sends an authenticated single-boolean matchmaking preference and requires HTTP 200', async () => {
  const state = { verifiedPhonePreferenceAvailable: true, preferVerifiedPhone: false };
  const { api, user, signal, fetcher } = harness(response(state), response(state, 201));
  const client = api.withAppCheck(async () => 'synthetic-check');
  const path = '/me/matchmaking-preferences';
  await expect(client.request(path, signal, user, 'PUT', { preferVerifiedPhone: false })).resolves.toEqual(state);
  expect(fetcher.mock.calls[0]).toEqual(['/api/me/matchmaking-preferences', expect.objectContaining({
    method: 'PUT', body: '{"preferVerifiedPhone":false}', headers: {
      Authorization: 'Bearer fake-token', 'X-Firebase-AppCheck': 'synthetic-check', 'Content-Type': 'application/json',
    },
  })]);
  await expect(client.request(path, signal, user)).rejects.toMatchObject({ kind: 'invalid', status: 201 });
});
