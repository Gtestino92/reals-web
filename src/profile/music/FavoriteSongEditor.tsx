import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError } from '../../auth/api';
import type { SessionController } from '../../auth/session';
import { lookupMode, lookupMusic, readMusic, writeMusic, type Song } from './api';
import { SongRow } from './SongRow';

function message(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 429) return error instanceof ApiError && error.retryAfterSeconds !== undefined
    ? `Se alcanzó el límite de solicitudes. Reintentá en ${error.retryAfterSeconds} segundos.`
    : 'Se alcanzó el límite de solicitudes. Intentá más tarde.';
  if (status === 503) return 'YouTube no está disponible. Intentá más tarde.';
  if ([400, 404, 422].includes(status)) return 'No encontramos una canción disponible. Probá con otra.';
  return 'No pudimos completar la solicitud. Revisá tu conexión.';
}
function editorIdentity(controller: SessionController) {
  const { phase, account, profile } = controller.snapshot;
  return phase === 'ready' && account && profile?.userId === account.id &&
    (profile.status === 'ACTIVE' || profile.status === 'DRAFT')
    ? JSON.stringify([controller.sessionGeneration, account.id, profile.id]) : null;
}

export function FavoriteSongEditor({ controller }: { controller: SessionController }) {
  useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const identity = editorIdentity(controller);
  return identity && <OwnedEditor key={identity} controller={controller} identity={identity}/>;
}

function OwnedEditor({ controller, identity }: { controller: SessionController; identity: string }) {
  const owns = useCallback(() => identity === editorIdentity(controller) && document.visibilityState === 'visible', [controller, identity]);
  const [owner, setOwner] = useState<Awaited<ReturnType<typeof readMusic>>>(null);
  const [editing, setEditing] = useState(false), [input, setInput] = useState('');
  const [rows, setRows] = useState<Song[]>([]), [candidate, select] = useState<Song | null>(null);
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [needsRead, setNeedsRead] = useState(true);
  const current = useRef<AbortController | null>(null);
  const start = (action: string) => {
    current.current?.abort();
    const request = new AbortController();
    current.current = request; setBusy(action); setError('');
    return request.signal;
  };
  const finish = (signal: AbortSignal) => {
    if (!signal.aborted && owns()) { current.current = null; setBusy(''); }
  };
  const refresh = useCallback(async (notice = '') => {
    if (!owns()) return;
    const signal = start('read');
    try {
      const data = await readMusic(controller, signal);
      if (!signal.aborted && owns()) {
        setOwner(data); setNeedsRead(false); setError(notice);
        if (!data?.enabled) { setEditing(false); setRows([]); select(null); }
      }
    } catch (failure) {
      if (!signal.aborted && owns()) {
        if (failure instanceof ApiError && [401,403].includes(failure.status)) { setOwner(null); setEditing(false); setRows([]); select(null); }
        setNeedsRead(true); setError(message(failure));
      }
    } finally { finish(signal); }
  }, [controller, owns]);
  useLayoutEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
      else { current.current?.abort(); current.current = null; setBusy(''); }
    };
    visible(); document.addEventListener('visibilitychange', visible);
    return () => { current.current?.abort(); document.removeEventListener('visibilitychange', visible); };
  }, [refresh]);
  const value = input.trim(), mode = lookupMode(value);
  async function lookup() {
    if (!owns() || current.current || mode === 'invalid' || !owner?.enabled || needsRead ||
      mode === 'search' && (!owner.searchAvailable || value.length < 2 || value.length > 100)) return;
    const signal = start(mode); setRows([]); select(null);
    try {
      const results = await lookupMusic(controller, signal, mode, value);
      if (!signal.aborted && owns()) { setRows(results); if (!results.length) setError('No encontramos resultados. Probá con otro término o enlace.'); }
    } catch (failure) {
      if (!signal.aborted && owns()) void refresh(message(failure));
    } finally { finish(signal); }
  }
  async function change(song: Song | null) {
    if (!owns() || current.current || needsRead || (song && !owner?.enabled)) return;
    const signal = start('write'); setNeedsRead(true);
    let notice = '';
    try {
      await writeMusic(controller, signal, song);
      if (!signal.aborted && owns()) { select(null); setRows([]); setEditing(false); setInput(''); }
    } catch (failure) { notice = message(failure); }
    if (!signal.aborted && owns()) await refresh(notice);
  }
  if (!owner?.enabled && !owner?.favoriteSong && !error) return null;
  return <section className="home-card"><h3>Canción favorita</h3>
    {owner?.favoriteSong && <><SongRow key={`${owner.enabled}/${owner.favoriteSong.videoId}`} song={owner.favoriteSong} playable={owner.enabled}/>
      <button type="button" disabled={!!busy || needsRead} onClick={() => void change(null)}>Quitar canción</button></>}
    {owner?.enabled && <button type="button" aria-expanded={editing} disabled={!!busy} onClick={() => setEditing(!editing)}>{editing ? 'Cerrar edición' : owner.favoriteSong ? 'Reemplazar canción' : 'Agregar canción'}</button>}
    {editing && owner?.enabled && <form onSubmit={e => { e.preventDefault(); void lookup(); }}>
      <label>Canción, artista o enlace de YouTube<input value={input} disabled={!!busy} maxLength={2048} onChange={e => { setInput(e.target.value); setRows([]); select(null); }}/></label>
      <p>{owner.searchAvailable && owner.searchUnavailableReason === 'MUSIC_DAILY_LIMIT'
        ? 'Se alcanzó el límite diario de búsquedas. Es posible que algunos resultados sigan disponibles. También podés pegar un enlace de YouTube.'
        : 'La búsqueda está sujeta a disponibilidad de YouTube. También podés pegar directamente el enlace de una canción.'}</p>
      {!owner.searchAvailable && <p>{owner.searchUnavailableReason === 'MUSIC_DAILY_LIMIT' || owner.searchUnavailableReason === 'MUSIC_PROVIDER_QUOTA'
        ? 'Se alcanzó el límite diario de búsquedas.' : 'La búsqueda no está disponible en este momento.'}{owner.retryAt && ' Podés reintentar a partir de ' + owner.retryAt + '.'}</p>}
      {mode === 'invalid' && <p>Ingresá un enlace de video de YouTube válido.</p>}
      <button disabled={!!busy || needsRead || mode === 'invalid' || mode === 'search' && (!owner.searchAvailable || value.length < 2 || value.length > 100)}>{mode === 'resolve' ? 'Consultar enlace' : 'Buscar'}</button>
      {rows.map(song => <div key={song.videoId}><SongRow song={song}/><button type="button" disabled={!!busy} aria-pressed={candidate?.videoId === song.videoId} onClick={() => select(song)}>Elegir {song.title}</button></div>)}
      {candidate && <button type="button" disabled={!!busy || needsRead} onClick={() => void change(candidate)}>Guardar canción</button>}
    </form>}
    {busy && busy !== 'read' && <p role="status">{busy === 'write' ? 'Guardando…' : 'Consultando…'}</p>}
    {error && <p role="alert">{error} {needsRead && <button type="button" disabled={!!busy} onClick={() => void refresh()}>Actualizar canción</button>}</p>}
  </section>;
}
