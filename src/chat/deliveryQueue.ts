import type { Message, Reply } from './contracts';

/**
 * Lifecycle of one admitted message intent. `pending` means a request may be in flight.
 * A confirmed intent leaves the queue in the same state installation that adds its message.
 */
export type DeliveryPhase = 'preparing' | 'queued' | 'pending' | 'failed' | 'uncertain';
/** Reply presentation captured at admission, independent of the composer's current selection. */
export type ReplyPresentation = Reply & Partial<Pick<NonNullable<Message['replyTo']>, 'previewText' | 'senderId' | 'messageType' | 'audioDurationMillis'>>;
export interface Delivery {
  /** Stable local identity for rendering; never sent. */
  readonly key: number;
  readonly clientMessageId: string;
  readonly kind: 'text' | 'audio';
  /** Chat the intent was admitted for. Dispatch never crosses chats. */
  readonly scope: string;
  readonly content: string | null;
  /** Immutable audio bytes; null only while a direct-send recording is still being prepared. */
  readonly file: Blob | null;
  readonly durationMillis: number | null;
  readonly replyTo: Reply | null;
  readonly quote: ReplyPresentation | null;
  readonly phase: DeliveryPhase;
  /** A request for this UUID may have reached the server. */
  readonly dispatched: boolean;
  /** Why a failed intent stopped: offline holds are never resumed without an explicit retry. */
  readonly failure: 'offline' | 'rejected' | null;
  /** False when the same UUID cannot be replayed (idempotency conflict). */
  readonly retryable: boolean;
}
export type Outgoing = Pick<Delivery, 'clientMessageId' | 'kind' | 'content' | 'file' | 'replyTo'>;

/**
 * Conservative local backpressure. The backend accepts 60 message writes per user and minute and at
 * most two concurrent audio uploads server-wide; Web serializes POSTs, so these bounds only cap
 * retained private payloads: at most 8 intents, 3 audio intents and 6 MiB of audio bytes.
 */
export const DELIVERY_LIMITS = { intents: 8, audio: 3, audioBytes: 6 * 1024 * 1024 } as const;
/** Independent HEART requests in flight. Each target is admitted at most once at a time. */
export const REACTION_LIMIT = 4;

export type ReactionState = 'pending' | 'error';
export type Reactions = Readonly<Record<string, ReactionState>>;
export function withReaction(reactions: Reactions, id: string, value: ReactionState | null): Reactions {
  const next: Record<string, ReactionState> = { ...reactions };
  if (value) next[id] = value; else delete next[id];
  return next;
}
export const pendingReactions = (reactions: Reactions) => Object.values(reactions).filter(value => value === 'pending').length;

/** Ordered, bounded, memory-only intents owned by one chat session. Never persisted. */
export class DeliveryQueue {
  private items: Delivery[] = [];
  private sequence = 0;
  get list(): readonly Delivery[] { return this.items; }
  get head(): Delivery | undefined { return this.items[0]; }
  find(clientMessageId: string) { return this.items.find(item => item.clientMessageId === clientMessageId); }
  audioCount() { return this.items.filter(item => item.kind === 'audio').length; }
  /** Local capacity only; server eligibility and quota remain authoritative. */
  admits(kind: 'text' | 'audio', bytes = 0, quota: number | null = null) {
    if (this.items.length >= DELIVERY_LIMITS.intents) return false;
    if (kind === 'text') return true;
    const audio = this.items.filter(item => item.kind === 'audio');
    const retained = audio.reduce((sum, item) => sum + (item.file?.size ?? 0), 0);
    return audio.length < DELIVERY_LIMITS.audio && retained + bytes <= DELIVERY_LIMITS.audioBytes && (quota === null || audio.length < quota);
  }
  admit(intent: Omit<Delivery, 'key' | 'clientMessageId' | 'phase' | 'dispatched' | 'failure' | 'retryable'> & { phase: 'preparing' | 'queued' }) {
    const delivery: Delivery = { ...intent, key: ++this.sequence, clientMessageId: crypto.randomUUID(), dispatched: false, failure: null, retryable: true };
    this.items = [...this.items, delivery];
    return delivery;
  }
  /** Replace one intent immutably. Payload fields cannot change once admitted, except preparation fulfilment. */
  update(clientMessageId: string, patch: Partial<Pick<Delivery, 'phase' | 'dispatched' | 'failure' | 'retryable'>>) {
    let updated: Delivery | null = null;
    this.items = this.items.map(item => item.clientMessageId === clientMessageId ? (updated = { ...item, ...patch }) : item);
    return updated;
  }
  /** A direct-send recording finished preparation: its position was reserved at admission. */
  fulfil(clientMessageId: string, file: Blob, durationMillis: number, phase: 'queued' | 'failed') {
    let updated: Delivery | null = null;
    this.items = this.items.map(item => item.clientMessageId === clientMessageId && item.phase === 'preparing' && !item.file
      ? (updated = { ...item, file, durationMillis, phase, failure: phase === 'failed' ? 'offline' : null }) : item);
    return updated;
  }
  remove(clientMessageId: string) {
    const removed = this.find(clientMessageId) ?? null;
    if (removed) this.items = this.items.filter(item => item !== removed);
    return removed;
  }
  /** Remove every intent confirmed by authoritative messages; returns them in queue order. */
  confirmFrom(messages: readonly Message[], me: string) {
    const confirmed = this.items.filter(item => messages.some(message => confirmsOutgoing(message, item, me)));
    if (confirmed.length) this.items = this.items.filter(item => !confirmed.includes(item));
    return confirmed;
  }
  clear() { const retired = this.items; this.items = []; return retired; }
}

/** Head-of-line dispatch: later intents never overtake an earlier unresolved one. */
export function dispatchable(queue: DeliveryQueue) {
  const head = queue.head;
  return head?.phase === 'queued' && (head.kind === 'text' || !!head.file) ? head : null;
}
/** Dispatch is suspended by a failed or uncertain head; the composer stays available. */
export function suspended(queue: DeliveryQueue) {
  const phase = queue.head?.phase;
  return phase === 'failed' || phase === 'uncertain';
}

export function confirmsOutgoing(message: Message, outgoing: Outgoing, me: string) {
  if (message.senderId !== me || message.clientMessageId !== outgoing.clientMessageId) return false;
  if (outgoing.kind === 'audio') return message.messageType === 'AUDIO';
  const normalized = outgoing.content?.replace(/\r\n?/g, '\n').trim();
  return !!normalized && message.messageType === 'TEXT' && !message.audio &&
    message.content?.trim() === normalized && message.replyTo?.type === outgoing.replyTo?.type &&
    message.replyTo?.targetId === outgoing.replyTo?.targetId;
}

/**
 * Terminal cleanup distinguishes intents that may have reached the server from those that never
 * did. Only the former leave delivery unconfirmed.
 */
export function unresolvedNotice(items: readonly Delivery[]) {
  if (items.some(item => item.phase === 'pending' || item.phase === 'uncertain')) return 'No pudimos confirmar la entrega del mensaje.';
  if (items.length) return 'Los mensajes pendientes no se enviaron.';
  return '';
}
