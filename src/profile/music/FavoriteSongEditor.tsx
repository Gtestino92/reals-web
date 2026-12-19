import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../../auth/sign-out.css';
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

/** Desktop pointer convention shared with the global backdrop rules; touch layouts scroll naturally. */
const desktopPointer = '(hover: hover) and (pointer: fine)';

/**
 * A tall desktop viewport can reach the end of the page before a revealed block reaches the top, so the browser
 * clamps the scroll and the block stays where it was. Size an empty spacer at the end of the document to the
 * missing distance; it is never placed between profile cards, is never used on touch layouts, and is cleared
 * when results and Preview are gone or the editor closes.
 */
function reserveScrollRoom(target: HTMLElement, room: HTMLElement) {
  if (window.matchMedia?.(desktopPointer).matches !== true) { room.style.height = ''; return; }
  const reserved = room.offsetHeight, margin = parseFloat(getComputedStyle(target).scrollMarginBlockStart) || 0;
  const reachable = document.documentElement.scrollHeight - reserved - window.innerHeight;
  const missing = Math.ceil(target.getBoundingClientRect().top + window.scrollY - margin - reachable);
  room.style.height = missing > 0 ? missing + 'px' : '';
}

/** Presentation of the retained owner model from `useFavoriteSong`; it owns no requests. */
export function FavoriteSongEditor({ model }: { model: FavoriteSongModel }) {
  const { state, busy, mode, canLookup, searchBlocked } = model;
  const heading = useRef<HTMLHeadingElement>(null), headingId = useId(), resultsId = useId(), hintId = useId();
  const confirmed = state?.confirmed ?? 0, seen = useRef(confirmed);
  useEffect(() => {
    if (confirmed !== seen.current) { seen.current = confirmed; heading.current?.focus({ preventScroll: true }); }
  }, [confirmed]);
  const results = useRef<HTMLDivElement>(null), preview = useRef<HTMLDivElement>(null), scrollRoom = useRef<HTMLDivElement>(null);
  const scrollIntent = useRef<'results' | 'candidate' | null>(null);
  useEffect(() => {
    const clear = () => { scrollIntent.current = null; };
    const hide = () => { if (document.hidden) clear(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', clear);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', clear); };
  }, []);
  useLayoutEffect(() => {
    const room = scrollRoom.current;
    // The reserve lives only while results or Preview can still be revealed.
    if (room && !state?.rows?.length && !state?.candidate) room.style.height = '';
    const target = scrollIntent.current === 'results' ? results.current : scrollIntent.current === 'candidate' ? preview.current : null;
    if (target && document.visibilityState === 'visible') {
      if (room) reserveScrollRoom(target, room);
      target.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
    if (target || state?.error) scrollIntent.current = null;
  });
  // Removal asks first, following the shared Reals confirmation dialog; only Quitar canción there sends DELETE.
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const removeTrigger = useRef<HTMLButtonElement>(null), removeDialog = useRef<HTMLDialogElement>(null), removeCancel = useRef<HTMLButtonElement>(null);
  const removeTitle = useId(), removeDescription = useId();
  const removalOpen = confirmRemoval && !!state?.owner?.favoriteSong;
  useLayoutEffect(() => {
    if (!removalOpen) return;
    const node = removeDialog.current, trigger = removeTrigger.current;
    node?.showModal(); removeCancel.current?.focus();
    const back = () => setConfirmRemoval(false);
    window.addEventListener('popstate', back);
    // Closing for any reason (including the saved song disappearing) retires the request; it never reopens by itself.
    return () => { window.removeEventListener('popstate', back); node?.close(); setConfirmRemoval(false); if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, [removalOpen]);
  if (!state?.settled) return null;
  const { owner, phase, editing, rows, candidate } = state;
  if (!owner?.enabled && !owner?.favoriteSong && !state.readError) return null;
  const saved = owner?.favoriteSong ?? null;
  const writeBlocked = busy || state.needsRead;
  return <><section className="home-card profile-question-entry song-editor" aria-labelledby={headingId} aria-busy={phase === 'save' || phase === 'remove'}>
    <h3 id={headingId} ref={heading} tabIndex={-1}>Canción favorita</h3>
    {!editing && !saved && <p className="song-description">Es opcional y pública. Elegí una canción de YouTube para mostrar en tu perfil.</p>}
    {saved && <div className="song-saved">
      <SongIdentity song={saved}/>
      <YouTubeLink song={saved}/>
      {/* Two equal management columns; Quitar keeps its column when Reemplazar is unavailable. */}
      <div className="song-manage">
        {owner?.enabled && !editing && <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => model.edit(true)}>Reemplazar</button>}
        <button type="button" ref={removeTrigger} className="login-button login-outlined" disabled={writeBlocked} onClick={() => setConfirmRemoval(true)}>{phase === 'remove' ? 'Quitando…' : 'Quitar'}</button>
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
      {/* A resolved link saves in one action: its metadata, then the full-width primary save (no Preview). */}
      {state.resultMode === 'resolve' && rows?.[0] && <div ref={results} className="song-results-block song-resolved" role="group" aria-label="Canción encontrada">
        <SongIdentity song={rows[0]}/>
        <button type="button" className="login-button login-primary" disabled={writeBlocked} onClick={model.saveResolved}>{phase === 'save' ? 'Guardando canción…' : 'Guardar canción'}</button>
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
        {/* The selected row above already shows the title and channel; Preview carries only the player. */}
        <h4>Preview</h4>
        <PreviewSlot song={candidate}/>
        <button type="button" className="login-button login-primary" disabled={writeBlocked} onClick={model.save}>{phase === 'save' ? 'Guardando canción…' : 'Guardar canción'}</button>
      </div>}
    </form>}
    {state.error && <p role="alert">{state.error}</p>}
    {state.readError && <p role="alert">{state.readError} <button type="button" className="login-button login-outlined" disabled={busy} onClick={model.retry}>{phase === 'read' ? 'Actualizando…' : 'Actualizar canción'}</button></p>}
  </section>
    {/* The reserve sits at the end of the scrollable document, after every profile card. */}
    {editing && createPortal(<div ref={scrollRoom} className="song-scroll-room" aria-hidden="true"/>, document.body)}
    {removalOpen && <dialog ref={removeDialog} className="reals-sign-out-dialog" aria-labelledby={removeTitle} aria-describedby={removeDescription}
      onCancel={event => { event.preventDefault(); setConfirmRemoval(false); }}>
      <h2 id={removeTitle}>¿Quitar la canción favorita?</h2>
      <p id={removeDescription}>La canción dejará de mostrarse en tu perfil.</p>
      <div className="sign-out-actions"><button type="button" ref={removeCancel} className="login-button login-outlined" onClick={() => setConfirmRemoval(false)}>Cancelar</button>
        <button type="button" className="login-button login-primary" disabled={writeBlocked} onClick={() => { setConfirmRemoval(false); model.remove(); }}>Quitar canción</button></div>
    </dialog>}
  </>;
}
