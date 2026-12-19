import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError } from '../../auth/api';
import type { SessionController } from '../../auth/session';
import { lookupMode, lookupMusic, readMusic, writeMusic, type Song } from './api';
import { retryAfter } from './retryTime';

export type MusicOwner = NonNullable<Awaited<ReturnType<typeof readMusic>>>;
export type SongPhase = '' | 'read' | 'search' | 'resolve' | 'save' | 'remove';

const dailyLimits = new Set(['MUSIC_DAILY_LIMIT', 'MUSIC_PROVIDER_QUOTA']);

export function musicMessage(error: unknown, operation: 'search' | 'resolve' | 'other' = 'other') {
  const status = error instanceof ApiError ? error.status : 0;
  if (error instanceof ApiError && status === 429) {
    const when = retryAfter(error.retryAfterSeconds);
    if (dailyLimits.has(error.code) && operation === 'search') return `Se alcanzó el límite diario de búsquedas y no hay resultados guardados para esta búsqueda. Podés volver a buscar ${when}. Mientras tanto, pegá el enlace de YouTube de la canción.`;
    if (dailyLimits.has(error.code)) return `Se alcanzó el límite diario de consultas a YouTube. Podés reintentar ${when}.`;
    return `Hiciste muchas solicitudes seguidas. Reintentá ${when}.`;
  }
  if (status === 503) return 'YouTube no está disponible. Intentá más tarde.';
  if ([400, 404, 422].includes(status)) return 'No encontramos una canción disponible. Probá con otra.';
  return 'No pudimos completar la solicitud. Revisá tu conexión.';
}

/** Owner identity for favorite-song data: session generation, account and a DRAFT/ACTIVE profile they own. */
export function songOwnerIdentity(controller: SessionController) {
  const { phase, account, profile } = controller.snapshot;
  return phase === 'ready' && account && profile?.userId === account.id &&
    (profile.status === 'ACTIVE' || profile.status === 'DRAFT')
    ? JSON.stringify([controller.sessionGeneration, account.id, profile.id]) : null;
}

export interface FavoriteSongState {
  identity: string;
  /** The first authoritative read for this identity has settled (data, absence or failure). */
  settled: boolean;
  owner: MusicOwner | null;
  /** Mutations stay blocked until a GET confirms the authoritative state. */
  needsRead: boolean;
  readError: string;
  error: string;
  phase: SongPhase;
  editing: boolean;
  input: string;
  resultMode: 'search' | 'resolve' | null;
  rows: Song[] | null;
  candidate: Song | null;
  /** Increments after a confirmed save or removal so the presentation can move focus once. */
  confirmed: number;
}

const fresh = (identity: string): FavoriteSongState => ({
  identity, settled: false, owner: null, needsRead: true, readError: '', error: '', phase: '',
  editing: false, input: '', resultMode: null, rows: null, candidate: null, confirmed: 0,
});
const denied = (failure: unknown) => failure instanceof ApiError && (failure.kind === 'authorization' || [401, 403].includes(failure.status));
const staleMessage = 'No pudimos actualizar la canción. Se muestra la última versión confirmada.';

export type FavoriteSongModel = ReturnType<typeof useFavoriteSong>;

/**
 * Retained owner of the profile's favorite-song snapshot and editor drafts.
 *
 * `enabled` keeps the snapshot for the current owner identity; `foreground` allows requests.
 * The first read joins the caller's initial loading boundary through `initialPending`; later reads are
 * silent revalidations that never clear confirmed data, drafts or enabled controls. Writes supersede
 * reads and are always reconciled by GET before another mutation is allowed.
 */
