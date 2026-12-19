import { useId, useState, type MouseEvent, type RefObject } from 'react';
import type { Song } from '../profile/music/api';
import { SongIdentity, YouTubeLink } from '../profile/music/SongRow';
import { ChatIcon } from './ChatIcon';
import { preserveTextDraftFocus } from './ChatControls';

const storageKey = (owner: string) => `reals.chat.song.dismissed.${encodeURIComponent(owner)}`;

/** First Chats where this account permanently dismissed the disclosure (32 most recent). Never song metadata. */
export function readSongDismissals(owner: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey(owner)) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string').slice(-32) : [];
  } catch { return []; }
}

export function storeSongDismissal(owner: string, chat: string) {
  try {
    localStorage.setItem(storageKey(owner), JSON.stringify([...readSongDismissals(owner).filter(id => id !== chat), chat].slice(-32)));
  } catch { /* Keep the dismissal for this view. */ }
}

/**
 * Partner's favorite song disclosed by the authoritative First Chat snapshot. Collapsed on every mount: the
 * caller keys it by account, chat and video, so replacement, access loss or removal never reopens it. The
 * thumbnail exists only while expanded. The external link is the only playback path: no embed, tracking or reward.
 */
export function FavoriteSongDisclosure({ song, draft, onDismiss }: {
  song: Song; draft: RefObject<HTMLTextAreaElement | null>; onDismiss: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const details = useId();
  // Taps keep an already focused draft (and its virtual keyboard); keyboard activation is unaffected.
  const keepDraft = (event: MouseEvent<Element>) => preserveTextDraftFocus(event, draft.current);
  return <aside className="chat-panel chat-song" aria-label="Canción favorita">
    <div className="chat-song-bar">
      <button type="button" className="chat-song-toggle" aria-expanded={expanded} aria-controls={expanded ? details : undefined}
        onPointerDown={keepDraft} onMouseDown={keepDraft} onClick={() => setExpanded(open => !open)}>
        <span className="chat-song-note" aria-hidden="true">♫</span>
        <span className="chat-song-label">Descubrí su canción favorita</span>
        <span className="chat-song-chevron" aria-hidden="true"><ChatIcon name="next"/></span>
      </button>
      <button type="button" className="chat-icon-button chat-song-dismiss" aria-label="Descartar canción favorita"
        onPointerDown={keepDraft} onMouseDown={keepDraft} onClick={onDismiss}><ChatIcon name="close"/></button>
    </div>
    {expanded && <div id={details} className="chat-song-details">
      <SongIdentity song={song}/>
      <YouTubeLink song={song}/>
    </div>}
  </aside>;
}
