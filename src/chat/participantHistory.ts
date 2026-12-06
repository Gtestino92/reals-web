import { browserUrl } from '../shared/browserUrl';
import { ApiError, object, type CounterpartAudioAccess } from '../auth/api';
import type { SessionController } from '../auth/session';
import { mergeMessages, reactable, reactionCursor, type Message } from './contracts';

export const pairBlocked = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && error.code === 'USER_PAIR_BLOCKED';

/** Keep server order and HEART boundaries after retiring a media capability. */
export class ParticipantHistory {
  private rows: Message[] = [];
  access: CounterpartAudioAccess = 'UNKNOWN';
  private recoveryPending = false;
  constructor(private me: string) {}

  private counterpartAudio(row: Message) { return row.senderId !== this.me && row.messageType === 'AUDIO'; }
  scrub(rows: Message[]) {
    return this.access === 'ALLOWED' ? rows : rows.map(row =>
      this.counterpartAudio(row) ? { ...row, audio: null, content: null } : row);
  }
  private visible() { return this.rows.filter(row => !this.counterpartAudio(row) || row.audio !== null); }
  observe(access: CounterpartAudioAccess, publish: (messages: Message[]) => void) {
    if (this.access === 'RESTRICTED') return;
    if (access === 'UNKNOWN') this.recoveryPending = true;
    if (this.access === access) return;
    this.access = access;
    this.rows = this.scrub(this.rows);
    publish(this.visible());
  }
  async page(controller: Pick<SessionController, 'request'>, path: string, signal: AbortSignal,
    current: () => boolean, observe: (access: CounterpartAudioAccess) => void) {
    let observed = false;
    const apply = (access: CounterpartAudioAccess) => {
      if (!current()) return;
      observed = true;
      observe(access);
    };
    try {
      const body = await controller.request(path, signal, 'GET', undefined, apply);
      if (!current()) throw new DOMException('Obsolete history', 'AbortError');
      if (!observed) apply('UNKNOWN');
      return body;
    } catch (error) {
      if (pairBlocked(error)) apply('RESTRICTED');
      throw error;
    }
  }
  private renewals = new Map<string, Promise<string | null>>();
  private starts: { id: string; time: number }[] = [];
  private retryAt = 0;

  async renew(controller: Pick<SessionController, 'request'>, chatId: string, id: string, signal: AbortSignal,
    ownsChat: () => boolean, observe: (access: CounterpartAudioAccess) => void, publish: (rows: Message[]) => void) {
    const pending = this.renewals;
    const current = () => pending === this.renewals && ownsChat();
    if (!current() || !this.rows.some(row => row.id === id && row.audio)) return null;
    const existing = pending.get(id);
    if (existing) return existing;
    const now = Date.now();
    this.starts = this.starts.filter(start => now - start.time < 60_000);
    if (navigator.onLine === false || now < this.retryAt || this.starts.length >= 6 || pending.size >= 2 ||
      this.starts.some(start => start.id === id && now - start.time < 5_000)) return null;
    this.starts.push({ id, time: now });
    const path = `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(id)}/audio-url`;
    const task = this.page(controller, path, signal, current, access => {
      // A single signed URL can withdraw access, but cannot reauthorize other rows.
      if (access !== 'ALLOWED') observe(access);
    }).then(raw => {
      if (!current() || !object(raw) || raw.chatId !== chatId || raw.messageId !== id) return null;
      const url = browserUrl(raw.url);
      const row = this.rows.find(message => message.id === id);
      if (!url || !row?.audio || (this.counterpartAudio(row) && this.access !== 'ALLOWED')) return null;
      const updated = { ...row, audio: { ...row.audio, url } };
      this.rows = this.rows.map(message => message === row ? updated : message);
      publish(this.visible());
      return url;
    }).catch((error: unknown) => {
      if (current() && error instanceof ApiError && error.status === 429) {
        this.retryAt = Math.max(this.retryAt, Date.now() + (error.retryAfterSeconds ?? 60) * 1000);
      }
      return null;
    }).finally(() => pending.delete(id));
    pending.set(id, task);
    return task;
  }

  /**
   * Rows known only from a write acknowledgement. A history cursor never advances past them: a
   * counterpart message committed before the acknowledged one may not have been read yet.
   */
  private acknowledged = new Set<string>();
  merge(incoming: Message[]) {
    this.rows = mergeMessages(this.rows, this.scrub(incoming));
    return this.visible();
  }
  /** Install a write acknowledgement without treating it as observed history. */
  acknowledge(message: Message) {
    if (!this.rows.some(row => row.id === message.id)) this.acknowledged.add(message.id);
    return this.merge([message]);
  }
  mergeReaction(path: string, message: Message) {
    const target = this.rows.find(row => row.id === message.id);
    if (message.reactionType !== 'HEART' || !target || !path.endsWith(`/messages/${encodeURIComponent(message.id)}/reaction`)
      || message.senderId !== target.senderId || message.messageType !== target.messageType
      || (this.counterpartAudio(target) && !target.audio)) throw new ApiError('invalid');
    return this.merge([message]);
  }
  finishRead(incoming: Message[], bounded: boolean) {
    if (bounded && this.access === 'ALLOWED') this.recoveryPending = false;
    for (const row of incoming) this.acknowledged.delete(row.id);
    return this.merge(incoming);
  }
  cursor(reactions: boolean) {
    if (this.recoveryPending && this.access === 'ALLOWED') return undefined;
    const observed = this.acknowledged.size ? this.rows.filter(row => !this.acknowledged.has(row.id)) : this.rows;
    return reactions ? reactionCursor(observed) : observed.at(-1)?.id;
  }
  get eligible() { return reactable(this.rows, this.me); }
  clear() { this.rows = []; this.renewals = new Map(); this.acknowledged = new Set(); }
}
