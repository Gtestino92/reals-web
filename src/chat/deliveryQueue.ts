import { ApiError } from '../auth/api';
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
  /**
   * Sticky: an earlier attempt ended without a definitive outcome, so the server may hold this UUID.
   * A later rejection of a repeated attempt (rate limit, authorization, lifecycle) proves nothing
   * about the earlier one; only authoritative history or an acknowledgement resolves it.
   */
  readonly ambiguous: boolean;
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
  admit(intent: Omit<Delivery, 'key' | 'clientMessageId' | 'phase' | 'dispatched' | 'ambiguous' | 'failure' | 'retryable'> & { phase: 'preparing' | 'queued' }) {
    const delivery: Delivery = { ...intent, key: ++this.sequence, clientMessageId: crypto.randomUUID(), dispatched: false, ambiguous: false, failure: null, retryable: true };
    this.items = [...this.items, delivery];
    return delivery;
  }
  /** Replace one intent immutably. Payload fields cannot change once admitted, except preparation fulfilment. */
  update(clientMessageId: string, patch: Partial<Pick<Delivery, 'phase' | 'dispatched' | 'ambiguous' | 'failure' | 'retryable'>>) {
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
  /** Retire every intent that cannot have reached the server; unconfirmed ones stay visible. */
  retireUnsent() {
    const retired = this.items.filter(item => !mayBeCommitted(item));
    if (retired.length) this.items = this.items.filter(item => mayBeCommitted(item));
    return retired;
  }
}

/** The server may hold this UUID: in flight, unconfirmed, or unconfirmed by an earlier attempt. */
export const mayBeCommitted = (item: Delivery) => item.phase === 'pending' || item.phase === 'uncertain' || item.ambiguous;
/**
 * Classify one failed attempt. Without a response (network, 5xx, malformed acknowledgement) the
 * outcome is unknown. A sticky ambiguous intent is never downgraded by a later rejection, including
 * an idempotency conflict: the Backend also reports an unresolved idempotency race with that code, so
 * it is not evidence that the UUID was never committed. Retryability is separate from certainty: an
 * idempotency conflict is never blindly retried, whatever the delivery certainty.
 */
export function attemptOutcome(item: Pick<Delivery, 'ambiguous'> | undefined, failure: unknown) {
  const api = failure instanceof ApiError ? failure : null, code = api?.code ?? '';
  const unknown = !api || api.status === 0 || api.status >= 500 || api.kind === 'invalid';
  const retryable = !code.includes('IDEMPOTENCY');
  if (unknown || item?.ambiguous) return { phase: 'uncertain' as const, failure: null, ambiguous: true, retryable };
  return { phase: 'failed' as const, failure: 'rejected' as const, ambiguous: false, retryable };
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
 * did, per item: a mixed queue is never reported as wholly delivered or wholly unsent.
 */
export function unresolvedNotice(items: readonly Delivery[]) {
  const unconfirmed = items.filter(mayBeCommitted).length, unsent = items.length - unconfirmed;
  const parts: string[] = [];
  if (unconfirmed) parts.push(unconfirmed === 1 ? 'No pudimos confirmar la entrega del mensaje.' : `No pudimos confirmar la entrega de ${unconfirmed} mensajes.`);
  if (unsent) parts.push(unconfirmed
    ? unsent === 1 ? 'El otro mensaje pendiente no se envió.' : `Los otros ${unsent} mensajes pendientes no se enviaron.`
    : unsentNotice(unsent));
  return parts.join(' ');
}
export const unsentNotice = (count: number) => count === 1 ? 'El mensaje pendiente no se envió.' : 'Los mensajes pendientes no se enviaron.';

/**
 * Confirmed audio that the displayed quota may not reflect yet. An acknowledgement removes the
 * intent from the queue before the next policy sample, so the stale `remainingMessages` would admit
 * one more audio. Each confirmed UUID is counted once, and only until a policy sample whose read
 * began after the confirmation is installed. No extra request is made for this accounting.
 */
export class AudioConsumption {
  private samples = 0;
  private confirmed = new Map<string, number>();
  /** A policy read starts; its token identifies which confirmations it can reflect. */
  begin() { return ++this.samples; }
  confirm(clientMessageId: string) { if (!this.confirmed.has(clientMessageId)) this.confirmed.set(clientMessageId, this.samples); }
  /** A policy sample read with `token` was installed. */
  reflect(token: number) { for (const [id, at] of this.confirmed) if (at < token) this.confirmed.delete(id); }
  remaining(quota: number | null) { return quota === null ? null : Math.max(0, quota - this.confirmed.size); }
  clear() { this.confirmed.clear(); }
}
