import { ApiError, object } from '../auth/api';
import { telegramEnabled } from '../config/environment';

export type PhoneProvider = 'FIREBASE' | 'TELEGRAM';

/** `PhoneVerificationStatus` (backend `docs/commons/api.md#phone-number-verification`). */
export interface PhoneStatus {
  publicBadgeEnabled: boolean;
  verifiedPhoneRankingBenefitAvailable: boolean;
  activeMatchBonusMax: number;
  available: boolean;
  verified: boolean;
  provider: PhoneProvider | null;
  availableProviders: PhoneProvider[];
  verifiedAt: string | null;
  countryCode: string | null;
  lastDigits: string | null;
  supportedCountries: string[];
  recentAuthenticationRequired: boolean;
  recentAuthenticationMaxAgeSeconds: number;
  attemptTtlSeconds: number;
}
/** `PhoneVerificationAttempt`. `phoneNumber` is the backend-normalized E.164 number passed to Firebase. */
export interface PhoneAttempt {
  attemptId: string;
  phoneNumber: string;
  countryCode: string;
  expiresAt: number;
  serverTime: number;
}

export const statusPath = '/me/phone-verification';
export const attemptsPath = '/me/phone-verification/attempts';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const completionPath = (attemptId: string) => {
  if (!uuid.test(attemptId)) throw new ApiError('invalid');
  return `/me/phone-verification/attempts/${attemptId}/completion`;
};

const region = /^[A-Z]{2}$/;
export const instant = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const positiveInteger = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function parseStatus(raw: unknown): PhoneStatus {
  if (!object(raw) || typeof raw.available !== 'boolean' || typeof raw.verified !== 'boolean' || typeof raw.recentAuthenticationRequired !== 'boolean'
    || !Array.isArray(raw.supportedCountries) || !raw.supportedCountries.every(code => typeof code === 'string' && region.test(code))
    || !positiveInteger(raw.recentAuthenticationMaxAgeSeconds) || !positiveInteger(raw.attemptTtlSeconds)) throw new ApiError('invalid');
  const supportedCountries = raw.supportedCountries.filter((code): code is string => typeof code === 'string');
  const advertised = Object.hasOwn(raw, 'availableProviders') ? raw.availableProviders : raw.available ? ['FIREBASE'] : [];
  if (!Array.isArray(advertised)) throw new ApiError('invalid');
  const availableProviders = [...new Set(advertised.filter((provider): provider is PhoneProvider => provider === 'FIREBASE' || provider === 'TELEGRAM'))];
  const benefits = {
    availableProviders,
    publicBadgeEnabled: raw.publicBadgeEnabled === true,
    verifiedPhoneRankingBenefitAvailable: raw.verifiedPhoneRankingBenefitAvailable === true,
    activeMatchBonusMax: positiveInteger(raw.activeMatchBonusMax) ? raw.activeMatchBonusMax : 0,
  };
  if (!raw.verified) {
    if (raw.provider != null || raw.verifiedAt != null || raw.countryCode != null || raw.lastDigits != null) throw new ApiError('invalid');
    return { ...benefits, available: raw.available, verified: false, provider: null, verifiedAt: null, countryCode: null, lastDigits: null, supportedCountries,
      recentAuthenticationRequired: raw.recentAuthenticationRequired, recentAuthenticationMaxAgeSeconds: raw.recentAuthenticationMaxAgeSeconds, attemptTtlSeconds: raw.attemptTtlSeconds };
  }
  if ((raw.provider !== 'FIREBASE' && raw.provider !== 'TELEGRAM') || typeof raw.verifiedAt !== 'string' || instant(raw.verifiedAt) === null
    || typeof raw.countryCode !== 'string' || !region.test(raw.countryCode) || typeof raw.lastDigits !== 'string' || !/^\d{2}$/.test(raw.lastDigits)) throw new ApiError('invalid');
  return { ...benefits, available: raw.available, verified: true, provider: raw.provider, verifiedAt: raw.verifiedAt, countryCode: raw.countryCode, lastDigits: raw.lastDigits, supportedCountries,
    recentAuthenticationRequired: raw.recentAuthenticationRequired, recentAuthenticationMaxAgeSeconds: raw.recentAuthenticationMaxAgeSeconds, attemptTtlSeconds: raw.attemptTtlSeconds };
}

