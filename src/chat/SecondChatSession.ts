import { attestationDiagnostic, attestationMessage, type AttestationDiagnostic } from '../auth/attestation';
import { ParticipantHistory, pairBlocked } from './participantHistory';
import { ApiError, object, type CounterpartAudioAccess } from '../auth/api';
import type { SessionController } from '../auth/session';
import { mergeMessages, parseMessage, chatMessageText, plainText, str, type Message } from './contracts';
import { messageRequest } from './messageRequest';
import { AudioConsumption, DeliveryQueue, REACTION_LIMIT, attemptOutcome, confirmsOutgoing, dispatchable, mayBeCommitted, pendingReactions, unresolvedNotice, unsentNotice, withReaction, type Delivery, type ReplyPresentation, type Reactions } from './deliveryQueue';
import { AudioPreparations, type AudioReservation } from './audioReservation';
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
interface State { reactions: Reactions;
  audioAccess: CounterpartAudioAccess;
  returnHome: string | null; terminalEvidence: SecondChatTerminal | null; status: SecondStatus | null; receivedAt: number; messages: Message[]; partnerId: string; partnerName: string;
  recovering: boolean; retrying: boolean; transientReadFailure: boolean; connectionError: string; busy: boolean; blocked: boolean; error: string; deliveries: readonly Delivery[]; confirmationVersion: number; textConfirmationVersion: number; historyLimited: boolean;
  diagnostic: ReadDiagnostic | null;
  notice: string;
  historyReady: boolean;
  entryPending: boolean;
  pendingAction: ChatAction | 'prepare-safety' | null;
}
type ReadStage = 'match' | 'status' | 'chat' | 'messages' | 'action';
interface ReadDiagnostic { stage: ReadStage; kind: ApiError['kind'] | 'unexpected'; httpStatus: number; attestation?: AttestationDiagnostic | undefined }
// Retain only allowlisted metadata: never response bodies, URLs, IDs or exception text.
class ReadFailure extends Error {
  readonly diagnostic: ReadDiagnostic;
  constructor(stage: ReadStage, error: unknown) {
    super('second-chat-read');
    this.diagnostic = { stage, attestation: attestationDiagnostic(error), kind: error instanceof ApiError ? error.kind : 'unexpected', httpStatus: error instanceof ApiError ? error.status : 0 };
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
const deliveryText = (reply: ReplyPresentation | null) => reply ? { type: reply.type, targetId: reply.targetId } : null;
const audioConflictCodes = new Set(['CHAT_AUDIO_FEATURE_DISABLED','CHAT_AUDIO_GUIDANCE_REQUIRED','CHAT_AUDIO_GUIDANCE_NOT_AVAILABLE','CHAT_AUDIO_LIMIT_REACHED','CHAT_AUDIO_WAITING_FOR_BOTH','CHAT_AUDIO_NOT_AVAILABLE_YET','CHAT_NOT_AVAILABLE','SECOND_CHAT_EXPIRED','SECOND_CHAT_ALREADY_RESOLVED','SECOND_CHAT_CONVERSATION_ALREADY_RESOLVED','SECOND_CHAT_JOIN_REQUIRED','CHAT_MUTUAL_CANCELLATION_PENDING']);
/**
 * Owns one connection and one authenticated lifetime. Lifecycle writes own `writing`; message intents
 * are serialized in their own lane and HEART reactions are independent per target.
 */
export class SecondChatSession {
  private network: 'online' | 'offline' | 'reconnecting' = 'online';
  offline = () => {
    this.network = 'offline';
    // Undispatched intents wait for an explicit retry; reconnecting never uploads them by itself.
    if (this.queue.list.length) this.offlineHold = true;
    if (this.read) {
      this.read.abort();
      this.read = null;
      this.readTask = null;
      this.generation++;
    }
    this.install({
      blocked: true, recovering: false,
      transientReadFailure: !this.state.blocked || this.state.transientReadFailure,
      connectionError: 'Sin conexiÃ³n. VolvÃ© a conectarte para enviar mensajes.',
    });
    void this.pump();
  };
  online = () => {
    this.invalidateForeground();
    if (this.network === 'offline') this.network = 'reconnecting';
    if (document.visibilityState === 'visible') return this.resume();
  };
  private mutationError = '';
  private state: State = { recovering: false, retrying: false, transientReadFailure: false, connectionError: '', reactions: {}, audioAccess: 'UNKNOWN', returnHome: null, terminalEvidence: null, status: null, receivedAt: 0, messages: [], partnerId: '', partnerName: '', busy: false, blocked: true, error: '', diagnostic: null, notice: '', deliveries: [], confirmationVersion: 0, textConfirmationVersion: 0, historyLimited: false, historyReady: false, entryPending: false, pendingAction: null };
  private readonly history: ParticipantHistory;
  private queue = new DeliveryQueue();
  /** clientMessageId of the single message POST in flight. */
  private delivering: string | null = null;
  private drain: Promise<void> | null = null;
  private offlineHold = false;
  /** Acknowledgements were installed; read authoritative state once the queue drains. */
  private reconcileDue: 'text' | 'audio' | null = null;
  /** Chat whose next reconciliation may reuse validated lifecycle metadata (post-acknowledgement only). */
  private fastReconcile: string | null = null;
  /** An audio ACK awaits its first authoritative post-send lifecycle sample. */
  private acknowledgedAudio: { scope: string; id: string } | null = null;
  private consumption = new AudioConsumption();
  private preparations = new AudioPreparations({
    queue: this.queue, revoked: () => this.revoked,
    maxFileSizeBytes: () => this.state.status?.audioPolicy?.maxFileSizeBytes ?? null,
    changed: notice => { this.install({ deliveries: this.queue.list, ...(notice ? { notice } : {}) }); void this.pump(); },
  });
  get eligible() { return this.history.eligible; }
  /** Authoritative pair revocation (USER_PAIR_BLOCKED or RESTRICTED access). Reads and safety stay available. */
  private get revoked() { return this.history.access === 'RESTRICTED'; }
  private observeAccess = (access: CounterpartAudioAccess) => {
    this.history.observe(access, messages => this.install({ messages, audioAccess: this.history.access,
      reactions: access === 'RESTRICTED' ? {} : this.state.reactions }));
    if (this.revoked) this.retireRevoked();
  };
  private retiredUnsent = 0;
  /** Revocation stops ordinary dispatch at once: intents that cannot have reached the server are retired. */
  private retireRevoked() {
    this.acknowledgedAudio = null;
    const retired = this.queue.retireUnsent();
    if (!retired.length || this.lifetime.signal.aborted) return;
    if (!this.queue.list.length) this.offlineHold = false;
    // Counted, never retained: the notice covers every intent retired since revocation.
    this.retiredUnsent += retired.length;
    this.install({ deliveries: this.queue.list, notice: unsentNotice(this.retiredUnsent) });
  }
  private listeners = new Set<() => void>();
  private lifetime = new AbortController();
  private read: AbortController | null = null;
  private readTask: Promise<void> | null = null;
  private generation = 0;
  private postWriteRead: AbortController | null = null;
  private foregroundEpoch = 0;
  invalidateForeground = () => { this.foregroundEpoch++; };
  private lastTextRefresh = 0;
  poll = () => {
    if (Date.now() - this.lastTextRefresh >= 500) return this.refresh(false,true);
  };
  /** A lifecycle write (join, claim, completion, decision, safety, block) is in flight. */
  private writing = false;
  private entering = false;
  private alternate = false;
  private retired = false;
  private expiryPending = false;
  private readonly homePartnerName: string;
  /** Audio intents whose latest attempt was a definitive lifecycle rejection (never one with an earlier unknown outcome). */
  private audioRejected = new Set<string>();
  private attendanceUncertain = false;
  private identityCurrent() { const s = this.controller.getSnapshot?.(); return !s || s.phase === 'ready' && s.account?.id === this.me; }
  constructor(private controller: Pick<SessionController,'request'> & Partial<Pick<SessionController,'getSnapshot' | 'sessionSignal'>>, readonly connectionId: string, readonly matchId: string, readonly me: string, partnerName?: string | null) { this.history = new ParticipantHistory(me); this.homePartnerName = partnerName?.trim() ?? ''; this.state = { ...this.state, partnerName: this.homePartnerName }; }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getSnapshot = () => this.state;
  private install(patch: Partial<State>) {
    if (this.lifetime.signal.aborted) return;
    if (patch.error !== undefined) this.mutationError = patch.error;
    const connectionError = patch.connectionError ?? this.state.connectionError;
    this.state = { ...this.state, ...patch, ...(this.network !== 'online' ? { blocked: true } : {}), error: connectionError || this.mutationError };
    this.listeners.forEach(notify => notify());
  }
  start() { if (this.retired || !this.identityCurrent()) return; if (this.lifetime.signal.aborted) { this.lifetime = new AbortController(); this.generation++; this.read = null; this.writing = false; this.entering = false; this.delivering = null; this.drain = null; this.install({ partnerName: this.homePartnerName }); } }
  /** Retires reads, writes and every private payload. In-memory intents never survive the session. */
  dispose() { this.safetyOpening++; this.postWriteRead?.abort(); this.postWriteRead = null; this.lastTextRefresh = 0; this.history.clear(); this.queue.clear(); this.audioRejected.clear(); this.preparations.clear(); this.consumption.clear(); this.offlineHold = false; this.reconcileDue = null; this.fastReconcile = null; this.acknowledgedAudio = null; this.lifetime.abort(); this.read?.abort(); this.generation++; this.state = { ...this.state, recovering: false, retrying: false, reactions: {}, returnHome: null, terminalEvidence: null, status: null, partnerId: '', partnerName: '', deliveries: [], messages: [], busy: false, blocked: true, historyReady: false, entryPending: false, pendingAction: null }; this.listeners.forEach(f => f()); }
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
    const policySample = this.consumption.begin();
    const raw = await this.request(`/connections/${this.connectionId}/second-chat/status`,signal);
    return { raw, receivedAt: Date.now(), policySample };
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
  /** An intent whose request may have reached the server and is not yet confirmed. */
  private get unconfirmedDispatch() { return this.queue.list.some(item => item.phase === 'pending' || item.phase === 'uncertain'); }
  /**
   * Retire the live entry. Local delivery uncertainty never blocks the authoritative completion: the
   * caller reconciles history once when an intent may have reached the server, and the outcome travels
   * with the Home notice.
   */
  private finishCompleted(status: SecondStatus) {
    if (!status.chatId) return false;
    this.attendanceUncertain = false;
    this.returnToHome(MUTUAL_COMPLETION_NOTICE, { connectionId: this.connectionId, matchId: this.matchId, chatId: status.chatId, account: this.me });
    return true;
  }
  /** Delivery outcome for a terminal sample: confirmed audio is reported as saved; unresolved intents are never reported as delivered. */
  private terminalOutcome(remaining: readonly Delivery[], confirmedAudio: boolean, limited: boolean) {
    const audio = remaining.filter(item => item.kind === 'audio'), text = remaining.filter(item => item.kind === 'text');
    const audioInvolved = audio.length > 0 || confirmedAudio;
    // Per-intent evidence: an audio is unsent only when its own latest attempt was definitively rejected
    // or it can never have reached the server. An earlier unknown outcome is never erased by a later rejection.
    const rejected = (item: Delivery) => !item.ambiguous && this.audioRejected.has(item.clientMessageId);
    const unconfirmed = audio.filter(item => !rejected(item) && mayBeCommitted(item)).length;
    const conflict = audio.some(rejected) && !limited;
    const parts = [conflict ? 'El segundo chat termin\u00f3 y ya no admite audios.' : 'El segundo chat termin\u00f3.'];
    if (audioInvolved) parts.push(!audio.length ? 'Tu audio qued\u00f3 guardado en la conversaci\u00f3n.'
      : limited ? 'No pudimos verificar todo el historial del audio pendiente.'
      : !unconfirmed ? 'El audio pendiente no se envi\u00f3.'
      : unconfirmed === audio.length ? 'El audio pendiente no aparece en el historial.'
      : 'El audio pendiente no aparece en el historial. El otro audio pendiente no se envi\u00f3.');
    const textOutcome = unresolvedNotice(text);
    if (textOutcome) parts.push(textOutcome);
    return parts.length > 1 ? parts.join(' ') : '';
  }
  /** Validated terminal evidence for Home, or null when lifecycle termination is not authoritatively known. */
  get terminalEvidence(): SecondChatTerminal | null {
    const status = this.state.status;
    // Only a self-consistent terminal sample is evidence: contradictory metadata is ambiguous, not authoritative.
    return this.state.terminalEvidence ?? (terminal(status) && status?.chatId && (!status.chatMetadata || matchesLifecycle(status.chatMetadata,status)) ? { connectionId: this.connectionId, matchId: this.matchId, chatId: status.chatId, account: this.me } : null);
  }
  private installStatus(status: SecondStatus, receivedAt: number, partnerId: string, policySample?: number) {
    const policy = secondPolicy(status, Date.parse(status.serverTime) + Math.max(0, Date.now() - receivedAt)), readable = policy.readable;
    if (policySample !== undefined) this.consumption.reflect(policySample);
    if (policy.active && status.chatId) this.liveChatId = status.chatId;
    const replaced = this.state.status?.chatId !== status.chatId;
    if (!readable || replaced) this.history.clear();
    this.install({ status, receivedAt, partnerId, ...(!readable || replaced ? { messages: [], historyReady: false, historyLimited: false, blocked: true } : {}) });
    return readable;
  }
  private async load(signal: AbortSignal, g: number, full = false, reconciling: string | null = null, joinedStatus?: SecondStatus) {
    const priorAck = this.acknowledgedAudio;
    const entryRead = !!joinedStatus || (!this.state.status && !this.writing);
    let speculative: AbortController | undefined;
    let stage: ReadStage = 'match';
    /** Authoritative completion of the live chat observed while an intent may have reached the server. */
    let completing = null as SecondStatus | null;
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
      const installReadStatus = (snapshot: SecondStatus, receivedAt: number, policySample?: number) => {
        // The first valid sample confirming completion of the live chat retires it. Only an intent that
        // may have reached the server earns one history read first; it never delays the return otherwise.
        if (this.completedLive(snapshot)) {
          if (!this.unconfirmedDispatch && this.finishCompleted(snapshot)) { completed = true; return false; }
          completing = snapshot;
        }
        if (!terminal(snapshot) && this.acknowledgedAudio === priorAck) this.acknowledgedAudio = null;
        this.attendanceUncertain = false;
        const readable = this.installStatus(snapshot,receivedAt,partnerId,policySample);
        if (!readable) {
          if (completing && this.finishCompleted(completing)) { completed = true; return false; }
          // History is unreadable, so nothing can confirm these intents any more. They stay visible until
          // the user explicitly leaves; the view warns and carries the outcome to Home.
          const outcome = terminal(snapshot) ? unresolvedNotice(this.queue.list) : '';
          this.install({ blocked: false, ...(outcome ? { notice: `El segundo chat terminÃ³. ${outcome}`, error: '' } : {}) });
        }
        return readable;
      };
      if (!installReadStatus(status,sample?.receivedAt ?? this.state.receivedAt,sample?.policySample) || completed) return;
      stage = 'chat';
      // A post-acknowledgement reconciliation may reuse validated metadata only when this sample's own
      // metadata, when present, agrees with its lifecycle. Otherwise take the general path below.
      const sameChat = reconciling === status.chatId && this.state.historyReady && !terminal(status) &&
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
          this.install({ blocked: true, historyReady: false });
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
          if (!installReadStatus(status,updated.receivedAt,updated.policySample) || completed) return;
          if (!compatible) throw new ApiError('invalid');
        }
      }
      stage = 'messages';
      const audioPending = this.queue.list.some(item => item.kind === 'audio');
      const terminalAudio = terminal(status) && (audioPending || (!!this.acknowledgedAudio && this.acknowledgedAudio.scope === status.chatId));
      this.alternate = !this.alternate;
      // A reconciliation that could not take the fast path reads full history, never an incremental page.
      let cursor = firstPage ? firstCursor : full || terminalAudio || (completing && audioPending) || (!!reconciling && !sameChat) ? undefined : this.history.cursor(this.alternate);
      const bounded = !cursor;
      let incoming: Message[] = [], limited = false;
      const seen = new Set<string>();
      for (let page = 0; page < 20; page++) {
        const value = page === 0 && firstPage ? await firstPage : await this.history.page(this.controller, `/chats/${status.chatId}/messages?limit=500${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`, signal, () => this.current(g,signal), access => {
          this.observeAccess(access);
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
      const messages = this.history.finishRead(incoming, bounded);
      // Polling may confirm an intent before (or instead of) its acknowledgement: confirm by identity only.
      const confirmed = this.queue.confirmFrom(messages, this.me);
      for (const item of confirmed) if (item.kind === 'audio') this.consumption.confirm(item.clientMessageId);
      const versions = confirmed.length ? { confirmationVersion: this.state.confirmationVersion + confirmed.length, textConfirmationVersion: this.state.textConfirmationVersion + confirmed.filter(item => item.kind === 'text').length } : {};
      if (completing) {
        this.install({ messages, deliveries: this.queue.list, ...versions });
        this.finishCompleted(completing);
        return;
      }
      let outcome = '';
      if (terminal(status) && (this.queue.list.length || terminalAudio)) {
        const remaining = this.queue.list;
        const confirmedAudio = confirmed.some(item => item.kind === 'audio') || ((!!this.acknowledgedAudio && this.acknowledgedAudio.scope === status.chatId) && !remaining.some(item => item.kind === 'audio'));
        outcome = this.terminalOutcome(remaining, confirmedAudio, limited);
        // A limited read keeps a dispatched audio unresolved for an explicit full verification.
        if (!(limited && remaining.some(item => item.kind === 'audio' && item.dispatched))) { this.queue.clear(); this.audioRejected.clear(); this.acknowledgedAudio = null; }
      }
      this.install({ messages, historyReady: true, blocked: false, historyLimited: limited, deliveries: this.queue.list,
        reactions: this.settledReactions(messages), ...versions,
        ...(outcome ? { error: '', notice: outcome, ...(terminalAudio ? { diagnostic: null } : {}) } : {}) });
    } catch (error) {
      if (this.current(g,signal) && pairBlocked(error)) this.observeAccess('RESTRICTED');
      // Completion is authoritative: a failed reconciliation read reports the delivery as unconfirmed instead of blocking the return.
      if (completing && this.current(g,signal) && this.finishCompleted(completing)) return;
      throw new ReadFailure(stage,error);
    } finally { speculative?.abort(); }
  }
  /** Retain per-target reaction errors only while that target can still be hearted. */
  private settledReactions(messages: Message[]) {
    const eligible = this.history.eligible;
    let reactions = this.state.reactions;
    for (const [id, value] of Object.entries(reactions))
      if (value === 'error' && (!eligible.has(id) || messages.some(m => m.id === id && m.reactionType))) reactions = withReaction(reactions, id, null);
    return reactions;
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
    const reconciling = this.fastReconcile; this.fastReconcile = null;
    const task = this.load(signal,g,full || this.state.blocked,reconciling); this.readTask = task;
    let loaded = false;
    try {
      await task;
      if (this.current(g,signal)) {
        loaded = true;
        const reconnected = this.network === 'reconnecting';
        this.network = 'online';
        this.install({ ...(reconnected ? { blocked: false } : {}), transientReadFailure: false, connectionError: '', diagnostic: null, ...(!silent ? { error: '' } : {}) });
      }
    }
    catch (error) {
      if (this.current(g,signal) && !this.withdrawDeniedHistory(error)) {
        const failure = diagnostic(error);
        const transientReadFailure = failure.kind === 'network' || failure.kind === 'attestation' || failure.httpStatus >= 500 || failure.httpStatus === 429 || failure.httpStatus === 408;
        this.install({ blocked: true, transientReadFailure, diagnostic: failure, connectionError: failure.attestation ? attestationMessage(failure.attestation) : 'No pudimos actualizar el chat. RevisÃ¡ tu conexiÃ³n y usÃ¡ Reintentar.' });
      }
    }
    finally { if (g === this.generation) { this.read = null; this.readTask = null; if (!this.retired) this.install({ recovering: false }); } }
    // A verified snapshot can resume queued delivery; it never retries a failed or uncertain intent.
    if (loaded) await this.pump();
  };
  /** An explicit user attempt may probe the network even while the browser reports offline. */
  private explicitAttempt() {
    if (this.network !== 'offline') return () => {};
    this.network = 'reconnecting';
    return () => {
      // Keep polls suspended when the probe confirms the browser is still offline.
      if (this.network === 'reconnecting' && navigator.onLine === false) {
        this.network = 'offline';
        this.install({ connectionError: 'Sin conexiÃ³n. VolvÃ© a conectarte para enviar mensajes.' });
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
  /** Lifecycle writes only. Message intents and reactions use their own lanes. */
  private async write(path: string, method: string, body?: unknown, pendingAction: ChatAction | null = null) {
    if (this.writing || this.lifetime.signal.aborted) return;
    this.postWriteRead?.abort();
    this.postWriteRead = null;
    this.writing = true; this.read?.abort(); this.read = null;
    if (path.endsWith('/join')) this.attendanceUncertain = true;
    const g = ++this.generation, signal = AbortSignal.any([this.lifetime.signal,this.controller.sessionSignal ?? this.lifetime.signal]);
    this.install({ recovering: false, transientReadFailure: false, connectionError: '', busy: true, pendingAction, error: '', diagnostic: null, notice: '' });
    let errorText = '';
    let joinedStatus: SecondStatus | undefined;
    const safety = path.endsWith('/safety-cancellations') || path.endsWith('/block');
    try {
      try {
        const policySample = this.consumption.begin();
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
          this.installStatus(status, Date.now(), this.state.partnerId, policySample);
        }
        if (safety) {
          const valid = path.endsWith('/block')
            ? object(result) && typeof result.id === 'string' && result.id.length > 0 && typeof result.source === 'string' && ['MANUAL','SAFETY_REPORT','ADMIN'].includes(result.source) && typeof result.createdAt === 'string' && Number.isFinite(Date.parse(result.createdAt))
            : object(result) && object(result.chat) && result.chat.id === this.state.status?.chatId && result.chat.status === 'CANCELLED';
          if (!valid) throw new ApiError('invalid');
          const cancelledChat = !path.endsWith('/block') && object(result) && object(result.chat) && typeof result.chat.id === 'string' ? result.chat.id : null;
          this.returnToHome(path.endsWith('/block') ? 'La persona quedÃ³ bloqueada.' : 'Recibimos tu reporte y cerramos el chat por seguridad. SerÃ¡ revisado.',
            cancelledChat ? { connectionId: this.connectionId, matchId: this.matchId, chatId: cancelledChat, account: this.me } : null);
          return;
        }
      } catch (e) {
        if (!this.current(g,signal)) return;
        if (pairBlocked(e)) this.observeAccess('RESTRICTED');
        this.install({ diagnostic: diagnostic(e) });
        errorText = 'No pudimos confirmar la acciÃ³n. Actualizamos el estado antes de permitir otro intento.';
      }
      try {
        const read = new AbortController();
        this.postWriteRead = read;
        await this.load(AbortSignal.any([signal,read.signal]),g,false,null,joinedStatus);
        if (safety && this.current(g,signal) && ['CANCELLED','CLOSED'].includes(this.state.status?.chatStatus ?? '')) this.returnToHome('La interacciÃ³n ya no estÃ¡ disponible. Actualizamos Inicio.');
      }
      catch (error) {
        if (this.current(g,signal) && !this.withdrawDeniedHistory(error,safety)) this.install({ blocked: true, diagnostic: diagnostic(error), connectionError: 'No pudimos reconciliar la acciÃ³n. UsÃ¡ Reintentar antes de continuar.' });
      }
    } finally {
      if (this.current(g,signal)) { this.postWriteRead = null; this.writing = false; this.install({ busy: false, pendingAction: null, error: terminal(this.state.status) && this.state.notice ? '' : errorText }); }
    }
    await this.pump();
  }
  private withdrawDeniedHistory(error: unknown, safety = false) {
    if (!(safety || this.state.status?.chatId) || ![403,404].includes(diagnostic(error).httpStatus)) return false;
    this.returnToHome('La interacciÃ³n no estÃ¡ accesible. ConsultÃ¡ Inicio para actualizar el estado.');
    return true;
  }
  private returnToHome(message: string, evidence: SecondChatTerminal | null = null) {
    // Intents that may have reached the server are reported as unconfirmed, never as failed or delivered.
    const outcome = unresolvedNotice(this.queue.list);
    this.history.clear(); this.queue.clear(); this.audioRejected.clear(); this.preparations.clear(); this.consumption.clear(); this.offlineHold = false; this.reconcileDue = null;
    this.install({ reactions: {}, recovering: false, terminalEvidence: evidence, returnHome: outcome ? `${message} ${outcome}` : message, busy: false, blocked: true, messages: [], historyReady: false, entryPending: false, pendingAction: null, deliveries: [] });
    this.retired = true; this.read?.abort();
  }
  checkAbsoluteExpiry = () => {
    if (this.retired || !this.identityCurrent()) return;
    if (this.rules.active && this.rules.expired) this.expiryPending = true;
    // Only a request in flight defers the return; its outcome is otherwise reported as unconfirmed.
    if (this.expiryPending && !this.delivering && !this.state.busy) this.returnToHome('El segundo chat venciÃ³.');
  };
  /** The user dismissed the dialog that presented a lifecycle failure; connection errors stay visible. */
  dismissMutationError() { if (!this.writing && this.mutationError) this.install({ error: '' }); }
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
    // Reconciliation only: a safety request never retries or replaces a retained UUID.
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
    if (this.entering || this.writing || this.retired || !this.identityCurrent() || this.lifetime.signal.aborted || (!initial && !this.allowed) || this.queue.list.length) return;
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
  /** Ownership of this live lifetime: identity, not retired, not disposed. */
  private owns(lifetime: AbortController) {
    return lifetime === this.lifetime && !lifetime.signal.aborted && !this.retired && this.identityCurrent();
  }
  get canSelectReply() {
    return this.allowed && !this.state.busy && this.history.access !== 'RESTRICTED' && this.rules.writable;
  }
  get canSendText() {
    return this.canSelectReply && this.queue.admits('text');
  }
  /** False when local backpressure (count, bytes or pending quota), not eligibility, refuses another intent. */
  get hasCapacity() { return this.queue.admits('text'); }
  /** Displayed audio policy, with confirmed audio the last sample may not reflect counted against the quota. */
  get audioPolicy() {
    const policy = this.state.status?.audioPolicy ?? null, remaining = this.consumption.remaining(policy?.remainingMessages ?? null);
    return policy && remaining !== policy.remainingMessages ? { ...policy, remainingMessages: remaining } : policy;
  }
  /** Local audio backpressure (count, retained bytes, pending quota); eligibility is checked separately. */
  get audioCapacity() { return this.queue.admits('audio', 0, this.audioPolicy?.remainingMessages ?? null); }
  canAdmitAudio(bytes = 0) {
    const a = this.audioPolicy;
    return this.allowed && !this.state.busy && !this.revoked && this.rules.writable && !!a?.enabled && a.remainingMessages !== 0 && bytes <= a.maxFileSizeBytes &&
      this.queue.admits('audio', bytes, a.remainingMessages);
  }
  replyAvailable(replyTo: ReplyPresentation | null) {
    return !replyTo || (replyTo.type === 'MESSAGE' && this.state.messages.some(m =>
      m.id === replyTo.targetId && m.senderId !== this.me && (m.messageType === 'TEXT' || m.messageType === 'AUDIO')));
  }
  /** Admit one immutable intent. Returns the delivery task, or undefined when nothing was admitted. */
  send(content: string, replyTo: ReplyPresentation | null, file: Blob | null = null, durationMillis: number | null = null) {
    const chatId = this.state.status?.chatId;
    if (!chatId) return;
    if (file) {
      if (file.type !== 'audio/mp4' || !this.canAdmitAudio(file.size)) return;
    } else if (!this.canSendText || !chatMessageText(content)) return;
    if (!this.replyAvailable(replyTo)) return;
    this.queue.admit({ kind: file ? 'audio' : 'text', scope: chatId, content: file ? null : content, file, durationMillis, replyTo: deliveryText(replyTo), quote: replyTo, phase: 'queued' });
    this.install({ deliveries: this.queue.list, notice: '' });
    return this.pump() ?? this.drain ?? Promise.resolve();
  }
  /** Reserve the delivery position of a direct-send recording before its bytes are prepared. */
  reserveAudio(replyTo: ReplyPresentation | null): AudioReservation | null {
    const chatId = this.state.status?.chatId;
    if (!chatId || !this.canAdmitAudio() || !this.replyAvailable(replyTo)) return null;
    const { clientMessageId } = this.queue.admit({ kind: 'audio', scope: chatId, content: null, file: null, durationMillis: null, replyTo: deliveryText(replyTo), quote: replyTo, phase: 'preparing' });
    this.install({ deliveries: this.queue.list, notice: '' });
    const lifetime = this.lifetime;
    return this.preparations.track(clientMessageId, () => this.owns(lifetime) && this.state.status?.chatId === chatId);
  }
  /** Dispatch the next intent when nothing else is in flight; returns the running delivery chain. */
  private pump(): Promise<void> | undefined {
    if (this.delivering || !this.owns(this.lifetime)) return;
    // A late acknowledgement or reconciliation after revocation never restarts ordinary dispatch.
    if (this.revoked) this.retireRevoked();
    if (!this.queue.list.length) {
      this.offlineHold = false;
      return this.reconcileDrained();
    }
    const head = this.queue.head;
    if (this.offlineHold) {
      if (head?.phase === 'queued') {
        this.queue.update(head.clientMessageId, head.ambiguous ? { phase: 'uncertain' } : { phase: 'failed', failure: 'offline' });
        this.install({ deliveries: this.queue.list });
      }
      return;
    }
    if (this.revoked || this.network === 'offline' || !this.allowed || this.state.busy || !this.rules.writable) return;
    const next = dispatchable(this.queue);
    if (!next) {
      if (!this.queue.list.some(item => item.phase === 'preparing' || item.phase === 'queued')) return this.reconcileDrained();
      return;
    }
    // Dispatch never crosses chats: an intent admitted for a replaced chat cannot be delivered.
    if (next.scope !== this.state.status?.chatId) {
      this.queue.update(next.clientMessageId, { phase: 'failed', failure: 'rejected', retryable: false });
      this.install({ deliveries: this.queue.list });
      return;
    }
    const task = this.deliver(next);
    this.drain = task;
    void task.finally(() => { if (this.drain === task) this.drain = null; });
    return task;
  }
  /** One silent authoritative read after acknowledgements, once nothing else is waiting to be sent. */
  private reconcileDrained() {
    const due = this.reconcileDue;
    if (!due || this.writing || this.entering || this.network === 'offline') return;
    this.reconcileDue = null;
    // Text acknowledgements reuse validated metadata; audio keeps the full read that refreshes playback.
    return this.reconcile(due === 'audio', due === 'text');
  }
  private async reconcile(full: boolean, fast = false) {
    if (this.writing || this.entering || this.retired || this.network === 'offline') return;
    this.read?.abort(); this.read = null; this.readTask = null;
    this.fastReconcile = fast ? this.state.status?.chatId ?? null : null;
    await this.refresh(full, true);
    this.fastReconcile = null;
    if (!this.retired && this.identityCurrent()) this.lastTextRefresh = Date.now();
  }
  private async deliver(intent: Delivery): Promise<void> {
    const lifetime = this.lifetime, id = intent.clientMessageId, chatId = intent.scope;
    this.delivering = id;
    this.queue.update(id, { phase: 'pending', dispatched: true });
    this.install({ deliveries: this.queue.list });
    let message: Message | null = null, failure: unknown = null;
    try {
      const { path, body } = messageRequest(chatId, intent);
      const raw = await this.request(path, AbortSignal.any([lifetime.signal, this.controller.sessionSignal ?? lifetime.signal]), 'POST', body);
      if (this.owns(lifetime)) {
        message = parseMessage(raw, chatId, [this.me, this.state.partnerId]);
        if (!confirmsOutgoing(message, intent, this.me)) throw new ApiError('invalid');
      }
    } catch (error) { failure = error; }
    finally { if (this.delivering === id && lifetime === this.lifetime) this.delivering = null; }
    if (!this.owns(lifetime)) return;
    if (message && !failure) {
      // The acknowledged bubble replaces its optimistic row in the same installation. An acknowledgement
      // never installs lifecycle state: a newer status snapshot is never overwritten by it.
      const confirmed = this.queue.remove(id);
      if (!this.revoked && confirmed?.kind === 'audio') this.acknowledgedAudio = { scope: chatId, id };
      if (intent.kind === 'audio') this.consumption.confirm(id);
      this.reconcileDue = intent.kind === 'audio' || this.reconcileDue === 'audio' ? 'audio' : 'text';
      // An unreadable or replaced chat never gets history back from a late acknowledgement.
      const readable = this.rules.readable && this.state.historyReady && this.state.status?.chatId === chatId;
      this.install({ ...(readable ? { messages: this.history.acknowledge(message) } : {}), deliveries: this.queue.list, reactions: this.settledReactions(this.state.messages),
        ...(confirmed ? { confirmationVersion: this.state.confirmationVersion + 1, textConfirmationVersion: this.state.textConfirmationVersion + Number(confirmed.kind === 'text') } : {}) });
      this.checkAbsoluteExpiry();
      return this.pump();
    }
    if (pairBlocked(failure)) this.observeAccess('RESTRICTED');
    this.install({ diagnostic: diagnostic(failure) });
    const code = failure instanceof ApiError ? failure.code : '';
    const conflict = failure instanceof ApiError && failure.status === 409;
    // An earlier unknown outcome stays unconfirmed whatever this attempt's rejection says.
    const patch = attemptOutcome(this.queue.find(id), failure);
    if (intent.kind === 'audio') {
      if (conflict && audioConflictCodes.has(code) && patch.phase === 'failed') this.audioRejected.add(id);
      else this.audioRejected.delete(id);
    }
    // A lifecycle conflict (the chat closed meanwhile) is settled by reconciliation; presenting a failed
    // retry first would contradict an outcome that may already be confirmed.
    const deferred = conflict && lifecycleConflictCodes.has(code);
    // A poll may already have confirmed this UUID while its response was lost.
    if (!deferred && this.queue.find(id)) { this.queue.update(id, patch); this.install({ deliveries: this.queue.list }); }
    // Read authoritative history and lifecycle before any retry; never resend automatically.
    await this.reconcile(true);
    if (!this.owns(lifetime)) return;
    if (deferred && this.queue.find(id)?.phase === 'pending') { this.queue.update(id, patch); this.install({ deliveries: this.queue.list }); }
    this.checkAbsoluteExpiry();
    return this.pump();
  }
  /** Reconcile the blocking head first (also after a failed read); resend the same UUID and payload only when still unconfirmed and writable. */
  retry = async () => {
    const head = this.queue.head;
    if (!head || (head.phase !== 'failed' && head.phase !== 'uncertain') || !head.retryable || this.delivering || this.retired || this.writing || this.entering || this.state.retrying || this.lifetime.signal.aborted || !this.identityCurrent()) return;
    const lifetime = this.lifetime, settle = this.explicitAttempt();
    this.install({ retrying: true });
    this.read?.abort(); this.read = null; this.readTask = null;
    try { await this.refresh(true); }
    finally { if (lifetime === this.lifetime) { this.install({ retrying: false }); settle(); } }
    if (!this.owns(lifetime)) return;
    const current = this.queue.head;
    if (current?.clientMessageId !== head.clientMessageId || (current.phase !== 'failed' && current.phase !== 'uncertain') ||
        !this.allowed || !this.rules.writable || this.network === 'offline' || this.revoked) return;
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
  /**
   * HEART is irreversible metadata, not conversational activity. Each target is admitted once at a
   * time; different targets are independent and never wait for message delivery.
   */
  react = (id: string) => {
    const chatId = this.state.status?.chatId;
    if (!chatId || !this.allowed || this.state.busy || this.revoked || !this.rules.writable || this.network === 'offline' || !this.eligible.has(id) ||
        this.state.reactions[id] === 'pending' || pendingReactions(this.state.reactions) >= REACTION_LIMIT) return;
    const lifetime = this.lifetime;
    const path = `/chats/${chatId}/messages/${encodeURIComponent(id)}/reaction`;
    const owned = () => this.owns(lifetime) && this.state.status?.chatId === chatId;
    this.install({ reactions: withReaction(this.state.reactions, id, 'pending') });
    return (async () => {
      try {
        const raw = await this.request(path, AbortSignal.any([lifetime.signal, this.controller.sessionSignal ?? lifetime.signal]), 'PUT', { type: 'HEART' });
        if (!owned()) return;
        const message = parseMessage(raw, chatId, [this.me, this.state.partnerId]);
        // Unreadable history is never reinstalled by a late reaction; polling settles readable state.
        if (!this.rules.readable || !this.state.historyReady) { this.install({ reactions: withReaction(this.state.reactions, id, null) }); return; }
        this.install({ messages: this.history.mergeReaction(path, message), reactions: withReaction(this.state.reactions, id, null) });
      } catch (error) {
        if (!owned()) return;
        if (pairBlocked(error)) this.observeAccess('RESTRICTED');
        // Polling installs a committed HEART later; a failure stays local to this target.
        this.install({ reactions: this.state.reactions[id] === 'pending' ? withReaction(this.state.reactions, id, 'error') : this.state.reactions });
      }
    })();
  };
  action = (kind: ChatAction, body?: unknown) => {
    // Ordinary lifecycle actions settle pending delivery first; safety and block remain reachable.
    if (!this.allowed || (this.queue.list.length && kind !== 'safety' && kind !== 'block')) return;
    const p = this.rules, s = this.state.status;
    if (!s || !p.active || p.expired) return;
    if (kind === 'no-show' && !p.noShow || kind === 'completion' && !p.completion || kind === 'inactivity' && !p.inactivity) return;
    if (['ACCEPTED','REJECTED'].includes(kind) && (!p.pending || p.pending.type !== 'MUTUAL_COMPLETION' || p.pending.responderUserId !== this.me || this.now >= Date.parse(p.pending.expiresAt))) return;
    if (kind === 'safety' && (!object(body) || !['INAPPROPRIATE_BEHAVIOR','HARASSMENT','CHILD_SAFETY_CONCERN','OTHER'].includes(str(body.reason)) || typeof body.details !== 'string' || !plainText(body.details) || typeof body.blockUser !== 'boolean')) return;
    const base = `/connections/${this.connectionId}/second-chat`;
    const path = kind === 'block' ? `/matches/${this.matchId}/block` : kind === 'safety' ? `/chats/${s.chatId}/safety-cancellations` : kind === 'no-show' ? `${base}/no-show-claims` : kind === 'completion' ? `${base}/completion-requests` : kind === 'inactivity' ? `${base}/inactivity-claims` : `${base}/completion-requests/${p.pending?.id}/decision`;
    return this.write(path,'POST',['ACCEPTED','REJECTED'].includes(kind) ? { decision: kind } : body,kind);
  };
}
