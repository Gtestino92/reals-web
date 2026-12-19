import { useEffect, useId, useRef } from 'react';
import { SongIdentity, SongPlayer, YouTubeLink } from './SongRow';
import type { FavoriteSongModel } from './useFavoriteSong';

/** Presentation of the retained owner model from `useFavoriteSong`; it owns no requests. */
export function FavoriteSongEditor({ model }: { model: FavoriteSongModel }) {
  const { state, busy, mode, canLookup, searchBlocked } = model;
  const heading = useRef<HTMLHeadingElement>(null), headingId = useId(), resultsId = useId();
  const confirmed = state?.confirmed ?? 0, seen = useRef(confirmed);
  useEffect(() => {
    if (confirmed !== seen.current) { seen.current = confirmed; heading.current?.focus({ preventScroll: true }); }
  }, [confirmed]);
  if (!state?.settled) return null;
  const { owner, phase, editing, rows, candidate } = state;
  if (!owner?.enabled && !owner?.favoriteSong && !state.readError) return null;
  const saved = owner?.favoriteSong ?? null;
  const writeBlocked = busy || state.needsRead;
  return <section className="home-card song-editor" aria-labelledby={headingId} aria-busy={phase === 'save' || phase === 'remove'}>
    <h3 id={headingId} ref={heading} tabIndex={-1}>Canción favorita</h3>
    {saved ? <div className="song-saved">
      <SongIdentity song={saved}/>
      <div className="song-actions">
        <YouTubeLink song={saved}/>
        {owner?.enabled && !editing && <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => model.edit(true)}>Reemplazar canción</button>}
        <button type="button" className="login-button login-outlined" disabled={writeBlocked} onClick={model.remove}>{phase === 'remove' ? 'Quitando canción…' : 'Quitar canción'}</button>
      </div>
    </div> : owner?.enabled && !editing && <>
      <p>Opcional. Elegí una canción de YouTube para mostrar en tu perfil.</p>
      <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => model.edit(true)}>Agregar canción</button>
    </>}
    {state.notice && <p role="status">{state.notice}</p>}
    {editing && owner?.enabled && <form className="song-form" onSubmit={e => { e.preventDefault(); void model.lookup(); }}>
      <label>Canción, artista o enlace de YouTube<input value={state.input} disabled={busy} maxLength={2048} onChange={e => model.setInput(e.target.value)}/></label>
      <p className="song-note">{owner.searchAvailable && owner.searchUnavailableReason === 'MUSIC_DAILY_LIMIT'
        ? 'Se alcanzó el límite diario de búsquedas. Es posible que algunos resultados sigan disponibles. También podés pegar un enlace de YouTube.'
        : 'La búsqueda está sujeta a disponibilidad de YouTube. También podés pegar directamente el enlace de una canción.'}</p>
      {!owner.searchAvailable && <p className="song-note">{owner.searchUnavailableReason === 'MUSIC_DAILY_LIMIT' || owner.searchUnavailableReason === 'MUSIC_PROVIDER_QUOTA'
        ? 'Se alcanzó el límite diario de búsquedas.' : 'La búsqueda no está disponible en este momento.'}{owner.retryAt && ' Podés reintentar a partir de ' + owner.retryAt + '.'}</p>}
      {mode === 'invalid' && <p>Ingresá un enlace de video de YouTube válido.</p>}
      <div className="song-actions">
        <button className="login-button login-primary" disabled={!canLookup || mode === 'search' && searchBlocked}>{phase === 'search' || phase === 'resolve' ? 'Consultando…' : mode === 'resolve' ? 'Consultar enlace' : 'Buscar'}</button>
        <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => model.edit(false)}>Cancelar</button>
      </div>
      {!!rows?.length && <>
        <p id={resultsId} className="song-note">{rows.length === 1 ? 'Tocá el resultado para seleccionarlo.' : 'Tocá un resultado para seleccionarlo.'} Guardar es un paso aparte.</p>
        <ul className="song-results" aria-labelledby={resultsId}>{rows.map(song => {
          const selected = candidate?.videoId === song.videoId;
          return <li key={song.videoId}><button type="button" className="song-option" aria-pressed={selected} disabled={busy} onClick={() => model.select(song)}>
            <SongIdentity song={song}/><span className="song-check" aria-hidden="true">{selected ? '✓' : ''}</span>
          </button></li>;
        })}</ul>
      </>}
      {candidate && <div className="song-candidate" aria-label="Canción seleccionada" role="group">
        <p className="song-note">Seleccionada</p>
        <SongIdentity song={candidate}/>
        <button type="button" className="login-button login-primary" disabled={writeBlocked} onClick={model.save}>{phase === 'save' ? 'Guardando canción…' : 'Guardar canción'}</button>
        <SongPlayer key={candidate.videoId} song={candidate}/>
      </div>}
    </form>}
    {state.error && <p role="alert">{state.error}</p>}
    {state.readError && <p role="alert">{state.readError} <button type="button" disabled={busy} onClick={model.retry}>{phase === 'read' ? 'Actualizando…' : 'Actualizar canción'}</button></p>}
  </section>;
}