export function startableProviders(status: PhoneStatus) {
  return status.available ? status.availableProviders.filter(provider => provider === 'FIREBASE' || telegramEnabled(import.meta.env)) : [];
}

export function parseAttempt(raw: unknown): PhoneAttempt {
  if (!object(raw) || typeof raw.attemptId !== 'string' || !uuid.test(raw.attemptId) || typeof raw.phoneNumber !== 'string' || !/^\+[1-9]\d{6,14}$/.test(raw.phoneNumber)
    || typeof raw.countryCode !== 'string' || !region.test(raw.countryCode)) throw new ApiError('invalid');
  const expiresAt = instant(raw.expiresAt), serverTime = instant(raw.serverTime);
  if (expiresAt === null || serverTime === null || expiresAt <= serverTime) throw new ApiError('invalid');
  return { attemptId: raw.attemptId, phoneNumber: raw.phoneNumber, countryCode: raw.countryCode, expiresAt, serverTime };
}

/** A status that agrees with a confirmed 204 removal, used until the authoritative read returns. */
export function removedStatus(status: PhoneStatus): PhoneStatus {
  return { ...status, verified: false, provider: null, verifiedAt: null, countryCode: null, lastDigits: null, recentAuthenticationRequired: false };
}

const regionNames = (() => { try { return new Intl.DisplayNames(['es'], { type: 'region' }); } catch { return null; } })();
export function countryName(code: string): string {
  try { return regionNames?.of(code) ?? code; } catch { return code; }
}

export type NumberInput = { country: 'AR'; area: string; local: string } | { country: string; international: string };
export type NumberResult = { ok: true; phoneNumber: string } | { ok: false; message: string };

/**
 * Converts the form into the international request value. Argentine mobile numbers are entered as an
 * area code without the trunk 0 and a subscriber number without the mobile 15, which maps unambiguously
 * to `+54 9 <area> <number>`. Input that would require guessing (a leading 0, an included 15 or the wrong
 * length) is rejected instead of silently rewritten. The backend remains authoritative.
 */
export function internationalNumber(input: NumberInput): NumberResult {
  if ('international' in input) {
    const value = input.international.trim();
    if (!/^\+[\d\s().-]{7,31}$/.test(value)) return { ok: false, message: 'Ingresá el número en formato internacional, empezando con + y el código de país.' };
    return { ok: true, phoneNumber: value };
  }
  const area = input.area.replace(/[\s-]/g, ''), local = input.local.replace(/[\s-]/g, '');
  if (!area || !local) return { ok: false, message: 'Completá el código de área y el número.' };
  if (!/^\d+$/.test(area) || !/^\d+$/.test(local)) return { ok: false, message: 'Usá solo números.' };
  if (area.startsWith('0')) return { ok: false, message: 'Escribí el código de área sin el 0 inicial.' };
  if (local.startsWith('15') && area.length + local.length === 12) return { ok: false, message: 'Escribí el número sin el 15.' };
  if (area.length < 2 || area.length > 4) return { ok: false, message: 'El código de área tiene entre 2 y 4 dígitos.' };
  if (area.length + local.length !== 10) return { ok: false, message: 'El código de área y el número suman 10 dígitos.' };
  return { ok: true, phoneNumber: `+549${area}${local}` };
}

/** Presentation only: `+5491123456781` → `+54 9 11 2345-6781` when the area length is known, else spaced. */
export function displayNumber(e164: string, area?: string): string {
  const match = /^\+549(\d{10})$/.exec(e164);
  if (!match?.[1]) return e164;
  const digits = match[1], length = area && area.length >= 2 && area.length <= 4 && digits.startsWith(area) ? area.length : 2;
  const rest = digits.slice(length);
  return `+54 9 ${digits.slice(0, length)} ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
}
