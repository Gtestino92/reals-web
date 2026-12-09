import { describe, expect, it } from 'vitest';
import { pagesBuildIdentity, parseVersionMarker, validBuildIdentity, versionMarker } from './buildIdentity';
import { pagesBuildRevision } from './environment';

const sha = 'E4B3334D5636B4D7414CB85F7B13DBD1001F000C', nonce = '0123456789abcdef';
const build = `${sha.toLowerCase()}-${nonce}`;

describe('build identity', () => {
  it('combines the full Pages commit SHA with a per-build nonce and keeps the visible short revision', () => {
    const pages = { CF_PAGES: '1', CF_PAGES_COMMIT_SHA: sha };
    expect(pagesBuildIdentity(pages, nonce)).toBe(build);
    expect(pagesBuildRevision(pages)).toBe('e4b3334');
    // Same commit, another build (retry or corrected build variable): a different identity.
    expect(pagesBuildIdentity(pages, 'fedcba9876543210')).not.toBe(build);
  });
  it.each([
    ['local or CI builds without Pages metadata', {}],
    ['Pages metadata without CF_PAGES=1', { CF_PAGES_COMMIT_SHA: sha }],
    ['a short SHA', { CF_PAGES: '1', CF_PAGES_COMMIT_SHA: 'e4b3334' }],
    ['a non-hex SHA', { CF_PAGES: '1', CF_PAGES_COMMIT_SHA: 'z'.repeat(40) }],
  ])('never invents an identity for %s', (_name, pages) => {
    expect(pagesBuildIdentity(pages, nonce)).toBe('');
  });
  it('rejects a malformed nonce and validates the identity format', () => {
    expect(pagesBuildIdentity({ CF_PAGES: '1', CF_PAGES_COMMIT_SHA: sha }, 'short')).toBe('');
    expect(validBuildIdentity(build)).toBe(true);
    for (const value of ['', sha, `${build}0`, build.toUpperCase(), null, 1]) expect(validBuildIdentity(value)).toBe(false);
  });
});

describe('version marker', () => {
  it('serializes only the schema, environment and identity, and parses back for the same environment', () => {
    const text = versionMarker('dev', build);
    expect(JSON.parse(text)).toEqual({ schema: 1, environment: 'dev', build });
    expect(parseVersionMarker(text, 'dev')).toBe(build);
    expect(() => versionMarker('prod', 'invalid')).toThrow();
  });
  it.each([
    ['an HTML SPA fallback', '<!doctype html><html><body><div id="root"></div></body></html>'],
    ['malformed JSON', '{"schema":1,'],
    ['an array', '[1]'],
    ['an unsupported schema', JSON.stringify({ schema: 2, environment: 'dev', build })],
    ['another environment', JSON.stringify({ schema: 1, environment: 'prod', build })],
    ['an extra field', JSON.stringify({ schema: 1, environment: 'dev', build, url: 'https://example.invalid' })],
    ['a missing identity', JSON.stringify({ schema: 1, environment: 'dev' })],
    ['an invalid identity', JSON.stringify({ schema: 1, environment: 'dev', build: 'latest' })],
    ['an oversized body', JSON.stringify({ schema: 1, environment: 'dev', build }).padEnd(2048, ' ')],
  ])('rejects %s', (_name, text) => {
    expect(parseVersionMarker(text, 'dev')).toBeNull();
  });
});
