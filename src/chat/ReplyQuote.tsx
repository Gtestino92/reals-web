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
export function ReplyQuote({ label, text }: { label: string; text: string }) {
  return <div className="chat-quote-content"><strong>{label}</strong><span>{text}</span></div>;
}
