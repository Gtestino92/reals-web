import { expect, it } from 'vitest';
import { completionPath, displayNumber, internationalNumber, parseAttempt, parseStatus } from './contracts';
import { phoneVerificationEnabled, resolveEnvironment } from '../config/environment';

const unverified = { available: true, verified: false, provider: null, verifiedAt: null, countryCode: null, lastDigits: null, supportedCountries: ['AR'], recentAuthenticationRequired: false, recentAuthenticationMaxAgeSeconds: 300, attemptTtlSeconds: 600 };
const verified = { ...unverified, verified: true, provider: 'FIREBASE', verifiedAt: '2026-12-01T12:00:00Z', countryCode: 'AR', lastDigits: '42', recentAuthenticationRequired: true };

it('accepts the canonical status shapes and rejects contradictory or malformed ones', () => {
  expect(parseStatus(unverified)).toEqual({ ...unverified, availableProviders: ['FIREBASE'], verifiedPhoneRankingBenefitAvailable: false, publicBadgeEnabled: false, activeMatchBonusMax: 0 });
  expect(parseStatus(verified)).toEqual({ ...verified, availableProviders: ['FIREBASE'], verifiedPhoneRankingBenefitAvailable: false, publicBadgeEnabled: false, activeMatchBonusMax: 0 });
  for (const malformed of [
    { ...unverified, lastDigits: '42' }, { ...verified, lastDigits: '4' }, { ...verified, provider: 'UNKNOWN' }, { ...verified, verifiedAt: 'yesterday' },
    { ...unverified, supportedCountries: ['ar'] }, { ...unverified, attemptTtlSeconds: 0 }, { ...unverified, available: 'yes' }, null, [],
  ]) expect(() => parseStatus(malformed)).toThrow();
});

it.each([[-1, 'true'], [1.5, 1], ['1', null]])('ignores malformed benefit metadata without losing usable status', (bonus, badge) => {
  expect(parseStatus({ ...verified, activeMatchBonusMax: bonus, publicBadgeEnabled: badge })).toMatchObject({
    verified: true, activeMatchBonusMax: 0, publicBadgeEnabled: false,
  });
});

it('accepts an attempt only with a UUID, E.164 number and a future expiry', () => {
  const attempt = { attemptId: '00000000-0000-4000-8000-000000000001', phoneNumber: '+5491100000042', countryCode: 'AR', expiresAt: '2026-12-12T10:10:00Z', serverTime: '2026-12-12T10:00:00Z' };
  expect(parseAttempt(attempt)).toEqual({ ...attempt, expiresAt: Date.parse(attempt.expiresAt), serverTime: Date.parse(attempt.serverTime) });
  for (const malformed of [{ ...attempt, attemptId: '../x' }, { ...attempt, phoneNumber: '+54 9 11' }, { ...attempt, expiresAt: attempt.serverTime }]) expect(() => parseAttempt(malformed)).toThrow();
  expect(() => completionPath('../../me')).toThrow();
  expect(completionPath(attempt.attemptId)).toBe(`/me/phone-verification/attempts/${attempt.attemptId}/completion`);
});

it.each([
  [{ area: '11', local: '0000 0042' }, '+5491100000042'],
  [{ area: '351', local: '000-0042' }, '+5493510000042'],
  [{ area: '2964', local: '000042' }, '+5492964000042'],
])('converts Argentine mobile input %o to the international request value', (input, expected) => {
  expect(internationalNumber({ country: 'AR', ...input })).toEqual({ ok: true, phoneNumber: expected });
});
it.each([
  [{ area: '011', local: '00000042' }, 'sin el 0'],
  [{ area: '11', local: '1500000042' }, 'sin el 15'],
  [{ area: '11', local: '000042' }, '10 dígitos'],
  [{ area: '1', local: '000000042' }, 'entre 2 y 4'],
  [{ area: '11', local: '' }, 'Completá'],
  [{ area: '11', local: 'abc' }, 'solo números'],
])('refuses ambiguous Argentine input %o instead of guessing', (input, message) => {
  const result = internationalNumber({ country: 'AR', ...input });
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.message).toContain(message);
});
it('requires a leading + for other advertised countries and formats only for presentation', () => {
  expect(internationalNumber({ country: 'UY', international: '099 000 042' }).ok).toBe(false);
  expect(internationalNumber({ country: 'UY', international: '+598 99 000 042' })).toEqual({ ok: true, phoneNumber: '+598 99 000 042' });
  expect(displayNumber('+5491100000042', '11')).toBe('+54 9 11 0000-0042');
  expect(displayNumber('+5493510000042', '351')).toBe('+54 9 351 000-0042');
  expect(displayNumber('+59899000042')).toBe('+59899000042');
});

const local = { DEV: true, PROD: false, VITE_REALS_ENVIRONMENT: 'local', VITE_API_BASE_URL: '' };
const hosted = (name: 'dev' | 'prod') => ({ DEV: false, PROD: true, VITE_REALS_ENVIRONMENT: name, VITE_API_BASE_URL: 'https://api.reals-fixture.app' });
it('enables phone verification only by explicit opt-in outside production and refuses it for prod', () => {
  expect(phoneVerificationEnabled(local)).toBe(false);
  expect(phoneVerificationEnabled({ ...local, VITE_PHONE_VERIFICATION_ENABLED: 'true' })).toBe(true);
  expect(phoneVerificationEnabled({ ...hosted('dev'), VITE_PHONE_VERIFICATION_ENABLED: 'true' })).toBe(true);
  expect(phoneVerificationEnabled({ ...hosted('dev'), VITE_PHONE_VERIFICATION_ENABLED: 'TRUE' })).toBe(false);
  expect(phoneVerificationEnabled({ ...hosted('prod'), VITE_PHONE_VERIFICATION_ENABLED: 'true' })).toBe(false);
  expect(() => resolveEnvironment({ ...hosted('prod'), VITE_PHONE_VERIFICATION_ENABLED: 'true' }, true)).toThrow('VITE_PHONE_VERIFICATION_ENABLED');
  expect(resolveEnvironment({ ...hosted('prod'), VITE_PHONE_VERIFICATION_ENABLED: 'false' }, true).name).toBe('prod');
});
