import { useState, type RefObject } from 'react';
import type { Message } from './contracts';

function audioQuoteText(durationMillis?: number | null) {
  if (durationMillis == null || !Number.isFinite(durationMillis) || durationMillis <= 0) {
    return 'Mensaje de audio';
  }

  const seconds = Math.ceil(durationMillis / 1000);
  const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return `Mensaje de audio (${duration})`;
}

export function replyPreview(citation: NonNullable<Message['replyTo']>, me: string, partnerId: string | undefined, partnerName: string | undefined) {
  return {
    label: citation.type === 'GUIDANCE_QUESTION' ? 'Pregunta' : citation.senderId === me ? 'Vos' : citation.senderId && citation.senderId === partnerId ? partnerName || 'Tu match' : 'Respuesta',
    text: citation.messageType === 'AUDIO' ? audioQuoteText(citation.audioDurationMillis) : citation.previewText || 'Contenido no disponible',
  };
}
export function revealCitation(root: HTMLElement | null, list: HTMLElement | null, following: RefObject<boolean>, citation: { type: string; targetId: string } | null | undefined) {
  if (!root || !list || !citation) return false;
  if (citation.type !== 'GUIDANCE_QUESTION' && citation.type !== 'MESSAGE') return false;
  const question = citation.type === 'GUIDANCE_QUESTION';
  const target = Array.from((question ? root : list).querySelectorAll<HTMLElement>(question ? '[data-question-id]' : '[data-message-id]'))
    .find(row => (question ? row.dataset.questionId : row.dataset.messageId) === citation.targetId);
  if (!target) return false;
  if (!question) {
    list.scrollTop += target.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - target.clientHeight) / 2;
    following.current = list.scrollHeight - list.scrollTop - list.clientHeight < 100;
  }
  target.classList.remove('chat-citation-highlight');
  void target.offsetWidth;
  target.classList.add('chat-citation-highlight');
  return true;
}

export function ReplyQuote({ label, text, navigate }: { label: string; text: string; navigate?: (() => boolean) | undefined }) {
  const [unavailable, setUnavailable] = useState(false);
  if (navigate) return <><button type="button" className="chat-quote-content chat-quote-link" aria-label={`Ir a la cita de ${label}: ${text}`}
    onMouseDown={event => { if (document.activeElement instanceof HTMLTextAreaElement) event.preventDefault(); }}
    onClick={event => {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
      setUnavailable(!navigate());
    }}><strong>{label}</strong><span>{text}</span></button>
    {unavailable && <small role="status">El original no está disponible.</small>}</>;
  return <div className="chat-quote-content"><strong>{label}</strong><span>{text}</span></div>;
}
