import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Song } from './api';
import './music.css';

const embedUrl = (song: Song) => 'https://www.youtube.com/embed/' + song.videoId + '?end=30&playsinline=1';
const previewNote = 'Reproductor de YouTube. Muestra el comienzo del video, no un clip de audio; adelantar, repetir o los anuncios pueden cambiar la duración.';

/** Plain song metadata: unmodified thumbnail (or a neutral icon), original title and channel. Never plays. */
export function SongIdentity({ song }: { song: Song }) {
  // Phrasing content only: the identity also labels result buttons.
  return <span className="song-identity">
    {song.thumbnailUrl ? <img alt="" src={song.thumbnailUrl}/> : <span className="song-icon" aria-hidden="true">♫</span>}
    <span className="song-text"><strong>{song.title}</strong>{' '}<span>{song.channelTitle}</span></span>
  </span>;
}

export function YouTubeLink({ song }: { song: Song }) {
  return <a className="song-link" href={song.watchUrl} target="_blank" rel="noopener noreferrer">Abrir en YouTube</a>;
}

/**
 * Optional official YouTube preview for one song. The visible embed opens only on request, keeps the
 * native player UI and closes on page hide or unmount (selection, access or surface change). `end=30` asks
 * the player to stop after the opening segment; seeking, replay and ads can change that experience.
 */
export function SongPlayer({ song }: { song: Song }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const hide = () => { if (document.visibilityState !== 'visible') setOpen(false); };
    const leave = () => setOpen(false);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); };
  }, [open]);
  return <div className="song-player">
    {song.embeddable
      ? <button type="button" className="login-button login-outlined" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Cerrar vista previa' : 'Ver vista previa'}</button>
      : <p className="song-note">La vista previa no está disponible para este video. Podés escucharlo en YouTube.</p>}
    {open && song.embeddable && <>
      <iframe key={song.videoId} title={'Vista previa de YouTube: ' + song.title} referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; fullscreen" allowFullScreen
        src={embedUrl(song)}/>
      <p className="song-note">{previewNote} Si no se reproduce, abrilo en YouTube.</p>
    </>}
    <YouTubeLink song={song}/>
  </div>;
}

/**
 * Stable preview slot for the owner's selected candidate. Selecting a song is the explicit request: the embed
 * loads (never autoplays) in the same fixed frame, and choosing another song mounts a fresh embed there. Hide or
 * pagehide disposes the embed; it stays closed for that song until asked again, and unmount disposes it.
 */
export function PreviewSlot({ song }: { song: Song }) {
  const [closed, setClosed] = useState<string | null>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = slot.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => setNarrow(element.clientWidth < 200);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const open = !narrow && song.embeddable && closed !== song.videoId;
  useEffect(() => {
    if (!open) return;
    const hide = () => { if (document.visibilityState !== 'visible') setClosed(song.videoId); };
    const leave = () => setClosed(song.videoId);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); };
  }, [open, song.videoId]);
  return <div ref={slot} className="song-slot">
    {!narrow && <div className="song-frame">
      {/* Keyed by video: changing a live iframe's src adds a joint session history entry, so Back (and the
          app's history.go) would step the embed instead of the page. A fresh iframe per song adds none. */}
      {open ? <iframe key={song.videoId} title={'Vista previa de YouTube: ' + song.title} referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; fullscreen" allowFullScreen src={embedUrl(song)}/>
        : <div className="song-frame-empty">{song.embeddable
          ? <button type="button" className="song-poster" aria-label="Ver vista previa" onClick={() => setClosed(null)}>{song.thumbnailUrl && <img src={song.thumbnailUrl} alt=""/>}<span aria-hidden="true">▶</span></button>
          : <p>La vista previa no está disponible para este video.</p>}</div>}
    </div>}
    <YouTubeLink song={song}/>
  </div>;
}

/** Public profile song: identity plus, only where playback is authorized, the optional preview. */
export function SongRow({ song, playable }: { song: Song; playable: boolean }) {
  return <div className="song-row">
    <SongIdentity song={song}/>
    {playable ? <SongPlayer song={song}/> : <YouTubeLink song={song}/>}
  </div>;
}
