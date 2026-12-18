import { parseSong, type Song } from '../profile/music/api';
import { locationText } from '../profile/formatPublicLocation';
import { ApiError, object } from '../auth/api';
import { browserUrl } from '../shared/browserUrl';

const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const position = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export interface VisualProfile {
  favoriteSong?: Song | null;
  myPersonalMessageSubmitted: boolean; partnerPersonalMessageSubmitted: boolean; partnerPersonalMessageRead: boolean; decisionRequiresPartnerPersonalMessageRead: boolean;
  phoneVerified?: boolean; profileId: string; displayName: string; age: number; city: string | null; countryCode: string | null; bio: string | null; visualExpiresAt: string | null;
  photos: { id: string; url: string; position: number }[];
  affinityIndicators: { categoryId: string; title: string }[];
  profileQuestions: { questionId: string; prompt: string; answer: string; position: number }[];
}
export function parseVisualProfile(v: unknown): VisualProfile {
  if (!object(v) || !text(v.profileId) || !text(v.displayName) || typeof v.age !== 'number' || !Number.isSafeInteger(v.age) || v.age < 18 ||
    (v.bio != null && typeof v.bio !== 'string') || !Array.isArray(v.photos) ||
    (v.visualExpiresAt != null && (typeof v.visualExpiresAt !== 'string' || !Number.isFinite(Date.parse(v.visualExpiresAt)))) ||
    (v.affinityIndicators != null && !Array.isArray(v.affinityIndicators)) || (v.profileQuestions != null && !Array.isArray(v.profileQuestions))) throw new ApiError('invalid');
  for (const key of ['myPersonalMessageSubmitted', 'partnerPersonalMessageSubmitted', 'partnerPersonalMessageRead', 'decisionRequiresPartnerPersonalMessageRead']) if (typeof v[key] !== 'boolean') throw new ApiError('invalid');
  const photos: VisualProfile['photos'] = [];
  for (const row of v.photos) {
    if (!object(row) || row.moderationStatus !== 'APPROVED') continue;
    const url = browserUrl(row.url);
    if (text(row.id) && position(row.position) && url && !photos.some(p => p.id === row.id)) photos.push({ id: row.id, position: row.position, url });
  }
  const affinityIndicators: VisualProfile['affinityIndicators'] = [];
  for (const row of v.affinityIndicators ?? []) {
    if (object(row) && text(row.categoryId) && text(row.title) && !affinityIndicators.some(a => a.categoryId === row.categoryId) && affinityIndicators.length < 3) affinityIndicators.push({ categoryId: row.categoryId, title: row.title });
  }
  const profileQuestions: VisualProfile['profileQuestions'] = [];
  for (const row of v.profileQuestions ?? []) {
    if (object(row) && text(row.questionId) && text(row.prompt) && text(row.answer) && position(row.position)) profileQuestions.push({ questionId: row.questionId, prompt: row.prompt, answer: row.answer, position: row.position });
  }
  return { favoriteSong: parseSong(v.favoriteSong), phoneVerified: v.phoneVerified === true, myPersonalMessageSubmitted: v.myPersonalMessageSubmitted === true, partnerPersonalMessageSubmitted: v.partnerPersonalMessageSubmitted === true, partnerPersonalMessageRead: v.partnerPersonalMessageRead === true, decisionRequiresPartnerPersonalMessageRead: v.decisionRequiresPartnerPersonalMessageRead === true, profileId: v.profileId, displayName: v.displayName, age: v.age, bio: v.bio?.trim() ? v.bio : null,
    city: locationText(v.city), countryCode: locationText(v.countryCode), visualExpiresAt: v.visualExpiresAt ?? null, photos: photos.sort((a,b) => a.position-b.position), affinityIndicators, profileQuestions: profileQuestions.sort((a,b) => a.position-b.position) };
}