export function useFavoriteSong(controller: SessionController, { enabled, foreground }: { enabled: boolean; foreground: boolean }) {
  useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const identity = enabled ? songOwnerIdentity(controller) : null;
  const [stored, setStored] = useState<FavoriteSongState | null>(null);
  const state = identity === null ? null : stored?.identity === identity ? stored : fresh(identity);
  const resources = useRef({ identity: null as string | null, serial: 0, read: null as AbortController | null,
    lookup: null as AbortController | null, write: null as AbortController | null });
  const owns = useCallback((id: string) => resources.current.identity === id && songOwnerIdentity(controller) === id, [controller]);
  const update = useCallback((id: string, change: (current: FavoriteSongState) => Partial<FavoriteSongState>) => {
    setStored(previous => {
      const current = previous?.identity === id ? previous : fresh(id);
      return { ...current, ...change(current) };
    });
  }, []);

  // Identity replacement synchronously retires every owned request; late responses fail `owns`.
  useLayoutEffect(() => {
    const owned = resources.current;
    owned.identity = identity; owned.serial++;
    return () => { owned.read?.abort(); owned.lookup?.abort(); owned.write?.abort(); owned.read = owned.lookup = owned.write = null; };
  }, [identity]);

  const read = useCallback(async (id: string, mode: 'initial' | 'silent' | 'explicit') => {
    const owned = resources.current;
    if (!owns(id)) return false;
    // Entry and resume reads deduplicate; an explicit retry replaces a pending read but never a write.
    if ((mode === 'silent' || mode === 'initial') && (owned.write || owned.read)) return false;
    if (mode === 'explicit' && owned.write) return false;
    owned.read?.abort();
    const request = new AbortController(), serial = ++owned.serial;
    owned.read = request;
    if (mode === 'explicit') update(id, () => ({ phase: 'read' }));
    const current = () => owns(id) && owned.serial === serial && !request.signal.aborted;
    try {
      const data = await readMusic(controller, request.signal);
      if (!current()) return false;
      update(id, () => ({
        settled: true, owner: data, needsRead: false, readError: '',
        ...(mode === 'explicit' ? { phase: '' as const } : {}),
        ...(data?.enabled ? {} : { editing: false, resultMode: null, rows: null, candidate: null, input: '' }),
      }));
      return true;
    } catch (failure) {
      if (!current()) return false;
      update(id, previous => denied(failure)
        ? { settled: true, owner: null, needsRead: true, readError: musicMessage(failure), editing: false, resultMode: null, rows: null, candidate: null, input: '', ...(mode === 'explicit' ? { phase: '' as const } : {}) }
        : { settled: true, needsRead: true, readError: previous.owner ? staleMessage : 'No pudimos cargar tu canción favorita.', ...(mode === 'explicit' ? { phase: '' as const } : {}) });
      return false;
    } finally {
      if (owned.read === request) owned.read = null;
    }
  }, [controller, owns, update]);

  // Initial read on entry; silent revalidation on later entries and healthy tab returns.
  const settled = !!state?.settled;
  const settledRef = useRef(settled); settledRef.current = settled;
  useEffect(() => {
    if (!identity || !foreground) return;
    void read(identity, settledRef.current ? 'silent' : 'initial');
    const visible = () => { if (document.visibilityState === 'visible') void read(identity, settledRef.current ? 'silent' : 'initial'); };
    document.addEventListener('visibilitychange', visible);
    const owned = resources.current;
    return () => {
      document.removeEventListener('visibilitychange', visible);
      // Leaving the surface retires reads and lookups; an accepted write still reconciles into the retained owner.
      owned.read?.abort(); owned.read = null; owned.serial++;
      if (owned.lookup) { owned.lookup.abort(); owned.lookup = null; update(identity, current => current.phase === 'search' || current.phase === 'resolve' || current.phase === 'read' ? { phase: '' } : {}); }
      else update(identity, current => current.phase === 'read' ? { phase: '' } : {});
    };
  }, [identity, foreground, read, update]);

  const busy = !!state?.phase;
  const value = state?.input.trim() ?? '', mode = lookupMode(value);
  const searchBlocked = !state?.owner?.searchAvailable || value.length < 2 || value.length > 100;
  const canLookup = !!state && foreground && !busy && !state.needsRead && !!state.owner?.enabled && mode !== 'invalid' && !(mode === 'search' && searchBlocked);

  const lookup = async () => {
    const owned = resources.current;
    if (!state || !canLookup || !owns(state.identity) || owned.lookup || owned.write) return;
    const id = state.identity, request = new AbortController();
    owned.lookup = request;
    update(id, () => ({ phase: mode as 'search' | 'resolve', error: '', resultMode: null, rows: null, candidate: null }));
    const current = () => owns(id) && owned.lookup === request && !request.signal.aborted;
    try {
      const results = await lookupMusic(controller, request.signal, mode as 'search' | 'resolve', value);
      if (!current()) return;
      update(id, () => ({ phase: '', resultMode: mode as 'search' | 'resolve', rows: results, error: results.length ? '' : 'No encontramos resultados. Probá con otro término o enlace.' }));
    } catch (failure) {
      if (!current()) return;
      update(id, () => ({ phase: '', error: musicMessage(failure, mode as 'search' | 'resolve') }));
      owned.lookup = null;
      // Availability may have changed (quota, disabled feature): revalidate without blocking the section.
      void read(id, 'silent');
    } finally {
      if (owned.lookup === request) owned.lookup = null;
    }
  };

  const change = async (song: Song | null) => {
    const owned = resources.current;
    if (!state || !foreground || busy || state.needsRead || !owns(state.identity) || owned.write || owned.lookup) return;
    if (song ? !state.owner?.enabled : !state.owner?.favoriteSong) return;
    const id = state.identity, request = new AbortController();
    owned.read?.abort(); owned.read = null; owned.serial++;
    owned.write = request;
    update(id, () => ({ phase: song ? 'save' : 'remove', error: '' }));
    let failure: unknown = null;
    try { await writeMusic(controller, request.signal, song); }
    catch (error) { failure = error ?? new Error('write'); }
    if (!owns(id) || owned.write !== request || request.signal.aborted) return;
    // A PUT/DELETE is only confirmed by the authoritative GET; the confirmed row stays until then. No read can
    // start while the write is owned, so only identity replacement (which aborts it) can retire this reconciliation.
    try {
      const data = await readMusic(controller, request.signal);
      if (!owns(id) || owned.write !== request || request.signal.aborted) return;
      const applied = (data?.favoriteSong?.videoId ?? null) === (song?.videoId ?? null);
      update(id, previous => ({
        phase: '', settled: true, owner: data, needsRead: false, readError: '',
        ...(!data?.enabled && song ? { editing: false, resultMode: null, rows: null, candidate: null, input: '' } : {}),
        ...(applied
          ? { editing: false, resultMode: null, rows: null, candidate: null, input: '', error: '', confirmed: previous.confirmed + 1 }
          : { error: failure ? musicMessage(failure) : 'No pudimos confirmar el cambio. Revisá la canción guardada.' }),
      }));
    } catch (readFailure) {
      if (!owns(id) || owned.write !== request || request.signal.aborted) return;
      update(id, () => denied(readFailure)
        ? { phase: '', owner: null, needsRead: true, readError: musicMessage(readFailure), editing: false, resultMode: null, rows: null, candidate: null, input: '' }
        : { phase: '', needsRead: true, readError: 'No pudimos confirmar el resultado. Actualizá la canción antes de volver a intentar.', error: failure ? musicMessage(failure) : '' });
    } finally {
      if (owned.write === request) owned.write = null;
    }
  };

  const edit = (editing: boolean) => {
    if (!state || busy) return;
    // Closing the editor deliberately discards the unsaved lookup draft; the saved song is untouched.
    update(state.identity, () => editing ? { editing, error: '' } : { editing, input: '', resultMode: null, rows: null, candidate: null, error: '' });
  };
  // Typing keeps the last results and selection visible; a new submitted lookup replaces them.
  const setInput = (input: string) => { if (state && !busy) update(state.identity, previous => ({ input, ...(previous.resultMode === 'resolve' ? { resultMode: null, rows: null } : {}) })); };
  const select = (candidate: Song) => { if (state && !busy && state.rows?.some(row => row.videoId === candidate.videoId)) update(state.identity, () => ({ candidate })); };

  return {
    state,
    /** The first read for an eligible identity is pending: callers keep their initial loading boundary. */
    initialPending: !!identity && foreground && !settled,
    busy, mode, canLookup, searchBlocked,
    lookup, edit, setInput, select,
    save: () => { if (state?.candidate) void change(state.candidate); },
    saveResolved: () => { if (state?.resultMode === 'resolve' && state.rows?.[0]) void change(state.rows[0]); },
    remove: () => { void change(null); },
    retry: () => { if (state) void read(state.identity, 'explicit'); },
  };
}
