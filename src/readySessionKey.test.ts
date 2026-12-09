import { expect, it } from 'vitest';
import { readySessionIdentity } from './readySessionKey';

it('keeps the session shell only for same-account initial profile creation', () => {
  const draftless = readySessionIdentity(null, 'a', undefined, 1);
  const created = readySessionIdentity(draftless, 'a', 'p', 1);
  expect(created.key).toBe(draftless.key);
  // Unchanged identity keeps the key, including after the creation transition.
  expect(readySessionIdentity(created, 'a', 'p', 1).key).toBe(draftless.key);
});

it.each([
  ['another profile', 'a', 'q', 1],
  ['profile removal', 'a', undefined, 1],
  ['account replacement', 'b', 'p', 1],
  ['session generation', 'a', 'p', 2],
] as const)('remounts on %s', (_, account, profile, generation) => {
  const current = readySessionIdentity(readySessionIdentity(null, 'a', undefined, 1), 'a', 'p', 1);
  expect(readySessionIdentity(current, account, profile, generation).key).not.toBe(current.key);
});

it('remounts when creation coincides with an account or generation change', () => {
  const draftless = readySessionIdentity(null, 'a', undefined, 1);
  expect(readySessionIdentity(draftless, 'b', 'p', 1).key).not.toBe(draftless.key);
  expect(readySessionIdentity(draftless, 'a', 'p', 2).key).not.toBe(draftless.key);
});
