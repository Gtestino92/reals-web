import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersion, runningBuild, VERSION_CHECK_TIMEOUT_MS } from './versionCheck';

const build = `${'a'.repeat(40)}-0123456789abcdef`;
const marker = (overrides: Record<string, unknown> = {}) => JSON.stringify({ schema: 1, environment: 'dev', build, ...overrides });
const response = (body: string, init: ResponseInit & { contentType?: string } = {}) =>
  new Response(body, { status: init.status ?? 200, headers: { 'Content-Type': init.contentType ?? 'application/json' } });
afterEach(() => { vi.useRealTimers(); });

describe('running build', () => {
  const hosted = { DEV: false, PROD: true, VITE_REALS_ENVIRONMENT: 'dev', VITE_REALS_BUILD_ID: build };
  it('is enabled only for a compiled dev/prod build with a valid identity', () => {
    expect(runningBuild(hosted)).toEqual({ build, environment: 'dev' });
    expect(runningBuild({ ...hosted, VITE_REALS_ENVIRONMENT: 'prod' })).toEqual({ build, environment: 'prod' });
  });
  it.each([
    ['ordinary local Vite development', { ...hosted, DEV: true, PROD: false, VITE_REALS_ENVIRONMENT: 'local' }],
    ['a build without a deployed identity', { ...hosted, VITE_REALS_BUILD_ID: '' }],
    ['a malformed identity', { ...hosted, VITE_REALS_BUILD_ID: 'abc' }],
    ['an unknown environment', { ...hosted, VITE_REALS_ENVIRONMENT: 'staging' }],
  ])('is disabled for %s', (_name, env) => { expect(runningBuild(env)).toBeNull(); });
});

describe('version read', () => {
  it('reads the same-origin marker without credentials, cache, redirects or referrer', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(marker()));
    await expect(readVersion('dev', new AbortController().signal, fetcher)).resolves.toEqual({ kind: 'build', build });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(`${window.location.origin}/version.json`);
    expect(init).toMatchObject({ method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    expect(new Headers(init?.headers).get('Authorization')).toBeNull();
  });
  it.each([
    ['an HTML SPA fallback', response('<!doctype html><title>Reals</title>', { contentType: 'text/html' })],
    ['a non-200 response', response(marker(), { status: 404 })],
    ['another environment', response(marker({ environment: 'prod' }))],
    ['an unsupported schema', response(marker({ schema: 2 }))],
    ['malformed JSON', response('{')],
  ])('treats %s as invalid', async (_name, value) => {
    await expect(readVersion('dev', new AbortController().signal, vi.fn<typeof fetch>().mockResolvedValue(value))).resolves.toEqual({ kind: 'invalid' });
  });
  it('treats a redirected response as invalid', async () => {
    const redirected = response(marker());
    Object.defineProperty(redirected, 'redirected', { value: true });
    await expect(readVersion('dev', new AbortController().signal, vi.fn<typeof fetch>().mockResolvedValue(redirected))).resolves.toEqual({ kind: 'invalid' });
  });
  it('treats an oversized declared length as invalid without reading the body', async () => {
    const large = new Response(marker(), { headers: { 'Content-Type': 'application/json', 'Content-Length': '4096' } });
    const text = vi.spyOn(large, 'text');
    await expect(readVersion('dev', new AbortController().signal, vi.fn<typeof fetch>().mockResolvedValue(large))).resolves.toEqual({ kind: 'invalid' });
    expect(text).not.toHaveBeenCalled();
  });
  it('maps network errors to a failed check', async () => {
    await expect(readVersion('dev', new AbortController().signal, vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')))).resolves.toEqual({ kind: 'failed' });
  });
  it('bounds a hanging request with a timeout and honours an external abort', async () => {
    vi.useFakeTimers();
    const hanging = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); }));
    const timed = readVersion('dev', new AbortController().signal, hanging);
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_TIMEOUT_MS);
    await expect(timed).resolves.toEqual({ kind: 'failed' });
    const owner = new AbortController(), aborted = readVersion('dev', owner.signal, hanging);
    owner.abort();
    await expect(aborted).resolves.toEqual({ kind: 'failed' });
  });
});
