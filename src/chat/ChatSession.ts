import { attestationMessage } from '../auth/attestation';
import { ParticipantHistory, pairBlocked } from './participantHistory';
import { ApiError, object, type CounterpartAudioAccess } from '../auth/api';
import type { SessionController } from '../auth/session';
import { mergeMessages, parseChat, parseGuidance, parseExits, parseMutualExitAcknowledgement, parseMessage, chatMessageText, plainText, policy, mutualExitDeadline, str } from './contracts';
import type { Chat, Exit, Message } from './contracts';
import { messageRequest } from './messageRequest';
import { AudioConsumption, DeliveryQueue, REACTION_LIMIT, attemptOutcome, confirmsOutgoing, dispatchable, mayBeCommitted, pendingReactions, unresolvedNotice, unsentNotice, withReaction, type Delivery, type ReplyPresentation, type Reactions } from './deliveryQueue';
import { AudioPreparations, type AudioReservation } from './audioReservation';
export type FirstChatClosure = boolean | 'local-expiry';
export type { Delivery } from './deliveryQueue';
type ExitAction = 'mutual' | 'acceptance' | 'rejection' | 'timeout';
const finishedMatchStates = ['VISUAL_PHASE','VISUAL_APPROVED','CHAT_REJECTED','VISUAL_REJECTED','EXPIRED'];
interface State { exitAction: ExitAction | null; foregroundVerified: boolean; reactions: Reactions; audioAccess: CounterpartAudioAccess; decisionPending: 'approve' | 'reject' | null; guidancePending: boolean; deliveries: readonly Delivery[]; confirmationVersion: number; textConfirmationVersion: number; chat: Chat | null; messages: Message[]; exits: Exit[]; transientReadFailure: boolean; connectionError: string; recovering: boolean; retrying: boolean; busy: boolean; error: string; blocked: boolean; offset: number; historyLimited: boolean }
const deliveryText = (reply: ReplyPresentation | null) => reply ? { type: reply.type, targetId: reply.targetId } : null;
/**
 * One First Chat lifetime. Lifecycle writes own `writing`; message delivery and HEART reactions are
 * separate lanes that never suspend reads or the composer. Message POSTs are serialized in admission order.
 */
export class ChatSession {
  private network: 'online' | 'offline' | 'reconnecting' = 'online';
  offline = () => {
    this.network = 'offline';
    // Undispatched intents wait for an explicit retry; reconnecting never uploads them by itself.
    if (this.queue.list.length) this.offlineHold = true;
    if (this.read) {
      this.read.abort();
      this.read = null;
      this.serial++;
    }
    this.install({
      blocked: true, recovering: false,
      transientReadFailure: !this.state.blocked || this.state.transientReadFailure,
      connectionError: 'Sin conexión. Volvé a conectarte para enviar mensajes.',
      busy: this.writing,
    });
    this.pump();
  };
  online = () => {
    if (this.network === 'offline') this.network = 'reconnecting';
    if (document.visibilityState === 'visible') return this.resume();
  };
  private mutationError = '';
  private state: State = { exitAction: null, foregroundVerified: false, reactions: {}, audioAccess: 'UNKNOWN', decisionPending: null, guidancePending: false, deliveries: [], confirmationVersion: 0, textConfirmationVersion: 0, chat: null, messages: [], exits: [], recovering: false, retrying: false, transientReadFailure: false, connectionError: '', busy: false, error: '', blocked: true, offset: 0, historyLimited: false };
  private readonly history: ParticipantHistory;
  private queue = new DeliveryQueue();
  /** clientMessageId of the single message POST in flight. */
  private delivering: string | null = null;
  private drain: Promise<void> | null = null;
  private offlineHold = false;
  /** An acknowledgement was installed; read authoritative lifecycle state once the queue drains. */
  private reconcileDue = false;
  private consumption = new AudioConsumption();
  private preparations = new AudioPreparations({
    queue: this.queue, revoked: () => this.revoked,
    maxFileSizeBytes: () => this.state.chat?.audioPolicy?.maxFileSizeBytes ?? null,
    changed: notice => { this.install({ deliveries: this.queue.list, ...(notice ? { error: notice } : {}) }); void this.pump(); },
  });
  get eligible() { return this.history.eligible; }
  /** Authoritative pair revocation (USER_PAIR_BLOCKED or RESTRICTED access). Reads and safety stay available. */
  private get revoked() { return this.history.access === 'RESTRICTED'; }
  private observeAccess = (access: CounterpartAudioAccess) => {
    if (access === 'RESTRICTED') { this.hideContactRange(); this.withdrawSong(); }
    this.history.observe(access, messages => this.install({ messages, audioAccess: this.history.access,
      reactions: access === 'RESTRICTED' ? {} : this.state.reactions }));
    if (this.revoked) this.retireRevoked();
  };
  private retiredUnsent = 0;
  /** Revocation stops ordinary dispatch at once: intents that cannot have reached the server are retired. */
  private retireRevoked() {
    const retired = this.queue.retireUnsent();
    if (!retired.length || this.lifetime.signal.aborted) return;
    if (!this.queue.list.length) this.offlineHold = false;
    // Counted, never retained: the notice covers every intent retired since revocation.
    this.retiredUnsent += retired.length;
    this.install({ deliveries: this.queue.list, error: unsentNotice(this.retiredUnsent) });
  }
  private listeners = new Set<() => void>();
  private lifetime = new AbortController();
  private read: AbortController | null = null;
  private serial = 0;
  private disclosureEpoch = 0;
  private postWriteRead: AbortController | null = null;
  private lastTextRefresh = 0;
  poll = () => {
    if (this.checkAbsoluteDeadline()) return;
    if (this.rules.expired && (this.writing || this.read))
      return this.verifyInactivity();
    if (Date.now() - this.lastTextRefresh >= 500)
      return this.refresh(false, true);
  };
  /** A lifecycle write (decision, guidance, exit, safety, block) is in flight. */
  private writing = false;
  private decisionStarted = 0;
  private reconcileReactions = false;
  private partner = '';
  private terminal = false;
  private terminalNotice: string | null = null;
  private timeoutAttempt: { id: string; count: number; retryAt: number; recoverable: boolean } | null = null;
  private absoluteDeadline = Infinity;
  private clockUncertainty = 0;
  private checkingInactivity = false;
  private verifiedInactivity: Pick<Chat, 'serverTime' | 'inactivityExpiresAt' | 'partner'> | null = null;

