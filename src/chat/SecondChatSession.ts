import { ParticipantHistory, pairBlocked } from './participantHistory';
import { ApiError, object, type CounterpartAudioAccess } from '../auth/api';
import type { SessionController } from '../auth/session';
import { mergeMessages, parseMessage, chatMessageText, plainText, str, type Message, type Reply } from './contracts';
import { confirmsOutgoing, messageRequest, type Outgoing } from './messageRequest';
import { parseSecondStatus, secondPolicy, type SecondStatus } from './secondContracts';
/** Memory-only capability created by a successful explicit navigation; never persisted in history. */
export class SecondChatEntryIntent {
  private consumed = false;
  private readonly owner;
  constructor(private controller: SessionController, private connectionId: string, private matchId: string) {
    const snapshot = controller.getSnapshot();
    this.owner = { id: snapshot.account?.id, version: snapshot.authContextVersion };
  }
  consume(controller: unknown, connectionId: string, matchId: string, me: string) {
    const current = this.controller.getSnapshot();
    if (this.consumed || controller !== this.controller || connectionId !== this.connectionId || matchId !== this.matchId || current.phase !== 'ready' || current.account?.id !== me || current.account?.id !== this.owner.id || current.authContextVersion !== this.owner.version) return false;
    this.consumed = true;
    return true;
  }
}
/** Validated terminal evidence a retiring live Second Chat hands to Home. Never inferred from a local deadline. */
export interface SecondChatTerminal { connectionId: string; matchId: string; chatId: string; account: string }
export const MUTUAL_COMPLETION_NOTICE = 'Finalizaron el chat de com\u00fan acuerdo.';
type ResolutionAction = 'no-show' | 'completion' | 'inactivity' | 'ACCEPTED' | 'REJECTED';
type ChatAction = ResolutionAction | 'safety' | 'block';
interface State { textReady: boolean; pendingReaction: string | null;
  audioAccess: CounterpartAudioAccess;
  returnHome: string | null; terminalEvidence: SecondChatTerminal | null; status: SecondStatus | null; receivedAt: number; messages: Message[]; partnerId: string; partnerName: string;
  retryBlocked: boolean; recovering: boolean; retrying: boolean; transientReadFailure: boolean; connectionError: string; busy: boolean; blocked: boolean; error: string; outgoing: Outgoing | null; confirmed: Outgoing | null; confirmationVersion: number; historyLimited: boolean;
  diagnostic: ReadDiagnostic | null;
  notice: string;
  historyReady: boolean;
  entryPending: boolean;
  pendingAction: ChatAction | 'prepare-safety' | null;
}
type ReadStage = 'match' | 'status' | 'chat' | 'messages' | 'action';
interface ReadDiagnostic { stage: ReadStage; kind: ApiError['kind'] | 'unexpected'; httpStatus: number }
// Retain only allowlisted metadata: never response bodies, URLs, IDs or exception text.
class ReadFailure extends Error {
  readonly diagnostic: ReadDiagnostic;
  constructor(stage: ReadStage, error: unknown) {
    super('second-chat-read');
    this.diagnostic = { stage, kind: error instanceof ApiError ? error.kind : 'unexpected', httpStatus: error instanceof ApiError ? error.status : 0 };
  }
}
const diagnostic = (error: unknown): ReadDiagnostic => error instanceof ReadFailure ? error.diagnostic : new ReadFailure('action',error).diagnostic;
const terminal = (status: SecondStatus | null) => !!status && ['FINISHED','ABANDONED','EXPIRED','CANCELLED','CLOSED'].includes(status.chatStatus ?? '');
function matchesLifecycle(chat: Record<string, unknown>, status: SecondStatus) {
  const sameTime = (value: unknown, expected: string | null) => expected === null
    ? value == null
    : typeof value === 'string' && Date.parse(value) === Date.parse(expected);
  return chat.id === status.chatId && chat.status === status.chatStatus &&
    sameTime(chat.timeoutAt,status.absoluteExpiresAt) && sameTime(chat.expiresAt,status.absoluteExpiresAt) &&
    sameTime(chat.endedAt,status.endedAt) && sameTime(chat.readOnlyUntil,status.readOnlyUntil) &&
    (terminal(status) || (chat.endedAt == null && chat.readOnlyUntil == null));
}
// Second Chat lifecycle conflicts for a message write: the outcome is settled by reconciliation.
const lifecycleConflictCodes = new Set(['CHAT_NOT_AVAILABLE','SECOND_CHAT_EXPIRED','SECOND_CHAT_ALREADY_RESOLVED','SECOND_CHAT_CONVERSATION_ALREADY_RESOLVED']);
const audioConflictCodes = new Set(['CHAT_AUDIO_FEATURE_DISABLED','CHAT_AUDIO_GUIDANCE_REQUIRED','CHAT_AUDIO_GUIDANCE_NOT_AVAILABLE','CHAT_AUDIO_LIMIT_REACHED','CHAT_AUDIO_WAITING_FOR_BOTH','CHAT_AUDIO_NOT_AVAILABLE_YET','CHAT_NOT_AVAILABLE','SECOND_CHAT_EXPIRED','SECOND_CHAT_ALREADY_RESOLVED','SECOND_CHAT_CONVERSATION_ALREADY_RESOLVED','SECOND_CHAT_JOIN_REQUIRED','CHAT_MUTUAL_CANCELLATION_PENDING']);
/** Owns one connection and one authenticated lifetime. Only a confirmed text send may yield its complementary history read. */
export class SecondChatSession {
  private network: 'online' | 'offline' | 'reconnecting' = 'online';
  offline = () => {
    this.network = 'offline';
    if (this.read) {
      this.read.abort();
      this.read = null;
      this.readTask = null;
      this.generation++;
    }
    this.install({
      blocked: true, textReady: false, recovering: false,
      transientReadFailure: !this.state.blocked || this.state.transientReadFailure,
      connectionError: 'Sin conexión. Volvé a conectarte para enviar mensajes.',
    });
  };
  online = () => {
    this.invalidateForeground();
    if (this.network === 'offline') this.network = 'reconnecting';
    if (document.visibilityState === 'visible') return this.resume();
  };
  private mutationError = '';
  private state: State = { recovering: false, retrying: false, transientReadFailure: false, connectionError: '', textReady: false, pendingReaction: null, audioAccess: 'UNKNOWN', returnHome: null, terminalEvidence: null, status: null, receivedAt: 0, messages: [], partnerId: '', partnerName: '', retryBlocked: false, busy: false, blocked: true, error: '', diagnostic: null, notice: '', outgoing: null, confirmed: null, confirmationVersion: 0, historyLimited: false, historyReady: false, entryPending: false, pendingAction: null };
  private readonly history: ParticipantHistory;
  get eligible() { return this.history.eligible; }
  private observeAccess = (access: CounterpartAudioAccess) =>
    this.history.observe(access, messages => this.install({ messages, audioAccess: this.history.access,
      pendingReaction: access === 'RESTRICTED' ? null : this.state.pendingReaction }));
  private listeners = new Set<() => void>();
  private lifetime = new AbortController();
  private read: AbortController | null = null;
  private readTask: Promise<void> | null = null;
  private generation = 0;
  private postWriteRead: AbortController | null = null;
  private interruptedCursor: { cursor: string | undefined } | null = null;
  private foregroundEpoch = 0;
  invalidateForeground = () => { this.foregroundEpoch++; if (this.state.textReady) this.install({ textReady: false }); };
  private lastTextRefresh = 0;
  poll = () => {
    if (Date.now() - this.lastTextRefresh >= 500) return this.refresh(false,true);
  };
  private writing = false;
  private entering = false;
  private alternate = false;
  private retired = false;
  private expiryPending = false;
  private readonly homePartnerName: string;
  private audioLifecycleConflict = false;
  private attendanceUncertain = false;
  private identityCurrent() { const s = this.controller.getSnapshot?.(); return !s || s.phase === 'ready' && s.account?.id === this.me; }
  constructor(private controller: Pick<SessionController,'request'> & Partial<Pick<SessionController,'getSnapshot' | 'sessionSignal'>>, readonly connectionId: string, readonly matchId: string, readonly me: string, partnerName?: string | null) { this.history = new ParticipantHistory(me); this.homePartnerName = partnerName?.trim() ?? ''; this.state = { ...this.state, partnerName: this.homePartnerName }; }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getSnapshot = () => this.state;
  private install(patch: Partial<State>) {
    if (this.lifetime.signal.aborted) return;
    if (patch.error !== undefined) this.mutationError = patch.error;
    const connectionError = patch.connectionError ?? this.state.connectionError;
    this.state = { ...this.state, ...patch, ...(this.network !== 'online' ? { blocked: true, textReady: false } : {}), error: connectionError || this.mutationError };
    this.listeners.forEach(notify => notify());
  }
  start() { if (this.retired || !this.identityCurrent()) return; if (this.lifetime.signal.aborted) { this.lifetime = new AbortController(); this.generation++; this.read = null; this.writing = false; this.entering = false; this.install({ partnerName: this.homePartnerName }); } }
  dispose() { this.safetyOpening++; this.postWriteRead?.abort(); this.postWriteRead = null; this.interruptedCursor = null; this.lastTextRefresh = 0; this.history.clear(); this.lifetime.abort(); this.read?.abort(); this.generation++; this.state = { ...this.state, recovering: false, retrying: false, textReady: false, pendingReaction: null, returnHome: null, terminalEvidence: null, status: null, partnerId: '', partnerName: '', outgoing: null, confirmed: null, messages: [], busy: false, blocked: true, historyReady: false, entryPending: false, pendingAction: null }; this.listeners.forEach(f => f()); }
  get now() { return this.state.status ? Date.parse(this.state.status.serverTime) + Math.max(0, Date.now() - this.state.receivedAt) : Date.now(); }
  get rules() {
    const status = this.state.status;
    const now = this.expiryPending && status ? Math.max(this.now,Date.parse(status.absoluteExpiresAt)) : this.now;
    return secondPolicy(status,now);
  }
  get canReturnHome() { return !this.state.busy && !this.attendanceUncertain && (this.state.status ? this.rules.canReturn : !!this.state.diagnostic && [403,404].includes(this.state.diagnostic.httpStatus)); }
  private current(g: number, signal: AbortSignal) { return this.identityCurrent() && !this.retired && g === this.generation && !signal.aborted && !this.lifetime.signal.aborted; }
  private request(path: string, signal: AbortSignal, method = 'GET', body?: unknown) { return this.controller.request(path,signal,method,body); }
  private ownChat(chat: unknown, chatId: string | null): chat is Record<string, unknown> {
    return object(chat) && chat.id === chatId && chat.matchId === this.matchId && chat.connectionId === this.connectionId && chat.chatType === 'SECOND_CHAT';
  }
  /** Status metadata with a foreign identity rejects the whole sample, before any early return can install it. */
  private parseStatus(raw: unknown, partnerId: string) {
    const status = parseSecondStatus(raw,this.connectionId,[this.me,partnerId]);
    if (status.chatMetadata && !this.ownChat(status.chatMetadata,status.chatId)) throw new ApiError('invalid');
    return status;
  }
  private async readStatus(signal: AbortSignal) {
    const raw = await this.request(`/connections/${this.connectionId}/second-chat/status`,signal);
    return { raw, receivedAt: Date.now() };
  }
  /** The chat this session has presented live (ACTIVE and joined). A deliberately opened historical chat never sets it. */
  private liveChatId: string | null = null;
  /**
   * A live chat whose own validated status sample confirms mutual completion. Contradictory
   * consolidated metadata is ambiguous and keeps the bounded reconciliation instead.
   */
  private completedLive(status: SecondStatus) {
    return !!this.liveChatId && status.chatId === this.liveChatId && status.chatStatus === 'FINISHED' &&
      status.endedReason === 'SECOND_CHAT_MUTUAL_COMPLETION' && (!status.chatMetadata || matchesLifecycle(status.chatMetadata,status));
  }
  /** Retire the live entry without a redundant history read. Never hides an unresolved delivery outcome. */
  private finishCompleted(status: SecondStatus) {
    if (this.state.outgoing || this.state.notice || !status.chatId) return false;
    this.attendanceUncertain = false;
    this.returnToHome(MUTUAL_COMPLETION_NOTICE, { connectionId: this.connectionId, matchId: this.matchId, chatId: status.chatId, account: this.me });
    return true;
  }
  /** Validated terminal evidence for Home, or null when lifecycle termination is not authoritatively known. */
  get terminalEvidence(): SecondChatTerminal | null {
    const status = this.state.status;
    // Only a self-consistent terminal sample is evidence: contradictory metadata is ambiguous, not authoritative.
    return this.state.terminalEvidence ?? (terminal(status) && status?.chatId && (!status.chatMetadata || matchesLifecycle(status.chatMetadata,status)) ? { connectionId: this.connectionId, matchId: this.matchId, chatId: status.chatId, account: this.me } : null);
  }
  private installStatus(status: SecondStatus, receivedAt: number, partnerId: string) {
    const policy = secondPolicy(status, Date.parse(status.serverTime) + Math.max(0, Date.now() - receivedAt)), readable = policy.readable;
    if (policy.active && status.chatId) this.liveChatId = status.chatId;
    const replaced = this.state.status?.chatId !== status.chatId;
    if (!readable || replaced) this.history.clear();
    this.install({ status, receivedAt, partnerId, ...(!readable || replaced ? { messages: [], historyReady: false, historyLimited: false, blocked: true } : {}) });
    return readable;
  }
  private async load(signal: AbortSignal, g: number, full = false, sent?: { allowOverlap: boolean; foregroundEpoch: number; chatId: string; cursor: string | undefined }, joinedStatus?: SecondStatus) {
    const entryRead = !!joinedStatus || (!this.state.status && !this.writing);
    let speculative: AbortController | undefined;
    let stage: ReadStage = 'match';
    try {
      let partnerId = this.state.partnerId;
      const matchRead = partnerId ? null : this.request(`/matches/${this.matchId}`,signal);
      const statusRead = joinedStatus ? null : this.readStatus(signal);
      // Both endpoints authorize their own resource. Parse status only after verifying the match participants.
      statusRead?.catch(() => {}); // Match validation can finish after a status failure.
      if (matchRead) {
        const match = await matchRead;
        if (!this.current(g,signal)) return;
        if (!object(match) || match.id !== this.matchId || (match.userAId !== this.me && match.userBId !== this.me)) throw new ApiError('invalid');
        partnerId = str(match.userAId === this.me ? match.userBId : match.userAId);
        if (partnerId === this.me) throw new ApiError('invalid');
      }
      stage = 'status';
      const sample = await statusRead;
      if (!this.current(g,signal)) return;
      let status = joinedStatus ?? this.parseStatus(sample?.raw,partnerId);
      let completed = false;
      const installReadStatus = (snapshot: SecondStatus, receivedAt: number) => {
        // The first valid sample confirming completion of the live chat retires it: no history read.
        if (this.completedLive(snapshot) && this.finishCompleted(snapshot)) { completed = true; return false; }
        this.attendanceUncertain = false;
        const readable = this.installStatus(snapshot,receivedAt,partnerId);
        if (!readable) {
          const unconfirmed = terminal(snapshot) && this.state.outgoing;
          this.install({ blocked: false, ...(unconfirmed ? { notice: 'El segundo chat terminó. No pudimos confirmar la entrega del mensaje.', error: '' } : {}) });
        }
        return readable;
      };
      if (!installReadStatus(status,sample?.receivedAt ?? this.state.receivedAt) || completed) return;
      stage = 'chat';
      // The text fast path also requires this sample's own metadata, when present, to agree with its lifecycle.
      // A disagreement takes the general path below: no overlap, bounded reconciliation before any history read.
      const sameChat = sent && sent.chatId === status.chatId && this.state.historyReady && !terminal(status) &&
        (!status.chatMetadata || matchesLifecycle(status.chatMetadata,status));
      let firstPage: Promise<unknown> | undefined;
      let pageAccess: CounterpartAudioAccess = 'UNKNOWN';
      let firstCursor: string | undefined;
      if (!sameChat) {
        // Status metadata belongs only to this sample; absent metadata keeps the independent detail read.
        const consolidated = status.chatMetadata;
        const metadata = consolidated ? null : this.request(`/chats/${status.chatId}`,signal);
        if (metadata && entryRead && this.rules.readable && this.current(g,signal)) {
          firstCursor = full ? undefined : this.history.cursor(!this.alternate);
          speculative = new AbortController();
          const pageSignal = AbortSignal.any([signal,speculative.signal]);
          const path = `/chats/${status.chatId}/messages?limit=500${firstCursor ? `&after=${encodeURIComponent(firstCursor)}` : ''}`;
          firstPage = this.history.page(this.controller,path,pageSignal,() => this.current(g,pageSignal),access => {
            pageAccess = access;
            if (access !== 'ALLOWED') this.observeAccess(access);
          });
          // Metadata may still be pending when the history endpoint withdraws access.
          void firstPage.catch(error => {
            if (this.current(g,pageSignal)) this.withdrawDeniedHistory(new ReadFailure('messages',error));
          });
        }
        const raw = consolidated ?? await metadata;
        if (!this.ownChat(raw,status.chatId)) throw new ApiError('invalid');
        if (!this.current(g,signal)) return;
        if (!matchesLifecycle(raw,status)) {
          speculative?.abort();
          firstPage = undefined;
          this.install({ blocked: true, textReady: false, historyReady: false });
          stage = 'status';
          const updated = await this.readStatus(signal);
          if (!this.current(g,signal)) return;
          status = this.parseStatus(updated.raw,partnerId);
          // Prefer the refreshed sample's own metadata. Metadata from an earlier status sample is never reused.
          const detail = status.chatMetadata ?? (consolidated ? null : raw);
          const compatible = !!detail && this.ownChat(detail,status.chatId) && matchesLifecycle(detail,status);
          if (status.chatId !== raw.id || (!compatible && !terminal(status))) throw new ApiError('invalid');
          // A later terminal result can withdraw access immediately. Readable history
          // still requires agreement with the identity and lifecycle of this detail.
          if (!installReadStatus(status,updated.receivedAt) || completed) return;
          if (!compatible) throw new ApiError('invalid');
        }
      }
      stage = 'messages';
      const terminalAudio = terminal(status) && !!(this.state.outgoing?.file || this.state.confirmed?.file);
      if (!sameChat) this.alternate = !this.alternate;
      let cursor = firstPage ? firstCursor : sameChat ? sent.cursor : full || terminalAudio ? undefined : this.history.cursor(this.alternate);
      const bounded = !cursor;
      let incoming: Message[] = [], limited = false;
      const seen = new Set<string>();
      for (let page = 0; page < 20; page++) {
        const value = page === 0 && firstPage ? await firstPage : await this.history.page(this.controller, `/chats/${status.chatId}/messages?limit=500${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`, signal, () => this.current(g,signal), access => {
          this.observeAccess(access);
          if (sameChat && sent.allowOverlap && sent.foregroundEpoch === this.foregroundEpoch) {
            this.interruptedCursor = sent;
            this.install({ textReady: access === 'ALLOWED' && this.history.access === 'ALLOWED' && this.rules.writable && document.visibilityState === 'visible' });
          }
          incoming = this.history.scrub(incoming);
        });
        if (!this.current(g,signal)) return;
        if (page === 0 && firstPage && this.rules.readable) this.observeAccess(pageAccess);
        const rows = Array.isArray(value) ? value : object(value) && Array.isArray(value.messages) && typeof value.hasMore === 'boolean' ? value.messages : null;
        if (!rows) throw new ApiError('invalid');
        const parsed = rows.map(v => parseMessage(v,status.chatId ?? '',[this.me,partnerId]));
        incoming = mergeMessages(incoming,this.history.scrub(parsed));
        if (!object(value) || !value.hasMore) {
          limited = !cursor && rows.length >= 500;
          // The initial backend list has no hasMore. Resolve a terminal audio's
          // UUID beyond that first page before deciding that it was not committed.
          if (!(terminalAudio && Array.isArray(value) && rows.length === 500)) break;
        }
        const next = parsed.at(-1)?.id;
        if (!next || next === cursor || seen.has(next)) throw new ApiError('invalid');
        seen.add(next); cursor = next; limited = true;
        if (page === 19) throw new ApiError('invalid');
      }
      if (!this.current(g,signal)) return;
      if (!this.rules.readable) { this.history.clear(); this.install({ messages: [], historyReady: false, historyLimited: false, blocked: false }); return; }
      if (sameChat) this.alternate = !this.alternate;
      const messages = this.history.finishRead(incoming, bounded), outgoing = this.state.outgoing;
      const confirmed = outgoing && messages.some(m => confirmsOutgoing(m, outgoing, this.me));
      this.install({ messages, historyReady: true, blocked: false, historyLimited: limited,
        ...(confirmed ? { error: '', notice: '', retryBlocked: false, outgoing: null, confirmed: outgoing, confirmationVersion: this.state.confirmationVersion + 1 } : {}),
        ...(terminal(status) && outgoing && !outgoing.file && !confirmed ? { error: '', notice: 'El segundo chat terminó. No pudimos confirmar la entrega del mensaje.' } : {}),
        ...(terminalAudio ? { error: '', diagnostic: null,
          notice: confirmed || this.state.confirmed?.file ? 'El segundo chat terminó. Tu audio quedó guardado en la conversación.' : limited ? 'El segundo chat terminó. No pudimos verificar todo el historial del audio pendiente.' : this.audioLifecycleConflict ? 'El segundo chat terminó y ya no admite audios. El audio pendiente no se envió.' : 'El segundo chat terminó. El audio pendiente no aparece en el historial.',
          ...(!limited || confirmed || this.state.confirmed?.file ? { outgoing: null, confirmed: null, retryBlocked: false } : {}) } : {}) });
      // Reconciled delivery (confirmed, nothing pending, no outcome notice) may now retire a completed live chat.
      if (this.completedLive(status) && this.current(g,signal)) this.finishCompleted(status);
    } catch (error) {
      if (this.current(g,signal) && pairBlocked(error)) this.observeAccess('RESTRICTED');
      throw new ReadFailure(stage,error);
    } finally { speculative?.abort(); }
  }
  refresh = async (full = false, silent = false, recovering = false): Promise<void> => {
    if (this.network === 'offline') return;
    if (this.retired || !this.identityCurrent() || this.writing || this.lifetime.signal.aborted) return;
    if (this.read) {
      // Playback renewal needs a full snapshot, not the result of an incremental poll.
      if (full && this.readTask) {
        const lifetime = this.lifetime, task = this.readTask;
        // An explicit full read (delivery retry, audio renewal) still needs its own fresh sample when the
        // older poll fails; that poll's failure has already been presented. One fresh read, never a loop.
        try { await task; } catch { /* Fall through to the requested fresh read. */ }
        if (lifetime === this.lifetime && !lifetime.signal.aborted && this.readTask !== task) return this.refresh(true,silent);
      }
      return;
    }
    const read = new AbortController(); this.read = read;
    const signal = AbortSignal.any([read.signal,this.lifetime.signal,this.controller.sessionSignal ?? this.lifetime.signal]), g = ++this.generation;
    this.install({ recovering });
    const task = this.load(signal,g,full || this.state.blocked); this.readTask = task;
    try {
      await task;
      if (this.current(g,signal)) {
        const reconnected = this.network === 'reconnecting';
        this.network = 'online';
        this.install({ ...(reconnected ? { blocked: false } : {}), transientReadFailure: false, connectionError: '', diagnostic: null, ...(!silent && !this.state.outgoing ? { error: '' } : {}) });
      }
    }
    catch (error) {
      if (this.current(g,signal) && !this.withdrawDeniedHistory(error)) {
        const failure = diagnostic(error);
        const transientReadFailure = failure.kind === 'network' || failure.httpStatus >= 500 || failure.httpStatus === 429 || failure.httpStatus === 408;
        this.install({ blocked: true, transientReadFailure, diagnostic: failure, connectionError: 'No pudimos actualizar el chat. Revisá tu conexión y usá Reintentar.' });
      }
    }
    finally { if (g === this.generation) { this.read = null; this.readTask = null; this.install({ recovering: false }); } }
  };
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
  recover = async () => {
    if (this.writing || this.entering || this.state.recovering || this.state.retrying || this.retired) return;
    const settle = this.explicitAttempt();
    this.read?.abort(); this.read = null;
    await this.refresh(true, false, true);
    settle();
  };
  renewAudio = async (id: string) => {
    const epoch = this.foregroundEpoch;
    const { signal } = this.lifetime;
    const status = this.state.status;
    if (!status?.chatId) return null;
    const current = () => epoch === this.foregroundEpoch && this.current(this.generation, signal) && this.rules.readable &&
      this.state.status?.chatId === status.chatId && this.state.status.chatStatus === status.chatStatus;
    return this.history.renew(this.controller, status.chatId, id, signal, current, this.observeAccess,
      messages => this.install({ messages }));
  };
  resume = () => { this.checkAbsoluteExpiry(); if (this.retired || this.writing || this.entering) return; this.read?.abort(); this.read = null; return this.refresh(); };
  private async write(path: string, method: string, body?: unknown, outgoing?: Outgoing, pendingAction: ChatAction | null = null, reactionId: string | null = null) {
    if ((this.writing && !(outgoing && !outgoing.file && this.state.textReady)) || this.lifetime.signal.aborted) return;
    const interrupted = this.state.textReady ? this.interruptedCursor : null;
    this.postWriteRead?.abort();
    this.postWriteRead = null;
    this.interruptedCursor = null;
    this.writing = true; this.read?.abort(); this.read = null;
    if (path.endsWith('/join')) this.attendanceUncertain = true;
    const g = ++this.generation, signal = AbortSignal.any([this.lifetime.signal,this.controller.sessionSignal ?? this.lifetime.signal]);
    this.install({ textReady: false, pendingReaction: reactionId, recovering: false, transientReadFailure: false, connectionError: '', busy: true, pendingAction, error: '', diagnostic: null, notice: '', ...(outgoing ? { confirmed: null, outgoing: { ...outgoing, phase: 'pending' } } : {}) });
    const chatId = this.state.status?.chatId;
    const sent = outgoing && !outgoing.file && this.state.historyReady && chatId
      ? { allowOverlap: !interrupted, foregroundEpoch: this.foregroundEpoch, chatId, cursor: interrupted ? interrupted.cursor : this.history.cursor(!this.alternate) } : undefined;
    let errorText = '';
    let lifecycleConflict = false, deferredPhase: Outgoing['phase'] = 'failed';
    // Present a deferred lifecycle-conflict outcome once reconciliation leaves it unconfirmed.
    const settleDeferred = () => {
      const current = this.state.outgoing;
      if (lifecycleConflict && this.current(g,signal) && current && current.clientMessageId === outgoing?.clientMessageId && current.phase === 'pending') this.install({ outgoing: { ...current, phase: deferredPhase } });
    };
    let joinedStatus: SecondStatus | undefined;
    const safety = path.endsWith('/safety-cancellations') || path.endsWith('/block');
    try {
      const result = await this.request(path,signal,method,body);
      if (!this.current(g,signal)) return;
      if (path.startsWith(`/connections/${this.connectionId}/second-chat/`)) {
        const status = this.parseStatus(result,this.state.partnerId);
        if (path.endsWith('/join') && !['ON_TIME','LATE'].includes(status.myAttendanceStatus)) throw new ApiError('invalid');
        if (path.endsWith('/join')) joinedStatus = status;
        // An unequivocal, validated acknowledgement of the live chat's completion needs no further reads.
        if (this.completedLive(status) && this.finishCompleted(status)) return;
        // Preserve confirmed attendance even if the following chat/message read fails.
        this.attendanceUncertain = false;
        this.installStatus(status, Date.now(), this.state.partnerId);
      }
      if (safety) {
        const valid = path.endsWith('/block')
          ? object(result) && typeof result.id === 'string' && result.id.length > 0 && typeof result.source === 'string' && ['MANUAL','SAFETY_REPORT','ADMIN'].includes(result.source) && typeof result.createdAt === 'string' && Number.isFinite(Date.parse(result.createdAt))
          : object(result) && object(result.chat) && result.chat.id === this.state.status?.chatId && result.chat.status === 'CANCELLED';
        if (!valid) throw new ApiError('invalid');
        const cancelledChat = !path.endsWith('/block') && object(result) && object(result.chat) && typeof result.chat.id === 'string' ? result.chat.id : null;
        this.returnToHome(path.endsWith('/block') ? 'La persona qued\u00f3 bloqueada.' : 'Recibimos tu reporte y cerramos el chat por seguridad. Ser\u00e1 revisado.',
          cancelledChat ? { connectionId: this.connectionId, matchId: this.matchId, chatId: cancelledChat, account: this.me } : null);
        return;
      }
      if (outgoing || method === 'PUT') {
        const message = parseMessage(result,this.state.status?.chatId ?? '',[this.me,this.state.partnerId]);
        if (outgoing && !confirmsOutgoing(message, outgoing, this.me)) throw new ApiError('invalid');
        this.install({ messages: outgoing ? this.history.merge([message]) : this.history.mergeReaction(path, message), ...(outgoing ? { outgoing: null, confirmed: outgoing, confirmationVersion: this.state.confirmationVersion + 1 } : {}) });
      }
    } catch (e) {
      if (!this.current(g,signal)) return;
      if (pairBlocked(e)) this.observeAccess('RESTRICTED');
      this.install({ diagnostic: diagnostic(e) });
      if (outgoing?.file) this.audioLifecycleConflict = e instanceof ApiError && e.status === 409 && audioConflictCodes.has(e.code);
      const ambiguous = !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.kind === 'invalid';
      errorText = 'No pudimos confirmar la acción. Actualizamos el estado antes de permitir otro intento.';
      deferredPhase = ambiguous ? 'uncertain' : 'failed';
      // A lifecycle conflict (the chat closed meanwhile) is settled by the reconciliation below; a momentary
      // failed/retry presentation first would contradict an outcome that may already be confirmed.
      lifecycleConflict = !!outgoing && e instanceof ApiError && e.status === 409 && lifecycleConflictCodes.has(e.code);
      if (outgoing && this.state.outgoing) this.install({ retryBlocked: e instanceof ApiError && e.code.includes('IDEMPOTENCY'), ...(lifecycleConflict ? {} : { outgoing: { ...outgoing, phase: deferredPhase } }) });
    }
    try {
      const read = new AbortController();
      this.postWriteRead = read;
      await this.load(AbortSignal.any([signal,read.signal]),g,!!outgoing,errorText ? undefined : sent,joinedStatus);
      if (outgoing && this.state.confirmed?.clientMessageId === outgoing.clientMessageId) errorText = '';
      settleDeferred();
      if (sent && !errorText && this.current(g,signal)) this.lastTextRefresh = Date.now();
      if (safety && this.current(g,signal) && ['CANCELLED','CLOSED'].includes(this.state.status?.chatStatus ?? '')) this.returnToHome('La interacci\u00f3n ya no est\u00e1 disponible. Actualizamos Inicio.');
    }
    catch (error) {
      settleDeferred();
      if (this.current(g,signal) && !this.withdrawDeniedHistory(error,safety)) this.install({ blocked: true, diagnostic: diagnostic(error), connectionError: 'No pudimos reconciliar la acción. Usá Reintentar antes de continuar.' });
    }
    finally { if (this.current(g,signal)) { this.postWriteRead = null; this.interruptedCursor = null; this.writing = false; this.install({ pendingReaction: null, textReady: false, busy: false, pendingAction: null, error: terminal(this.state.status) && this.state.notice ? '' : errorText }); } }
  }
  private withdrawDeniedHistory(error: unknown, safety = false) {
    if (!(safety || this.state.status?.chatId) || ![403,404].includes(diagnostic(error).httpStatus)) return false;
    this.returnToHome('La interacción no está accesible. Consultá Inicio para actualizar el estado.');
    return true;
  }
  private returnToHome(message: string, evidence: SecondChatTerminal | null = null) {
    this.history.clear();
    this.install({ pendingReaction: null, terminalEvidence: evidence, returnHome: this.state.outgoing ? message + ' No pudimos confirmar la entrega del mensaje.' : message, busy: false, blocked: true, messages: [], historyReady: false, entryPending: false, pendingAction: null, outgoing: null, confirmed: null });
    this.retired = true; this.read?.abort();
  }
  checkAbsoluteExpiry = () => {
    if (this.retired || !this.identityCurrent()) return;
    if (this.rules.active && this.rules.expired) this.expiryPending = true;
    const acknowledgedText = !!this.postWriteRead && !!this.state.confirmed && !this.state.confirmed.file;
    if (this.expiryPending && !this.state.outgoing && (!this.state.busy || acknowledgedText)) this.returnToHome('El segundo chat venci\u00f3.');
  };
  private safetyOpening = 0;
  private safetyRead: AbortController | null = null;
  cancelSafetyVerification() {
    if (this.state.pendingAction !== 'prepare-safety') return;
    this.safetyOpening++;
    if (this.safetyRead && this.read === this.safetyRead) {
      this.read.abort();
      this.read = null;
      this.readTask = null;
      this.generation++;
    }
    this.safetyRead = null;
    this.entering = false;
    this.install({ busy: false, pendingAction: null });
  }
  prepareSafety = async () => {
    if (this.retired || this.writing || this.entering || this.lifetime.signal.aborted || !this.identityCurrent()) return false;
    const opening = ++this.safetyOpening;
    // Reconciliation only: a safety request never retries or replaces the retained UUID.
    this.entering = true; this.install({ busy: true, pendingAction: 'prepare-safety' }); this.read?.abort(); this.read = null;
    const verification = this.refresh(true);
    this.safetyRead = this.read;
    try { await verification; }
    finally { if (opening === this.safetyOpening) { this.safetyRead = null; this.entering = false; if (!this.retired) this.install({ busy: false, pendingAction: null }); } }
    return opening === this.safetyOpening && this.allowed && this.rules.active && !this.rules.expired;
  };
  private get allowed() { return !this.retired && this.identityCurrent() && !this.entering && !this.writing && !this.state.blocked && !this.lifetime.signal.aborted; }
  openFromUserAction = (intent: SecondChatEntryIntent) => {
    if (this.retired || !this.identityCurrent() || this.lifetime.signal.aborted) return;
    if (!intent.consume(this.controller,this.connectionId,this.matchId,this.me)) return this.refresh();
    return this.enter(true);
  };
  join = () => this.enter(false);
  private async enter(initial: boolean) {
    if (this.entering || this.writing || this.retired || !this.identityCurrent() || this.lifetime.signal.aborted || (!initial && !this.allowed) || this.state.outgoing) return;
    const lifetime = this.lifetime, ownershipVersion = this.controller.getSnapshot?.().authContextVersion;
    this.entering = true; this.read?.abort(); this.read = null; this.install({ busy: true, entryPending: true });
    try {
      await this.refresh();
      if (lifetime !== this.lifetime || lifetime.signal.aborted || ownershipVersion !== this.controller.getSnapshot?.().authContextVersion) return;
      this.entering = false;
      if (this.allowed && this.rules.canJoin && this.state.status?.myAttendanceStatus === 'PENDING') await this.write(`/connections/${this.connectionId}/second-chat/join`,'POST');
    } finally {
      if (lifetime === this.lifetime && !lifetime.signal.aborted && this.identityCurrent()) { this.entering = false; if (!this.writing) this.install({ busy: false, entryPending: false }); }
    }
  }
  get canSelectReply() {
    return this.identityCurrent() && !this.retired && !this.entering && !this.lifetime.signal.aborted &&
      !this.state.blocked && !this.state.outgoing && this.history.access !== 'RESTRICTED' && this.rules.writable &&
      ((!this.writing && !this.state.busy) || this.state.textReady || !!this.state.pendingReaction);
  }
  get canSendText() {
    return this.canSelectReply && !this.state.pendingReaction;
  }
  replyAvailable(replyTo: Reply | null) {
    return !replyTo || (replyTo.type === 'MESSAGE' && this.state.messages.some(m =>
      m.id === replyTo.targetId && m.senderId !== this.me && (m.messageType === 'TEXT' || m.messageType === 'AUDIO')));
  }
  send(content: string, replyTo: Reply | null, file: Blob | null = null) {
    const a = this.state.status?.audioPolicy;
    if (file) {
      if (!this.allowed || !this.rules.writable || this.state.outgoing ||
          !a?.enabled || a.remainingMessages === 0 || file.size > a.maxFileSizeBytes || file.type !== 'audio/mp4') return;
    } else if (!this.canSendText || !chatMessageText(content)) return;
    if (!this.replyAvailable(replyTo)) return;
    return this.sendOutgoing({ content: file ? null : content, file, replyTo, clientMessageId: crypto.randomUUID(), phase: 'pending' });
  }
  private sendOutgoing(o: Outgoing) { const request = messageRequest(this.state.status?.chatId ?? '',o); return this.write(request.path,'POST',request.body,o); }
  /** Reconcile the retained payload first (also after a failed read); resend the same UUID only when still unconfirmed and writable. */
  retry = async () => {
    const outgoing = this.state.outgoing;
    if (!outgoing || this.retired || this.writing || this.entering || this.state.retryBlocked || this.state.retrying || this.lifetime.signal.aborted || !this.identityCurrent()) return;
    const lifetime = this.lifetime, settle = this.explicitAttempt();
    this.install({ retrying: true });
    try { await this.refresh(true); }
    finally { if (lifetime === this.lifetime) { this.install({ retrying: false }); settle(); } }
    if (lifetime !== this.lifetime) return;
    const current = this.state.outgoing;
    if (this.allowed && this.rules.writable && (outgoing.file || this.history.access !== 'RESTRICTED') && current?.clientMessageId === outgoing.clientMessageId) return this.sendOutgoing(outgoing);
  };
  discardFailed = () => { if (!this.writing && this.state.outgoing?.phase === 'failed') this.install({ outgoing: null, retryBlocked: false }); };
  react = (id: string) => {
    if (!this.allowed || !this.rules.writable || this.state.outgoing || !this.eligible.has(id)) return;
    return this.write(`/chats/${this.state.status?.chatId}/messages/${encodeURIComponent(id)}/reaction`,'PUT',{ type: 'HEART' }, undefined, null, id);
  };
  action = (kind: ChatAction, body?: unknown) => {
    if (!this.allowed || (this.state.outgoing && kind !== 'safety' && kind !== 'block')) return;
    const p = this.rules, s = this.state.status;
    if (!s || !p.active || p.expired) return;
    if (kind === 'no-show' && !p.noShow || kind === 'completion' && !p.completion || kind === 'inactivity' && !p.inactivity) return;
    if (['ACCEPTED','REJECTED'].includes(kind) && (!p.pending || p.pending.type !== 'MUTUAL_COMPLETION' || p.pending.responderUserId !== this.me || this.now >= Date.parse(p.pending.expiresAt))) return;
    if (kind === 'safety' && (!object(body) || !['INAPPROPRIATE_BEHAVIOR','HARASSMENT','CHILD_SAFETY_CONCERN','OTHER'].includes(str(body.reason)) || typeof body.details !== 'string' || !plainText(body.details) || typeof body.blockUser !== 'boolean')) return;
    const base = `/connections/${this.connectionId}/second-chat`;
    const path = kind === 'block' ? `/matches/${this.matchId}/block` : kind === 'safety' ? `/chats/${s.chatId}/safety-cancellations` : kind === 'no-show' ? `${base}/no-show-claims` : kind === 'completion' ? `${base}/completion-requests` : kind === 'inactivity' ? `${base}/inactivity-claims` : `${base}/completion-requests/${p.pending?.id}/decision`;
    return this.write(path,'POST',['ACCEPTED','REJECTED'].includes(kind) ? { decision: kind } : body,undefined,kind);
  };
}
