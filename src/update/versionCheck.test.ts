import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersion, runningBuild, VERSION_CHECK_TIMEOUT_MS } from './versionCheck';
import { VERSION_MARKER_MAX_BYTES } from '../config/buildIdentity';

const build = `${'a'.repeat(40)}-0123456789abcdef`;
const marker = (overrides: Record<string, unknown> = {}) => JSON.stringify({ schema: 1, environment: 'dev', build, ...overrides });
const response = (body: string, init: ResponseInit & { contentType?: string } = {}) =>
  new Response(body, { status: init.status ?? 200, headers: { 'Content-Type': init.contentType ?? 'application/json' } });
afterEach(() => { vi.useRealTimers(); });

const bytes = (text: string) => new TextEncoder().encode(text);
/** A chunked body that records how much was pulled and whether the reader cancelled it; `endless` never closes. */
function chunked(parts: readonly Uint8Array[], { endless = false, hangAfter = Infinity }: { endless?: boolean; hangAfter?: number } = {}) {
  const state = { pulled: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (state.pulled >= hangAfter) return new Promise<void>(() => {});
      const part = parts[state.pulled] ?? (endless ? parts[parts.length - 1] : undefined);
      state.pulled++;
      if (part) controller.enqueue(part); else controller.close();
      return undefined;
    },
    cancel() { state.cancelled = true; },
  }, { highWaterMark: 0 });
  return { stream, state };
}
const streamed = (stream: ReadableStream<Uint8Array>, headers: Record<string, string> = {}) =>
  new Response(stream, { status: 200, headers: { 'Content-Type': 'application/json', ...headers } });
/** The marker padded with JSON whitespace to exactly `size` bytes. */
const padded = (size: number) => { const text = marker(); return `${text}${' '.repeat(size - bytes(text).byteLength)}`; };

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
    await expect(readVersion('dev', new AbortController().signal, vi.fn<typeof fetch>().mockResolvedValue(large))).resolves.toEqual({ kind: 'invalid' });
    expect(large.bodyUsed).toBe(false);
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

describe('version body bound', () => {
  const read = (value: Response, signal = new AbortController().signal) => readVersion('dev', signal, vi.fn<typeof fetch>().mockResolvedValue(value));
  it('stops and cancels an endless body without Content-Length once the received bytes pass the bound', async () => {
    const { stream, state } = chunked([bytes('{"schema":1,"pad":"'), bytes('x'.repeat(256))], { endless: true });
    await expect(read(streamed(stream))).resolves.toEqual({ kind: 'invalid' });
    expect(state.cancelled).toBe(true);
    // 19 + 4 × 256 bytes cross 1024 on the fifth chunk; nothing further is pulled.
    expect(state.pulled).toBe(5);
  });
  it('does not trust an understated Content-Length', async () => {
    const { stream, state } = chunked([bytes(padded(VERSION_MARKER_MAX_BYTES + 200))]);
    await expect(read(streamed(stream, { 'Content-Length': '120' }))).resolves.toEqual({ kind: 'invalid' });
    expect(state.cancelled).toBe(true);
  });
  it('counts bytes across chunks: exactly the bound is accepted, one byte more is not', async () => {
    const split = (text: string) => { const all = bytes(text); return [all.slice(0, 400), all.slice(400, 800), all.slice(800)]; };
    const atBound = chunked(split(padded(VERSION_MARKER_MAX_BYTES)));
    await expect(read(streamed(atBound.stream))).resolves.toEqual({ kind: 'build', build });
    expect(atBound.state.cancelled).toBe(false);
    const over = chunked(split(padded(VERSION_MARKER_MAX_BYTES + 1)));
    await expect(read(streamed(over.stream))).resolves.toEqual({ kind: 'invalid' });
    expect(over.state.cancelled).toBe(true);
  });
  it('accepts a bounded marker delivered in small chunks', async () => {
    const all = bytes(marker()), parts = Array.from({ length: Math.ceil(all.byteLength / 7) }, (_value, index) => all.slice(index * 7, index * 7 + 7));
    const { stream, state } = chunked(parts);
    await expect(read(streamed(stream))).resolves.toEqual({ kind: 'build', build });
    expect(state.cancelled).toBe(false);
  });
  it('rejects a bounded body that is not UTF-8', async () => {
    const { stream } = chunked([bytes('{"schema":1,'), new Uint8Array([0xff, 0xfe])]);
    await expect(read(streamed(stream))).resolves.toEqual({ kind: 'invalid' });
  });
  it('an external abort during body consumption fails the check and cancels the body', async () => {
    const { stream, state } = chunked([bytes('{"schema":1,')], { hangAfter: 1 });
    const owner = new AbortController(), pending = read(streamed(stream), owner.signal);
    await vi.waitFor(() => { expect(state.pulled).toBe(1); });
    owner.abort();
    await expect(pending).resolves.toEqual({ kind: 'failed' });
    expect(state.cancelled).toBe(true);
  });
  it('the timeout still bounds a body that stalls after the headers', async () => {
    vi.useFakeTimers();
    const { stream, state } = chunked([bytes('{"schema":1,')], { hangAfter: 1 });
    const pending = read(streamed(stream));
    await vi.advanceTimersByTimeAsync(VERSION_CHECK_TIMEOUT_MS - 1);
    expect(state.cancelled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ kind: 'failed' });
    expect(state.cancelled).toBe(true);
  });
});
