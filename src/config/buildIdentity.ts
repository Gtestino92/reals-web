type EnvironmentVariables = Readonly<Record<string, unknown>>;

/** Same-origin, public deployment marker emitted by the build that compiled the running bundle. */
export const VERSION_MARKER_PATH = '/version.json';
export const VERSION_MARKER_SCHEMA = 1;
/** Upper bound for a marker response; a real marker is under 120 bytes. */
export const VERSION_MARKER_MAX_BYTES = 1024;
export type DeployedEnvironment = 'dev' | 'prod';

const COMMIT = /^[a-f0-9]{40}$/i;
const NONCE = /^[a-f0-9]{16}$/;
const IDENTITY = /^[a-f0-9]{40}-[a-f0-9]{16}$/;

export const validBuildIdentity = (value: unknown): value is string => typeof value === 'string' && IDENTITY.test(value);

/**
 * Complete build identity for update detection: the full Cloudflare Pages commit SHA plus a random
 * per-build nonce, so a same-commit redeployment (a retried build or a corrected build variable) is
 * still a different build. Empty without trusted Pages metadata: local and synthetic CI builds never
 * invent a deployed identity. Contains no secrets, URLs or user data.
 */
export function pagesBuildIdentity(pages: EnvironmentVariables, nonce: string): string {
  const sha = pages.CF_PAGES_COMMIT_SHA;
  if (pages.CF_PAGES !== '1' || typeof sha !== 'string' || !COMMIT.test(sha) || !NONCE.test(nonce)) return '';
  return `${sha.toLowerCase()}-${nonce}`;
}

/** Serialized marker; the only fields are the schema, the Reals environment and the build identity. */
export function versionMarker(environment: DeployedEnvironment, build: string): string {
  if (!validBuildIdentity(build)) throw new Error('A version marker requires a valid build identity.');
  return `${JSON.stringify({ schema: VERSION_MARKER_SCHEMA, environment, build })}\n`;
}

/**
 * Strict marker parser: exactly the three expected fields, the supported schema, the expected
 * environment and a well-formed identity. Anything else (an HTML SPA fallback, another schema,
 * another environment, extra fields) is rejected as `null`.
 */
export function parseVersionMarker(text: string, environment: DeployedEnvironment): string | null {
  if (text.length > VERSION_MARKER_MAX_BYTES) return null;
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.join(',') !== 'build,environment,schema' || !('schema' in value) || !('environment' in value) || !('build' in value)) return null;
  if (value.schema !== VERSION_MARKER_SCHEMA || value.environment !== environment) return null;
  return validBuildIdentity(value.build) ? value.build : null;
}
