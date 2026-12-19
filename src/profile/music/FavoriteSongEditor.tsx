import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { retryMoment } from './retryTime';
import { PreviewSlot, SongIdentity, YouTubeLink } from './SongRow';
import type { FavoriteSongModel, MusicOwner } from './useFavoriteSong';

const dailyLimits = new Set(['MUSIC_DAILY_LIMIT', 'MUSIC_PROVIDER_QUOTA']);

function availability(owner: MusicOwner) {
  const reason = owner.searchUnavailableReason, until = owner.retryAt === null ? '' : ' ' + retryMoment(owner.retryAt);
  if (owner.searchAvailable && reason === 'MUSIC_DAILY_LIMIT')
    return `Se alcanzó el límite diario de búsquedas nuevas. Las búsquedas recientes pueden seguir disponibles y podés volver a buscar${until || ' más tarde'}. También podés pegar el enlace de YouTube de la canción.`;
  if (owner.searchAvailable) return 'Buscá por canción o artista, o pegá el enlace de YouTube de la canción.';
  if (dailyLimits.has(reason)) return `Se alcanzó el límite diario de búsquedas. Podés volver a buscar${until || ' más tarde'}. Mientras tanto, pegá el enlace de YouTube de la canción.`;
  return 'La búsqueda no está disponible en este momento. Podés pegar el enlace de YouTube de la canción.';
}

/** Presentation of the retained owner model from `useFavoriteSong`; it owns no requests. */
export function FavoriteSongEditor({ model }: { model: FavoriteSongModel }) {
  const { state, busy, mode, canLookup, searchBlocked } = model;
  const heading = useRef<HTMLHeadingElement>(null), headingId = useId(), resultsId = useId(), hintId = useId();
  const confirmed = state?.confirmed ?? 0, seen = useRef(confirmed);
  useEffect(() => {
    if (confirmed !== seen.current) { seen.current = confirmed; heading.current?.focus({ preventScroll: true }); }
  }, [confirmed]);
  const results = useRef<HTMLDivElement>(null), preview = useRef<HTMLDivElement>(null);
  const scrollIntent = useRef<'results' | 'candidate' | null>(null);
  useEffect(() => {
    const clear = () => { scrollIntent.current = null; };
    const hide = () => { if (document.hidden) clear(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', clear);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', clear); };
  }, []);
  useLayoutEffect(() => {
    const target = scrollIntent.current === 'results' ? results.current : scrollIntent.current === 'candidate' ? preview.current : null;
    if (target && document.visibilityState === 'visible') {
      target.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
    if (target || state?.error) scrollIntent.current = null;
  });
  if (!state?.settled) return null;
  const { owner, phase, editing, rows, candidate } = state;
  if (!owner?.enabled && !owner?.favoriteSong && !state.readError) return null;
  const saved = owner?.favoriteSong ?? null;
  const writeBlocked = busy || state.needsRead;
  return <section className="home-card song-editor" aria-labelledby={headingId} aria-busy={phase === 'save' || phase === 'remove'}>
    <h3 id={headingId} ref={heading} tabIndex={-1}>Canción favorita</h3>
    {!editing && !saved && <p className="song-description">Es opcional y pública. Elegí una canción de YouTube para mostrar en tu perfil.</p>}
    {saved && <div className="song-saved">
      <SongIdentity song={saved}/>
      <div className="song-actions">
        {owner?.enabled && !editing && <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => model.edit(true)}>Reemplazar canción</button>}
        <button type="button" className="login-button login-outlined" disabled={writeBlocked} onClick={model.remove}>{phase === 'remove' ? 'Quitando canción…' : 'Quitar canción'}</button>
        <YouTubeLink song={saved}/>
      </div>
    </div>}
    {!saved && owner?.enabled && !editing && <div className="song-actions">
      <button type="button" className="login-button login-primary" disabled={busy} onClick={() => model.edit(true)}>Agregar canción</button>
    </div>}
    {editing && owner?.enabled && <form className="song-form" role="search" aria-label="Buscar canción" onSubmit={e => { e.preventDefault(); if (canLookup) { scrollIntent.current = 'results'; void model.lookup(); } }}>
      <label>Canción, artista o enlace de YouTube<input value={state.input} disabled={busy} maxLength={2048} aria-describedby={mode === 'invalid' || !state.error ? hintId : undefined} onChange={e => model.setInput(e.target.value)}/></label>
      {/* An operation alert already explains the current limit or failure; the standing hint returns afterwards. */}
      {(mode === 'invalid' || !state.error) && <p id={hintId} className="song-note">{mode === 'invalid' ? 'Ingresá un enlace de video de YouTube válido.' : availability(owner)}</p>}
      <div className="song-actions">
        <button className="login-button login-primary" disabled={!canLookup || mode === 'search' && searchBlocked}>{phase === 'search' || phase === 'resolve' ? 'Buscando…' : mode === 'resolve' ? 'Consultar enlace' : 'Buscar'}</button>
        <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => model.edit(false)}>Cancelar</button>
      </div>
      {state.resultMode === 'resolve' && rows?.[0] && <div ref={results} className="song-results-block">
        <button type="button" className="song-option" aria-label={'Guardar canción: ' + rows[0].title} disabled={writeBlocked} onClick={model.saveResolved}>
          <SongIdentity song={rows[0]}/><strong>{phase === 'save' ? 'Guardando…' : 'Guardar canción'}</strong>
        </button>
      </div>}
      {state.resultMode === 'search' && !!rows?.length && <div ref={results} className="song-results-block">
        <p id={resultsId} className="song-note">Tocá un resultado para escucharlo y elegirlo.</p>
        <ul className="song-results" aria-labelledby={resultsId}>{rows.map(song => {
          const selected = candidate?.videoId === song.videoId;
          return <li key={song.videoId}><button type="button" className="song-option" aria-pressed={selected} disabled={busy} onClick={() => { scrollIntent.current = 'candidate'; model.select(song); }}>
            <SongIdentity song={song}/><span className="song-check" aria-hidden="true">{selected ? '✓' : ''}</span>
          </button></li>;
        })}</ul>
      </div>}
      {candidate && <div ref={preview} className="song-candidate" role="group" aria-label="Canción seleccionada">
        <div className="song-candidate-head">
          <h4>Preview</h4>
          <SongIdentity song={candidate}/>
        </div>
        <PreviewSlot song={candidate}/>
        <button type="button" className="login-button login-primary" disabled={writeBlocked} onClick={model.save}>{phase === 'save' ? 'Guardando canción…' : 'Guardar canción'}</button>
      </div>}
    </form>}
    {state.error && <p role="alert">{state.error}</p>}
    {state.readError && <p role="alert">{state.readError} <button type="button" className="login-button login-outlined" disabled={busy} onClick={model.retry}>{phase === 'read' ? 'Actualizando…' : 'Actualizar canción'}</button></p>}
  </section>;
}
