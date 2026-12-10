import type { ReactNode } from 'react';
import type { Delivery } from './deliveryQueue';
import { ReplyQuote } from './ReplyQuote';
import { ChatIcon } from './ChatIcon';
import { MessageText } from './MessageText';

const phaseLabel = (delivery: Delivery, verifying: boolean) => {
  if (delivery.phase === 'preparing') return 'Preparando audio…';
  if (delivery.phase === 'queued') return 'En cola';
  if (delivery.phase === 'pending') return 'Enviando…';
  if (verifying) return 'Verificando el envío…';
  if (delivery.phase === 'uncertain') return 'Sin confirmar';
  return delivery.failure === 'offline' ? 'Falló el envío. Sin conexión.' : 'Falló el envío';
};

/** One admitted intent, rendered after confirmed history in admission order. Never a confirmed bubble. */
export function OutgoingMessage({ message, continuation, quote, navigate, verifying = false, children }: {
  navigate?: (() => boolean) | undefined; message: Delivery; verifying?: boolean; continuation: boolean; quote: { label: string; text: string } | null; children?: ReactNode;
}) {
  const working = message.phase === 'pending' || message.phase === 'preparing';
  return <li className={`chat-message-row outgoing${continuation ? ' chat-message-continuation' : ''}`} data-delivery={message.phase}>
    <div className="reply-swipe"><article className="chat-message outgoing">
      {quote && <blockquote className="chat-quote"><ReplyQuote navigate={navigate} {...quote}/></blockquote>}
      {message.kind === 'audio' ? (
        <div className="chat-playback chat-audio-pending">
          <ChatIcon name="mic"/>
          <span>Audio</span>
          {working && (
            <span className="chat-spinner" aria-hidden="true"/>
          )}
        </div>
      ) : <MessageText content={message.content ?? ''}/>}
      <span className="chat-delivery" role="status">{phaseLabel(message, verifying)}</span>
      {children}
    </article></div>
  </li>;
}
