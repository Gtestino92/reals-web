import { ApiError, object } from '../../auth/api';
import type { SessionController } from '../../auth/session';

const path = '/me/profile/favorite-song';
const idPattern = /^[A-Za-z0-9_-]{11}$/;
export interface Song {
  videoId: string; title: string; channelTitle: string; thumbnailUrl: string | null; watchUrl: string; embeddable: boolean;
}
export function parseSong(raw: unknown): Song | null {
  if (!object(raw) || typeof raw.videoId !== 'string' || !idPattern.test(raw.videoId) ||
      typeof raw.title !== 'string' || !raw.title.trim() || typeof raw.channelTitle !== 'string' || !raw.channelTitle.trim() ||
      typeof raw.embeddable !== 'boolean') return null;
  const watchUrl = 'https://www.youtube.com/watch?v=' + raw.videoId;
  if (raw.watchUrl !== watchUrl) return null;
  const thumbnailUrl = typeof raw.thumbnailUrl === 'string' &&
    new RegExp('^https://i\\.ytimg\\.com/(?:vi|vi_webp)/' + raw.videoId + '/[a-zA-Z0-9_-]+\\.(?:jpg|webp)$').test(raw.thumbnailUrl) ? raw.thumbnailUrl : null;
  return { videoId: raw.videoId, title: raw.title, channelTitle: raw.channelTitle, embeddable: raw.embeddable, watchUrl, thumbnailUrl };
}
export async function readMusic(controller: SessionController, signal: AbortSignal) {
  try {
    const raw = await controller.request(path, signal);
    if (!object(raw) || typeof raw.enabled !== 'boolean' || typeof raw.searchAvailable !== 'boolean') throw new ApiError('invalid');
    return { enabled: raw.enabled, searchAvailable: raw.searchAvailable, favoriteSong: parseSong(raw.favoriteSong),
      searchUnavailableReason: typeof raw.searchUnavailableReason === 'string' ? raw.searchUnavailableReason.trim() : '',
      retryAt: typeof raw.retryAt === 'string' && Number.isFinite(Date.parse(raw.retryAt)) ? new Date(raw.retryAt).toLocaleString('es-AR') : null };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
export function lookupMode(input: string) {
  if (!/^(?:[a-z][\w+.-]*:|\/\/)|^[^\s/?#]+\.[a-z]{2,}(?:[/?#]|$)/i.test(input)) return 'search';
  if (input.length > 2048) return 'invalid';
  const match = /^https?:\/\/(youtu\.be|(?:www\.|m\.|music\.)?youtube\.com)(\/[^\s\\]*)$/i.exec(input);
  if (!match) return 'invalid';
  const url = new URL(input);
  const parts = url.pathname.split('/');
  const ids = url.searchParams.getAll('v');
  if (url.hostname === 'youtu.be' && parts.length === 2 && !ids.length && idPattern.test(parts[1] ?? '')) return 'resolve';
  if (url.hostname !== 'youtu.be' && (url.pathname === '/watch' && ids.length === 1 && idPattern.test(ids[0] ?? '') ||
    parts.length === 3 && parts[1] === 'shorts' && !ids.length && idPattern.test(parts[2] ?? ''))) return 'resolve';
  return 'invalid';
}
export async function lookupMusic(controller: SessionController, signal: AbortSignal, mode: 'search' | 'resolve', input: string) {
  const raw = await controller.request(path + '/' + mode, signal, 'POST', mode === 'search' ? { query: input } : { url: input });
  if (mode === 'search' && object(raw) && Array.isArray(raw.results)) return raw.results.slice(0, 10).map(parseSong).filter((s): s is Song => !!s);
  const song = mode === 'resolve' && parseSong(raw);
  if (!song) throw new ApiError('invalid');
  return [song];
}
export function writeMusic(controller: SessionController, signal: AbortSignal, song: Song | null) {
  return controller.request(path, signal, song ? 'PUT' : 'DELETE', song ? { videoId: song.videoId } : undefined);
}

