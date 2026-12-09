import { parseVersionMarker, validBuildIdentity, VERSION_MARKER_MAX_BYTES, VERSION_MARKER_PATH, type DeployedEnvironment } from '../config/buildIdentity';

/** Identity of the running bundle; null disables update detection (local Vite, synthetic or unidentified builds). */
export interface RunningBuild { readonly build: string; readonly environment: DeployedEnvironment }

export function runningBuild(env: Readonly<Record<string, unknown>>): RunningBuild | null {
  const build = env.VITE_REALS_BUILD_ID, environment = env.VITE_REALS_ENVIRONMENT;
  if (env.DEV === true || env.PROD !== true || (environment !== 'dev' && environment !== 'prod') || !validBuildIdentity(build)) return null;
  return { build, environment };
}

export const VERSION_CHECK_TIMEOUT_MS = 10_000;
/** `build`: a valid deployed identity; `invalid`: a response that is not a usable marker; `failed`: no response. */
export type VersionOutcome = { readonly kind: 'build'; readonly build: string } | { readonly kind: 'invalid' } | { readonly kind: 'failed' };

const aborted = () => new DOMException('The version check was aborted.', 'AbortError');

/**
 * Reads the body as UTF-8, counting the bytes actually received rather than trusting Content-Length: past
 * VERSION_MARKER_MAX_BYTES reading stops, the stream is cancelled and the result is null. `signal` aborts the
 * read too (a body the fetch signal does not reach is cancelled here); the body itself is never logged.
 */
async function boundedText(response: Response, signal: AbortSignal): Promise<string | null> {
  const body = response.body;
  if (!body) return '';
  const reader = body.getReader(), chunks: Uint8Array[] = [];
  let total = 0, complete = false;
  const stop = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', stop, { once: true });
  try {
    for (;;) {
      if (signal.aborted) throw aborted();
      const next = await reader.read();
      if (signal.aborted) throw aborted();
      if (next.done) { complete = true; break; }
      total += next.value.byteLength;
      if (total > VERSION_MARKER_MAX_BYTES) return null;
      chunks.push(next.value);
    }
  } finally {
    signal.removeEventListener('abort', stop);
    if (!complete) stop();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}

/**
 * One bounded, unauthenticated, same-origin read of the public marker. It never sends credentials or
 * tokens, refuses redirects, bypasses the HTTP cache and accepts only a small JSON marker for the same
 * Reals environment. The marker supplies no URL: an update reloads the current document only.
 */
export async function readVersion(environment: DeployedEnvironment, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<VersionOutcome> {
  const timeout = new AbortController(), timer = setTimeout(() => timeout.abort(), VERSION_CHECK_TIMEOUT_MS);
  const abort = () => timeout.abort();
  signal.addEventListener('abort', abort, { once: true });
  try {
    if (signal.aborted) return { kind: 'failed' };
    const response = await fetcher(new URL(VERSION_MARKER_PATH, window.location.origin), {
      method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json' }, signal: timeout.signal,
    });
    if (response.status !== 200 || response.redirected || response.type === 'opaqueredirect') return { kind: 'invalid' };
    if (!/^application\/json\s*(?:;|$)/i.test(response.headers.get('Content-Type') ?? '')) return { kind: 'invalid' };
    const declared = Number(response.headers.get('Content-Length') ?? '0');
    // A declared length is only a fast rejection: the body is bounded by the bytes actually read.
    if (!Number.isFinite(declared) || declared > VERSION_MARKER_MAX_BYTES) return { kind: 'invalid' };
    const text = await boundedText(response, timeout.signal);
    if (text === null) return { kind: 'invalid' };
    const build = parseVersionMarker(text, environment);
    return build ? { kind: 'build', build } : { kind: 'invalid' };
  } catch {
    return { kind: 'failed' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