  private reconcileInactivity(chat: Chat) {
    const verified = this.verifiedInactivity;
    if (verified && Date.parse(verified.serverTime) > Date.parse(chat.serverTime))
      return { ...chat, partner: verified.partner, serverTime: verified.serverTime, inactivityExpiresAt: verified.inactivityExpiresAt };
    return chat;
  }
  constructor(private controller: SessionController, readonly matchId: string, readonly chatId: string, readonly me: string, private onTerminal: (message: string, closed: FirstChatClosure) => void) { this.history = new ParticipantHistory(me); }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.state;
  private install(patch: Partial<State>) {
    if (this.lifetime.signal.aborted) return;
    if (patch.error !== undefined) this.mutationError = patch.error;
    const connectionError = patch.connectionError ?? this.state.connectionError;
    this.state = { ...this.state, ...patch, ...(this.network !== 'online' ? { blocked: true } : {}), error: connectionError || this.mutationError };
    this.listeners.forEach(notify => notify());
  }
  start() { if (this.lifetime.signal.aborted) { this.lifetime = new AbortController(); this.read = null; this.writing = false; this.delivering = null; this.drain = null; this.serial++; } }
  /** Retires reads, writes and every private payload. In-memory intents never survive the session. */
  dispose() { this.postWriteRead?.abort(); this.postWriteRead = null; this.lastTextRefresh = 0; this.hideContactRange(); this.withdrawSong(); this.history.clear(); this.queue.clear(); this.preparations.clear(); this.consumption.clear(); this.offlineHold = false; this.reconcileDue = false; this.install({ foregroundVerified: false, reactions: {}, deliveries: [], messages: [], blocked: true, recovering: false, retrying: false }); this.lifetime.abort(); this.read?.abort(); }
  /** Drops retained partner song metadata unless the authoritative snapshot still names the same video. */
  private withdrawSong(keep?: string) {
    const chat = this.state.chat;
    if (chat?.favoriteSong && chat.favoriteSong.videoId !== keep) {
      const { favoriteSong, ...withdrawn } = chat;
      this.install({ chat: withdrawn });
    }
  }
  private hideContactRange(background = false) {
    const chat = this.state.chat;
    if (chat?.sharedContactRange) {
      const { sharedContactRange, ...concealed } = chat;
      this.install({ chat: concealed, ...(background ? { foregroundVerified: false } : {}) });
    } else if (background && this.state.foregroundVerified) this.install({ foregroundVerified: false });
  }
  private async presentDecision(signal: AbortSignal) {
    const remaining = 300 - (Date.now() - this.decisionStarted);
    if (!this.state.decisionPending || remaining <= 0 || document.visibilityState !== 'visible') return;
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); document.removeEventListener('visibilitychange', done); resolve(); };
      const timer = setTimeout(done, remaining);
      signal.addEventListener('abort', done, { once: true });
      document.addEventListener('visibilitychange', done, { once: true });
      if (signal.aborted) done();
    });
  }
  private finish(message: string, closed: FirstChatClosure = true) {
    if (this.terminal) return;
    // Intents that may have reached the server are reported as unconfirmed, never as failed or delivered.
    const outcome = unresolvedNotice(this.queue.list);
    this.terminal = true;
    this.install({ busy: false, decisionPending: null, exitAction: null, guidancePending: false, deliveries: [], reactions: {}, chat: null, exits: [] });
    this.dispose();
    const notice = this.terminalNotice ?? message;
    this.onTerminal(outcome ? `${notice} ${outcome}`.trim() : notice, closed);
  }
  private checkAbsoluteDeadline = () => {
    if (this.terminal || !this.current(this.serial)) return true;
    if (Date.now() < this.absoluteDeadline) return false;
    // Home suppresses automatic re-entry by chat ID. Only a backend result marks a match closed.
    this.finish('El plazo del chat terminó.', 'local-expiry');
    return true;
  };
  private async verifyInactivity() {
    if (this.checkingInactivity || this.terminal || !this.current(this.serial)) return;
    const serial = this.serial, signal = this.lifetime.signal;
    this.checkingInactivity = true;
    try {
      // The normal reconciliation may be waiting for a lifecycle write or a history body.
      const raw = await this.request(`/matches/${this.matchId}/chat`, signal);
      if (!this.current(serial)) return;
      const chat = parseChat(raw, this.matchId, this.chatId, this.partner);
      if (['CANCELLED','EXPIRED','ABANDONED','CLOSED','FINISHED'].includes(chat.status))
        this.finish(chat.status === 'ABANDONED' ? 'El chat se cerró por inactividad.' : 'El chat terminó.');
      else if (chat.status === 'ACTIVE') {
        const displayed = this.state.chat;
        if (displayed && Date.parse(chat.serverTime) >= Date.parse(displayed.serverTime) &&
            chat.myDecision === displayed.myDecision && chat.partnerDecision === displayed.partnerDecision) {
          this.verifiedInactivity = { serverTime: chat.serverTime, partner: chat.partner, inactivityExpiresAt: chat.inactivityExpiresAt };
          this.install({ chat: { ...displayed, partner: chat.partner, serverTime: chat.serverTime, inactivityExpiresAt: chat.inactivityExpiresAt } });
        }
      } else throw new ApiError('invalid');
    } catch (error) {
      if (this.current(serial) && !this.terminalError(error))
        this.install({ connectionError: 'No pudimos verificar el plazo de inactividad. Revisá tu conexión.' });
    } finally { this.checkingInactivity = false; }
  }
  private terminalError(error: unknown) {
    if (error instanceof ApiError && ['CHAT_EXPIRED','CHAT_ABANDONED'].includes(error.code)) {
      this.finish(error.code === 'CHAT_ABANDONED' ? 'El chat se cerró por inactividad.' : 'El chat venció.'); return true;
    }
    return false;
  }
  private async request(path: string, signal: AbortSignal, method = 'GET', body?: unknown) {
    const lifetime = this.lifetime;
    try { return await this.controller.request(path, signal, method, body); }
    catch (error) {
      if (!signal.aborted && lifetime === this.lifetime && this.owned() && pairBlocked(error)) this.observeAccess('RESTRICTED');
      throw error;
    }
  }
  private parseMessage = (v: unknown) => parseMessage(v, this.chatId, [this.me, this.partner]);
  private async messages(signal: AbortSignal, serial: number, cursor?: string): Promise<Message[]> {
    let result: Message[] = [], after = cursor;
    for (;;) {
      const raw = await this.history.page(this.controller, `/chats/${this.chatId}/messages?limit=500${after ? `&after=${encodeURIComponent(after)}` : ''}`, signal,
        () => this.current(serial) && !this.terminal && !signal.aborted, access => {
          this.observeAccess(access);
          result = this.history.scrub(result);
        });
      const rows = Array.isArray(raw) ? raw : object(raw) && Array.isArray(raw.messages) && typeof raw.hasMore === 'boolean' ? raw.messages : null;
      if (!rows) throw new ApiError('invalid');
      const parsed = rows.map(this.parseMessage);
      result = mergeMessages(result, this.history.scrub(parsed));
      if (!object(raw) || raw.hasMore !== true) return result;
      const next = parsed.at(-1)?.id;
      if (!next || next === after) throw new ApiError('invalid');
      after = next;
      signal.throwIfAborted();
    }
  }
  private readExits(raw: unknown) {
    const exits = parseExits(raw, this.chatId, [this.me, this.partner]);
    const pending = this.rules.pending;
    if (exits.some(exit => (exit.type === 'MUTUAL_CANCEL' && ['ACCEPTED', 'REJECTED', 'TIMED_OUT'].includes(exit.status)) ||
        (['UNILATERAL_CANCEL','SAFETY_REPORT'].includes(exit.type) && exit.status === 'ACCEPTED')))
      this.finish('La conversación se cerró.');
    else if (pending && !exits.some(exit => exit.id === pending.id)) throw new ApiError('invalid');
    return exits;
  }
  /** Retain per-target reaction errors only while that target can still be hearted. */
  private settledReactions(messages: Message[]) {
    const eligible = this.history.eligible;
    let reactions = this.state.reactions;
    for (const [id, value] of Object.entries(reactions))
      if (value === 'error' && (!eligible.has(id) || messages.some(m => m.id === id && m.reactionType))) reactions = withReaction(reactions, id, null);
    return reactions;
  }
  private async load(signal: AbortSignal, serial: number, full = false) {
    const epoch = this.disclosureEpoch;
    const chatPath = `/matches/${this.matchId}/chat`;
    const exitsPath = `/chats/${this.chatId}/exit-requests`;
    const match = await this.request(`/matches/${this.matchId}`, signal);
    if (!object(match) || match.id !== this.matchId || (match.userAId !== this.me && match.userBId !== this.me)) throw new ApiError('invalid');
    if (!this.current(serial)) return;
    const partner = str(match.userAId === this.me ? match.userBId : match.userAId);
    // The counterpart of one live chat never changes; a different participant is not this chat.
    if (this.partner && partner !== this.partner) throw new ApiError('invalid');
    this.partner = partner;
    if (match.state !== 'CHAT_ACTIVE' && !finishedMatchStates.includes(str(match.state))) throw new ApiError('invalid');
    if (match.state !== 'CHAT_ACTIVE') { this.hideContactRange(); await this.presentDecision(signal); if (this.current(serial)) this.finish(this.state.decisionPending && match.state !== 'EXPIRED' ? '' : 'El chat terminó.'); return; }
    const snapshotStarted = Date.now(), policySample = this.consumption.begin();
    const raw = await this.request(chatPath, signal);
    if (!this.current(serial)) return;
    const received = Date.now();
    const chat = parseChat(raw, this.matchId, this.chatId, this.partner);
    if (chat.status !== 'ACTIVE' && !['CANCELLED','EXPIRED','ABANDONED','CLOSED','FINISHED'].includes(chat.status)) throw new ApiError('invalid');
    if (chat.status !== 'ACTIVE') { if (this.current(serial)) this.finish(chat.status === 'ABANDONED' ? 'El chat se cerró por inactividad.' : 'El chat terminó. Actualizamos Inicio.'); return; }
    if (this.state.chat?.sharedContactRange !== chat.sharedContactRange) this.hideContactRange();
    // An omitted or replaced song is withdrawn now, not after the slower message and exit reads.
    this.withdrawSong(chat.favoriteSong?.videoId);
    const cursor = full ? undefined : this.history.cursor(this.reconcileReactions);
    this.reconcileReactions = !this.reconcileReactions;
    const offset = Date.parse(chat.serverTime) - (snapshotStarted + received) / 2;
    this.clockUncertainty = Math.max(0, received - snapshotStarted) / 2 + 1;
    this.absoluteDeadline = Date.parse(chat.timeoutAt) - offset;
    if (this.checkAbsoluteDeadline()) return;
    if (chat.myDecision !== 'PENDING') {
      await this.presentDecision(signal);
      if (this.current(serial)) this.finish('', false);
      return;
    }
    const [messages, exits] = await Promise.all([
      this.messages(signal, serial, cursor), this.request(exitsPath, signal).then(rawExits => {
        if (!this.current(serial)) return [];
        const exits = this.readExits(rawExits);
        if (exits.some(exit => exit.type === 'MUTUAL_CANCEL' && exit.status === 'PENDING'))
          this.install({ exits, offset });
        return exits;
      }),
    ]);
    if (!this.current(serial)) return;
    const merged = this.history.finishRead(messages, !cursor);
    // Polling may confirm an intent before (or instead of) its acknowledgement: confirm by identity only.
    const confirmed = this.queue.confirmFrom(merged, this.me);
    for (const item of confirmed) if (item.kind === 'audio') this.consumption.confirm(item.clientMessageId);
    this.consumption.reflect(policySample);
    const foregroundVerified = epoch === this.disclosureEpoch && document.visibilityState === 'visible';
    // An older or background read may retain an existing range, but cannot grant a new one.
    if (this.history.access === 'RESTRICTED' || (!foregroundVerified && chat.sharedContactRange !== this.state.chat?.sharedContactRange)) delete chat.sharedContactRange;
    // Likewise for the disclosed song: such a read may keep or withdraw it, never grant or replace it.
    if (this.history.access === 'RESTRICTED' || (!foregroundVerified && chat.favoriteSong?.videoId !== this.state.chat?.favoriteSong?.videoId)) delete chat.favoriteSong;
    this.install({ foregroundVerified, chat: this.reconcileInactivity(chat), messages: merged, exits, offset, blocked: false,
      reactions: this.settledReactions(merged), deliveries: this.queue.list,
      ...(confirmed.length ? { confirmationVersion: this.state.confirmationVersion + confirmed.length, textConfirmationVersion: this.state.textConfirmationVersion + confirmed.filter(item => item.kind === 'text').length } : {}),
      historyLimited: this.state.historyLimited || (!cursor && messages.length >= 500) });
  }
  private current(serial: number) {
    return this.owned() && serial === this.serial;
  }
  /** Same account, same live lifetime. Delivery and reaction lanes do not participate in read serials. */
  private owned() {
    const owner = this.controller.getSnapshot();
    return owner.phase === 'ready' && owner.account?.id === this.me && !this.lifetime.signal.aborted;
  }
  renewAudio = async (id: string) => {
    const epoch = this.disclosureEpoch;
    const { signal } = this.lifetime;
    const status = this.state.chat?.status;
    const current = () => epoch === this.disclosureEpoch && !signal.aborted && this.current(this.serial) && !this.terminal &&
      this.state.chat?.status === status && Date.now() < this.absoluteDeadline;
    return this.history.renew(this.controller, this.chatId, id, signal, current, this.observeAccess,
      messages => this.install({ messages }));
  };
  concealContacts = () => {
    this.disclosureEpoch++;
    this.hideContactRange(true);
    this.withdrawSong();
  };
  invalidateForeground = () => {
    this.disclosureEpoch++;
    if (this.state.foregroundVerified) this.install({ foregroundVerified: false });
  };
  resume = () => {
    this.invalidateForeground();
    if (this.checkAbsoluteDeadline()) return;
    if (this.terminal || this.writing || !this.current(this.serial)) return;
    // A foreground snapshot supersedes an older read, never an uncertain lifecycle write.
    this.read?.abort(); this.read = null;
    return this.refresh(false, true);
  };
  refresh = async (full = false, silent = false, recovering = false) => {
    if (this.network === 'offline') return;
    if (this.terminal || this.writing || this.read || !this.current(this.serial)) return;
    const read = new AbortController(); this.read = read;
    const signal = AbortSignal.any([read.signal, this.lifetime.signal]), serial = ++this.serial;
    // Bound the first snapshot even when a token provider ignores AbortSignal.
    const initial = !this.state.chat;
    const deadline = initial ? setTimeout(() => {
      if (!this.current(serial) || this.read !== read) return;
      read.abort(); this.read = null; this.serial++;
      this.install({ busy: false, recovering: false, blocked: true, connectionError: 'La conversación está tardando en responder. Usá Reintentar.' });
    }, 30000) : undefined;
    read.signal.addEventListener('abort', () => clearTimeout(deadline), { once: true });
    this.install({ recovering, busy: !this.state.chat });
    let loaded = false;
    try {
      await this.load(signal, serial, full || this.state.blocked);
      if (this.current(serial)) {
        loaded = true;
        const reconnected = this.network === 'reconnecting';
        this.network = 'online';
        this.install({ ...(reconnected ? { blocked: false } : {}), transientReadFailure: false, connectionError: '', ...(!silent || !this.mutationError ? { error: '' } : {}) });
      }
    }
    catch (error) {
      if (this.current(serial) && !signal.aborted && !this.terminalError(error)) {
        this.hideContactRange();
        const transientReadFailure = error instanceof ApiError && (error.kind === 'network' || error.kind === 'attestation' || error.status >= 500 || error.status === 429 || error.status === 408);
        this.install({ blocked: true, transientReadFailure, connectionError: error instanceof ApiError && error.attestation ? attestationMessage(error.attestation) : 'No pudimos actualizar el chat. Revisá tu conexión y usá Reintentar.' });
      }
    }
    finally { clearTimeout(deadline); if (this.current(serial)) { this.read = null; this.install({ recovering: false, busy: false }); } }
    // A verified snapshot can resume queued delivery; it never retries a failed or uncertain intent.
    if (loaded) await this.pump();
  };
  private get acknowledgedExitRead() {
    return this.postWriteRead !== null && this.state.exitAction === 'mutual';
  }
  /** Lifecycle writes only. Message intents and reactions use their own lanes. */
  private async write(path: string, method: string, body: unknown, exitAction: ExitAction | null = null) {
    if (this.checkAbsoluteDeadline() || (this.writing && !(exitAction === 'timeout' && this.acknowledgedExitRead)) || !this.current(this.serial)) return;
    this.postWriteRead?.abort();
    this.postWriteRead = null;
    this.writing = true; this.read?.abort(); this.read = null;
    const serial = ++this.serial, signal = this.lifetime.signal;
    const reconciliation = new AbortController();
    let accepted = false;
    this.decisionStarted = Date.now();
    this.install({ exitAction, recovering: false, transientReadFailure: false, connectionError: '', busy: true, decisionPending: path.endsWith('/chat-decision') && object(body) ? body.decision==='APPROVED'?'approve':body.decision==='REJECTED'?'reject':null : null, guidancePending: path.endsWith('/guidance/next-request'), error: '' });
    try {
      const result = await this.request(path, signal, method, body);
      if (!this.current(serial)) return;
      if (exitAction === 'mutual') {
        const latestCreation = Math.min(Date.now() + this.state.offset + this.clockUncertainty,
          this.absoluteDeadline + this.state.offset);
        const exit = parseMutualExitAcknowledgement(result, this.chatId, this.me, this.partner, latestCreation);
        if (this.state.exits.some(previous => previous.id === exit.id)) throw new ApiError('invalid');
        this.install({ exits: [...this.state.exits, exit] });
      } else if (exitAction) {
        if (!object(result) || !object(result.chat) || result.chat.status !== 'CANCELLED' ||
            result.chat.id !== this.chatId || result.chat.matchId !== this.matchId || result.chat.chatType !== 'FIRST_CHAT') throw new ApiError('invalid');
        const [resolved] = parseExits([result.exitRequest], this.chatId, [this.me, this.partner]);
        const pending = this.rules.pending;
        const expected = { acceptance: 'ACCEPTED', rejection: 'REJECTED', timeout: 'TIMED_OUT' };
        if (pending && resolved?.id === pending.id && resolved.type === pending.type &&
            resolved.requesterUserId === pending.requesterUserId && resolved.status === expected[exitAction]) {
          this.finish('La conversación se cerró.');
          return;
        }
        throw new ApiError('invalid');
      }
      accepted = true;
      if (path.endsWith('/block') || path.endsWith('/safety-cancellations') && object(body) && body.blockUser === true) this.observeAccess('RESTRICTED');
      if (path.endsWith('/guidance/next-request') && this.state.chat) this.install({ chat: { ...this.state.chat, guidance: parseGuidance(result) } });
      if (path.endsWith('/safety-cancellations')) this.terminalNotice = 'Recibimos tu reporte y cerramos el chat por seguridad. Será revisado.';
      if (path.endsWith('/block')) this.terminalNotice = 'La persona quedó bloqueada. Actualizamos Inicio.';
      // The response is not used to synthesize lifecycle transitions; read authoritative state.
      this.postWriteRead = reconciliation;
      await this.load(AbortSignal.any([signal, reconciliation.signal]), serial, false);
    } catch (error) {
      if (!this.current(serial)) return;
      if (this.terminalError(error)) return;
      if (accepted) { this.hideContactRange(); this.install({ blocked: true, connectionError: 'La acción fue confirmada, pero no pudimos actualizar el chat. Usá Reintentar; no hace falta repetirla.' }); return; }
      const ambiguous = !(error instanceof ApiError) || error.status === 0 || error.status >= 500 || error.kind === 'invalid';
      const code = error instanceof ApiError ? error.code : '';
      this.install({ blocked: true, error: code === 'CHAT_APPROVAL_TOO_EARLY' || code.includes('PARTICIPATION') || code.includes('APPROVAL') ? 'Todavía no se cumplen los requisitos para aprobar. Seguí conversando y actualizá el estado.' : 'No pudimos completar la acción. Actualizá el estado antes de volver a intentar.' });
      const attempt = exitAction === 'timeout' ? this.timeoutAttempt : null;
      if (attempt) attempt.recoverable = ambiguous || code === 'CHAT_EXIT_REQUEST_NOT_AVAILABLE';
      try {
        await this.load(signal, serial, false);
        if (!this.current(serial)) return;
        if (attempt?.recoverable && attempt.count < 2 && this.rules.pending?.id === attempt.id) {
          attempt.retryAt = Date.now() + 2000;
          this.install({ error: '' });
        } else if (attempt && this.rules.pending?.id === attempt.id) {
          this.install({ error: code === 'CHAT_EXIT_REQUEST_NOT_AVAILABLE'
            ? 'La solicitud sigue pendiente. Actualizá la conexión para verificar si ya se puede cerrar.'
            : 'No pudimos confirmar el cierre. Actualizá la conexión para verificar el estado.' });
        } else if (exitAction === 'mutual' && this.rules.pending) this.install({ error: '' });
      } catch (readError) {
        if (this.current(serial)) this.terminalError(readError);
      }
    } finally {
      reconciliation.abort();
      if (this.current(serial)) { this.postWriteRead = null; this.writing = false; this.install({ busy: false, exitAction: null, decisionPending: null, guidancePending: false }); }
    }
    await this.pump();
  }
  private get rules() { return policy(this.state.chat, this.state.exits, Date.now() + this.state.offset); }
  /** Delivery is admitted only when authoritative state permits ordinary conversation right now. */
  private get conversational() {
    return !this.terminal && this.owned() && !this.state.blocked && !this.writing && !this.state.busy &&
      this.state.chat?.myDecision === 'PENDING' && this.rules.ordinary;
  }
  get canSelectReply() {
    return this.conversational && this.history.access !== 'RESTRICTED';
  }
  get canSendText() {
    return this.canSelectReply && this.queue.admits('text');
  }
  /** False when local backpressure (count, bytes or pending quota), not eligibility, refuses another intent. */
  get hasCapacity() { return this.queue.admits('text'); }
  /** Displayed audio policy, with confirmed audio the last sample may not reflect counted against the quota. */
  get audioPolicy() {
    const policy = this.state.chat?.audioPolicy ?? null, remaining = this.consumption.remaining(policy?.remainingMessages ?? null);
    return policy && remaining !== policy.remainingMessages ? { ...policy, remainingMessages: remaining } : policy;
  }
  /** Local audio backpressure (count, retained bytes, pending quota); eligibility is checked separately. */
  get audioCapacity() { return this.queue.admits('audio', 0, this.audioPolicy?.remainingMessages ?? null); }
  canAdmitAudio(bytes = 0) {
    const a = this.audioPolicy;
    return this.conversational && !this.revoked && !!a?.enabled && a.remainingMessages !== 0 && bytes <= a.maxFileSizeBytes &&
      this.queue.admits('audio', bytes, a.remainingMessages);
  }
  /** Lifecycle mutations other than safety wait for ordinary delivery to settle. */
  get deliveryActive() { return this.queue.list.some(item => item.phase !== 'failed'); }
  replyAvailable(replyTo: ReplyPresentation | null) {
    if (!replyTo) return true;
    if (replyTo.type === 'GUIDANCE_QUESTION') return this.state.chat?.guidance?.question.instanceId === replyTo.targetId;
    return this.state.messages.some(m => m.id === replyTo.targetId && m.senderId !== this.me);
  }
  /** Admit one immutable intent. Returns the delivery task, or undefined when nothing was admitted. */
  send(content: string, replyTo: ReplyPresentation | null, file: Blob | null = null, durationMillis: number | null = null) {
    if (file) {
      if (file.type !== 'audio/mp4' || !this.canAdmitAudio(file.size)) return;
    } else if (!this.canSendText || !chatMessageText(content)) return;
    if (!this.replyAvailable(replyTo)) {
      this.install({ error: 'El destino de la respuesta cambió. Quitá la respuesta o seleccioná una pregunta o mensaje vigente. Conservamos tu borrador.' }); return;
    }
    this.queue.admit({ kind: file ? 'audio' : 'text', scope: this.chatId, content: file ? null : content, file, durationMillis, replyTo: deliveryText(replyTo), quote: replyTo, phase: 'queued' });
    this.install({ deliveries: this.queue.list });
    return this.pump() ?? this.drain ?? Promise.resolve();
  }
  /** Reserve the delivery position of a direct-send recording before its bytes are prepared. */
  reserveAudio(replyTo: ReplyPresentation | null): AudioReservation | null {
    if (!this.canAdmitAudio() || !this.replyAvailable(replyTo)) return null;
    const { clientMessageId } = this.queue.admit({ kind: 'audio', scope: this.chatId, content: null, file: null, durationMillis: null, replyTo: deliveryText(replyTo), quote: replyTo, phase: 'preparing' });
    this.install({ deliveries: this.queue.list });
    const lifetime = this.lifetime;
    return this.preparations.track(clientMessageId, () => lifetime === this.lifetime && !this.terminal && this.owned());
  }
  /** Dispatch the next intent when nothing else is in flight; returns the running delivery chain. */
  private pump(): Promise<void> | undefined {
    if (this.delivering || this.terminal || !this.owned()) return;
    // A late acknowledgement or reconciliation after revocation never restarts ordinary dispatch.
    if (this.revoked) this.retireRevoked();
    if (!this.queue.list.length) {
      this.offlineHold = false;
      if (this.reconcileDue && !this.writing && this.network !== 'offline') { this.reconcileDue = false; return this.reconcile(false); }
      return;
    }
    const head = this.queue.head;
    if (this.offlineHold) {
      if (head?.phase === 'queued') {
        this.queue.update(head.clientMessageId, head.ambiguous ? { phase: 'uncertain' } : { phase: 'failed', failure: 'offline' });
        this.install({ deliveries: this.queue.list });
      }
      return;
    }
    if (this.revoked || this.network === 'offline' || this.state.blocked || this.writing || this.state.busy || !this.rules.ordinary || this.checkAbsoluteDeadline()) return;
    const next = dispatchable(this.queue);
    if (!next) {
      if (this.reconcileDue && !this.queue.list.some(item => item.phase === 'preparing' || item.phase === 'queued')) { this.reconcileDue = false; return this.reconcile(false); }
      return;
    }
    const task = this.deliver(next);
    this.drain = task;
    void task.finally(() => { if (this.drain === task) this.drain = null; });
    return task;
  }
  private async deliver(intent: Delivery): Promise<void> {
    const lifetime = this.lifetime, id = intent.clientMessageId;
    const owns = () => lifetime === this.lifetime && !lifetime.signal.aborted && !this.terminal && this.owned();
    this.delivering = id;
    this.queue.update(id, { phase: 'pending', dispatched: true });
    this.install({ deliveries: this.queue.list });
    let message: Message | null = null, failure: unknown = null;
    try {
      const { path, body } = messageRequest(this.chatId, intent);
      const raw = await this.request(path, lifetime.signal, 'POST', body);
      if (owns()) {
        message = this.parseMessage(raw);
        if (!confirmsOutgoing(message, intent, this.me)) throw new ApiError('invalid');
      }
    } catch (error) { failure = error; }
    finally { if (this.delivering === id && lifetime === this.lifetime) this.delivering = null; }
    if (!owns()) return;
    if (message && !failure) {
      // The acknowledged bubble replaces its optimistic row in the same installation.
      const confirmed = this.queue.remove(id);
      if (intent.kind === 'audio') this.consumption.confirm(id);
      this.reconcileDue = true;
      this.install({ messages: this.history.acknowledge(message), deliveries: this.queue.list, reactions: this.settledReactions(this.state.messages),
        ...(confirmed ? { confirmationVersion: this.state.confirmationVersion + 1, textConfirmationVersion: this.state.textConfirmationVersion + Number(confirmed.kind === 'text') } : {}) });
      return this.pump();
    }
    if (this.terminalError(failure)) return;
    // A poll may already have confirmed this UUID while its response was lost. An earlier unknown
    // outcome stays unconfirmed whatever this attempt's rejection says.
    const current = this.queue.find(id);
    if (current) {
      this.queue.update(id, attemptOutcome(current, failure));
      this.install({ deliveries: this.queue.list });
    }
    // Read authoritative history and lifecycle before any retry; never resend automatically.
    await this.reconcile(true);
    if (owns()) return this.pump();
  }
  /** One silent authoritative read after acknowledgements or a failed delivery. */
  private async reconcile(full: boolean) {
    if (this.writing || this.terminal || this.network === 'offline') return;
    this.read?.abort(); this.read = null;
    await this.refresh(full, true);
    if (!this.terminal && this.owned()) this.lastTextRefresh = Date.now();
  }
  /** An explicit user attempt may probe the network even while the browser reports offline. */
  private explicitAttempt() {
    if (this.network !== 'offline') return () => {};
    this.network = 'reconnecting';
    return () => {
      // Keep polls suspended when the probe confirms the browser is still offline.
      if (this.network === 'reconnecting' && navigator.onLine === false) {
        this.network = 'offline';
        this.install({ connectionError: 'Sin conexión. Volvé a conectarte para enviar mensajes.' });
      }
    };
  }
  /** Reconcile the blocking head first; resend the same UUID and payload only if history did not confirm it. */
  retry = async () => {
    const head = this.queue.head;
    if (!head || (head.phase !== 'failed' && head.phase !== 'uncertain') || !head.retryable || this.delivering || this.writing || this.state.busy || this.state.retrying || this.terminal || !this.current(this.serial)) return;
    const lifetime = this.lifetime, settle = this.explicitAttempt();
    this.install({ retrying: true });
    // Never reuse an older in-flight read as evidence for this retry.
    this.read?.abort(); this.read = null;
    try { await this.refresh(true); }
    finally { if (lifetime === this.lifetime) { this.install({ retrying: false }); settle(); } }
    const current = this.queue.head;
    if (lifetime !== this.lifetime || current?.clientMessageId !== head.clientMessageId || (current.phase !== 'failed' && current.phase !== 'uncertain') ||
        this.state.blocked || this.network === 'offline' || this.revoked || !this.rules.ordinary) return;
    this.offlineHold = false;
    this.queue.update(current.clientMessageId, { phase: 'queued', failure: null });
    this.install({ deliveries: this.queue.list });
    return this.pump();
  };
  /** Discard an intent that is known not to be delivered: failed, queued or still preparing, never one the server may hold. */
  discard = (clientMessageId: string) => {
    const item = this.queue.find(clientMessageId);
    if (!item || mayBeCommitted(item) || (item.phase !== 'failed' && item.phase !== 'queued' && item.phase !== 'preparing')) return null;
    this.queue.remove(clientMessageId);
    this.install({ deliveries: this.queue.list });
    void this.pump();
    return item;
  };
  /** Return a definitively failed text for editing. A changed payload always gets a new UUID. */
  editFailed = (clientMessageId: string) => {
    const item = this.queue.find(clientMessageId);
    if (!item || item.phase !== 'failed' || item.ambiguous || item.kind !== 'text') return null;
    return this.discard(clientMessageId)?.content ?? null;
  };
  checkExitTimeout = () => {
    if (this.checkAbsoluteDeadline()) return;
    const pending = this.rules.pending;
    if (!pending || this.rules.expired || !this.state.foregroundVerified || this.state.blocked ||
        ((this.state.busy || this.writing) && !this.acknowledgedExitRead)) return;
    if (Date.now() + this.state.offset < mutualExitDeadline(pending)) return;
    const previous = this.timeoutAttempt?.id === pending.id ? this.timeoutAttempt : null;
    if (previous && Date.now() < previous.retryAt) return;
    this.timeoutAttempt = { id: pending.id, count: (previous?.count ?? 0) + 1, retryAt: Infinity, recoverable: false };
    return this.write(`/chats/${this.chatId}/exit-requests/${encodeURIComponent(pending.id)}/timeout`, 'POST', undefined, 'timeout');
  };
  recover = async () => {
    if (this.writing || this.state.recovering || this.state.retrying) return;
    const settle = this.explicitAttempt();
    this.read?.abort(); this.read = null;
    const attempt = this.timeoutAttempt;
    const task = this.refresh(true, false, true), serial = this.serial;
    await task;
    settle();
    if (attempt && this.timeoutAttempt === attempt && this.current(serial) && !this.state.blocked && this.rules.pending?.id === attempt.id) {
      if (attempt.recoverable) this.timeoutAttempt = null;
      else this.install({ error: 'El servidor no permitió cerrar la conversación. Podés volver a consultar el estado.' });
    }
  };
  action = (kind: 'approve' | 'reject' | 'guidance' | 'mutual' | 'safety' | 'block' | 'acceptance' | 'rejection', body?: unknown, requestId?: string) => {
    if (this.writing || this.state.busy || this.state.blocked) return;
    const p = this.rules;
    // Settle ordinary delivery before a different lifecycle write; safety and exit responses remain available.
    if (this.deliveryActive && !['safety','block','acceptance','rejection'].includes(kind)) return;
    if ((kind === 'approve' || kind === 'reject') && !p.decide) return;
    if ((kind === 'guidance' || kind === 'mutual') && !p.ordinary) return;
    if ((kind === 'safety' || kind === 'block') && !p.safety) return;
    if (kind === 'safety' && (!object(body) || typeof body.reason !== 'string' || !['INAPPROPRIATE_BEHAVIOR','HARASSMENT','CHILD_SAFETY_CONCERN','OTHER'].includes(body.reason) || typeof body.details !== 'string' || !plainText(body.details) || typeof body.blockUser !== 'boolean')) return;
    if (kind === 'guidance' && (!this.state.chat?.guidance?.canRequestNext || this.state.chat.guidance.myNextRequested || this.state.chat.guidance.completed)) return;
    if ((kind === 'acceptance' || kind === 'rejection') && (!p.pending || p.pending.id !== requestId ||
        p.pending.responderUserId !== this.me || p.expired || Date.now() + this.state.offset >= mutualExitDeadline(p.pending))) return;
    const exitAction = kind === 'mutual' || kind === 'acceptance' || kind === 'rejection' ? kind : null;
    const path = kind === 'approve' || kind === 'reject' ? `/matches/${this.matchId}/chat-decision` : kind === 'block' ? `/matches/${this.matchId}/block` : `/chats/${this.chatId}/${kind === 'guidance' ? 'guidance/next-request' : kind === 'mutual' ? 'exit-requests' : kind === 'safety' ? 'safety-cancellations' : `exit-requests/${encodeURIComponent(requestId ?? '')}/${kind}`}`;
    return this.write(path, 'POST', kind === 'approve' || kind === 'reject' ? { decision: kind === 'approve' ? 'APPROVED' : 'REJECTED' } : kind === 'mutual' ? { reason: 'NO_LONGER_INTERESTED' } : body, exitAction);
  };
  /**
   * HEART is irreversible metadata, not conversational activity. Each target is admitted once at a
   * time; different targets are independent and never wait for message delivery.
   */
  react(id: string) {
    if (!this.rules.ordinary || this.terminal || !this.owned() || this.revoked || this.writing || this.state.busy || this.state.blocked || this.network === 'offline' ||
        !this.eligible.has(id) || this.state.reactions[id] === 'pending' || pendingReactions(this.state.reactions) >= REACTION_LIMIT) return;
    const lifetime = this.lifetime;
    const owns = () => lifetime === this.lifetime && !lifetime.signal.aborted && !this.terminal && this.owned();
    const path = `/chats/${this.chatId}/messages/${encodeURIComponent(id)}/reaction`;
    this.install({ reactions: withReaction(this.state.reactions, id, 'pending') });
    return (async () => {
      try {
        const raw = await this.request(path, lifetime.signal, 'PUT', { type: 'HEART' });
        if (!owns()) return;
        const messages = this.history.mergeReaction(path, this.parseMessage(raw));
        this.install({ messages, reactions: withReaction(this.state.reactions, id, null) });
      } catch (error) {
        if (!owns() || this.terminalError(error)) return;
        // Polling installs a committed HEART later; a failure stays local to this target.
        this.install({ reactions: this.state.reactions[id] === 'pending' ? withReaction(this.state.reactions, id, 'error') : this.state.reactions });
      }
    })();
  }
}
