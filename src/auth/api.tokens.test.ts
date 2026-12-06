import { expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './api';
import type { Identity } from './firebase';

const identity = (): Identity => ({ uid: 'firebase-1', emailVerified: false, getIdToken: vi.fn().mockResolvedValue('fake-token'), reload: vi.fn().mockResolvedValue(undefined) });

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function setup() {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
  const token = deferred<string>(), attestation = deferred<string | null>();
  const user = { ...identity(), getIdToken: vi.fn(() => token.promise) };
  const appCheck = vi.fn(() => attestation.promise);
  return { fetcher, token, attestation, user, appCheck, api: new ApiClient(fetcher).withAppCheck(appCheck) };
}

it('starts identity and attestation together and sends both headers only after both resolve', async () => {
  const { api, fetcher, token, attestation, user, appCheck } = setup();
  const request = api.request('/me/profile', new AbortController().signal, user);
  await Promise.resolve();
  // Overlap: the attestation is requested before the identity token has resolved.
  expect(user.getIdToken).toHaveBeenCalledOnce(); expect(appCheck).toHaveBeenCalledWith('ordinary');
  token.resolve('id-token'); await Promise.resolve();
  expect(fetcher).not.toHaveBeenCalled();
  attestation.resolve('attestation');
  await request;
  const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
  expect(headers.get('Authorization')).toBe('Bearer id-token');
  expect(headers.get('X-Firebase-AppCheck')).toBe('attestation');
});

it('fails closed when the identity token fails, even if attestation succeeds, without unhandled rejections', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    const { api, fetcher, token, attestation, user } = setup();
    const request = api.request('/me/profile', new AbortController().signal, user);
    attestation.resolve('attestation');
    token.resolve('   ');
    await expect(request).rejects.toMatchObject({ kind: 'authorization', code: 'INVALID_TOKEN' });
    expect(fetcher).not.toHaveBeenCalled();
    const second = setup();
    const failed = second.api.request('/me/profile', new AbortController().signal, second.user);
    second.token.reject(new Error('identity unavailable'));
    second.attestation.reject(new Error('attestation unavailable'));
    await expect(failed).rejects.toThrow('identity unavailable');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(unhandled).not.toHaveBeenCalled();
    expect(second.fetcher).not.toHaveBeenCalled();
  } finally { process.off('unhandledRejection', unhandled); }
});

it('fails closed when attestation is unavailable after a valid identity token', async () => {
  const { api, fetcher, token, attestation, user } = setup();
  const request = api.request('/admin/reports', new AbortController().signal, user);
  token.resolve('id-token'); attestation.resolve(null);
  await expect(request).rejects.toEqual(expect.objectContaining({ code: 'APP_CHECK_VERIFICATION_UNAVAILABLE' }));
  await expect(request).rejects.toBeInstanceOf(ApiError);
  expect(fetcher).not.toHaveBeenCalled();
});

it('rejects on abort while both acquisitions are pending and never fetches', async () => {
  const { api, fetcher, token, attestation, user } = setup();
  const owner = new AbortController();
  const request = api.request('/me/profile', owner.signal, user);
  owner.abort(new DOMException('Aborted', 'AbortError'));
  await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  token.resolve('id-token'); attestation.resolve('attestation');
  await Promise.resolve();
  expect(fetcher).not.toHaveBeenCalled();
});
