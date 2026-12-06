import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let coachmark: typeof import('./completionCoachmark');
// A fresh module per test so the page-lifetime fallback cannot leak between cases.
beforeEach(async () => { localStorage.clear(); vi.resetModules(); coachmark = await import('./completionCoachmark'); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
const key = (account: string) => `reals.second-chat.completion-coachmark.v1.${encodeURIComponent(account)}`;

it('persists only the chat identifier per account and survives a module reload', async () => {
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c1')).toBe(false);
  coachmark.acknowledgeCompletionCoachmark('me', 'c1');
  expect(JSON.parse(localStorage.getItem(key('me'))!)).toEqual(['c1']);
  vi.resetModules(); const reloaded = await import('./completionCoachmark');
  expect(reloaded.completionCoachmarkAcknowledged('me', 'c1')).toBe(true);
});

it('isolates accounts and chats', () => {
  coachmark.acknowledgeCompletionCoachmark('me', 'c1');
  expect(coachmark.completionCoachmarkAcknowledged('other', 'c1')).toBe(false);
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c2')).toBe(false);
});

it('bounds stored identifiers and ignores invalid or oversized entries', () => {
  for (let i = 0; i < 40; i++) coachmark.acknowledgeCompletionCoachmark('me', `c${i}`);
  const stored = JSON.parse(localStorage.getItem(key('me'))!) as string[];
  expect(stored).toHaveLength(32); expect(stored.at(-1)).toBe('c39'); expect(stored).not.toContain('c0');
  coachmark.acknowledgeCompletionCoachmark('me', 'x'.repeat(201));
  coachmark.acknowledgeCompletionCoachmark('me', '');
  coachmark.acknowledgeCompletionCoachmark('me', null);
  expect(JSON.parse(localStorage.getItem(key('me'))!)).toEqual(stored);
  expect(coachmark.completionCoachmarkAcknowledged('', 'c39')).toBe(false);
});

it('treats malformed stored data as not acknowledged and repairs it on acknowledgement', () => {
  localStorage.setItem(key('me'), '{not json');
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c1')).toBe(false);
  localStorage.setItem(key('me'), JSON.stringify({ c1: true }));
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c1')).toBe(false);
  localStorage.setItem(key('me'), JSON.stringify([1, 'c2', null]));
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c2')).toBe(true);
  coachmark.acknowledgeCompletionCoachmark('me', 'c1');
  expect(JSON.parse(localStorage.getItem(key('me'))!)).toEqual(['c2', 'c1']);
});

it('keeps an acknowledgement for the page lifetime when storage is unavailable', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c1')).toBe(false);
  expect(() => coachmark.acknowledgeCompletionCoachmark('me', 'c1')).not.toThrow();
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c1')).toBe(true);
  expect(coachmark.completionCoachmarkAcknowledged('other', 'c1')).toBe(false);
});

it('bounds the in-memory fallback per account and across accounts without weakening isolation', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
  for (let i = 0; i < 40; i++) coachmark.acknowledgeCompletionCoachmark('me', `c${i}`);
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c39')).toBe(true);
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c8')).toBe(true);
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c7')).toBe(false);
  expect(coachmark.completionCoachmarkAcknowledged('other', 'c39')).toBe(false);
  for (let a = 0; a < 8; a++) coachmark.acknowledgeCompletionCoachmark(`account-${a}`, 'chat');
  // Least recently acknowledged account is dropped once more than eight accounts are retained.
  expect(coachmark.completionCoachmarkAcknowledged('me', 'c39')).toBe(false);
  expect(coachmark.completionCoachmarkAcknowledged('account-0', 'chat')).toBe(true);
  expect(coachmark.completionCoachmarkAcknowledged('account-7', 'chat')).toBe(true);
});
