import { useEffect, useState } from 'react';
import type { Song } from './api';
import './music.css';

export function SongRow({ song, playable = true }: { song: Song; playable?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const hide = () => { if (document.visibilityState !== 'visible') setOpen(false); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  return <div className="song-row">
    <div>{song.thumbnailUrl ? <img alt="" height="44" src={song.thumbnailUrl}/> : <span aria-hidden="true">♫</span>}
      <span><strong>{song.title}</strong><br/>{song.channelTitle}</span></div>
    <a href={song.watchUrl} target="_blank" rel="noopener noreferrer">Abrir en YouTube</a>
    {playable && song.embeddable && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Cerrar reproductor' : 'Ver reproductor'}</button>}
    {open && playable && song.embeddable && <iframe title={'YouTube · ' + song.title} referrerPolicy="strict-origin-when-cross-origin" src={'https://www.youtube.com/embed/' + song.videoId + '?end=30'}/>}
  </div>;
}

