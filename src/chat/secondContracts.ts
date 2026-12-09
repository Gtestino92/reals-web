import { ApiError, object } from '../auth/api';
import { str, type AudioPolicy } from './contracts';
const invalid = (): never => { throw new ApiError('invalid'); };
const bool = (v: unknown) => typeof v === 'boolean' ? v : invalid();
const date = (v: unknown) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(str(v)) && Number.isFinite(Date.parse(str(v))) ? str(v) : invalid();
const optional = (v: unknown) => v == null ? null : str(v);
const optionalDate = (v: unknown) => v == null ? null : date(v);
function member<const T extends readonly string[]>(v: unknown, values: T): T[number] { const s = str(v); return values.find(x => x === s) ?? invalid(); }
export const chatStates = ['ACTIVE','AVAILABLE','FINISHED','ABANDONED','EXPIRED','CANCELLED','CLOSED'] as const;
export const attendanceStates = ['PENDING','ON_TIME','LATE','NO_SHOW'] as const;
export type Attendance = typeof attendanceStates[number];
export interface Resolution {
  id: string; type: 'PARTNER_NO_SHOW' | 'MUTUAL_COMPLETION' | 'PARTNER_INACTIVITY';
  requesterUserId: string; responderUserId: string; referenceMessageId: string | null;
  status: 'PENDING' | 'CANCELLED' | 'COMPLETED' | 'ACCEPTED' | 'REJECTED' | 'TIMED_OUT'; createdAt: string; expiresAt: string;
}
export function audioPolicy(v: unknown): AudioPolicy | null {
  if (v == null) return null;
  if (!object(v)) return invalid();
  const number = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : invalid();
  return { enabled: bool(v.enabled), unavailableReason: optional(v.unavailableReason), maxDurationMillis: number(v.maxDurationMillis), maxFileSizeBytes: number(v.maxFileSizeBytes), remainingMessages: v.remainingMessages == null ? null : number(v.remainingMessages) };
}
function resolution(v: unknown, participants: string[]): Resolution | null {
  if (v == null) return null;
  if (!object(v) || !participants.includes(str(v.requesterUserId)) || !participants.includes(str(v.responderUserId)) || v.requesterUserId === v.responderUserId) return invalid();
  return { id: str(v.id), type: member(v.type,['PARTNER_NO_SHOW','MUTUAL_COMPLETION','PARTNER_INACTIVITY']), status: member(v.status,['PENDING','CANCELLED','COMPLETED','ACCEPTED','REJECTED','TIMED_OUT']), requesterUserId: str(v.requesterUserId), responderUserId: str(v.responderUserId), referenceMessageId: optional(v.referenceMessageId), createdAt: date(v.createdAt), expiresAt: date(v.expiresAt) };
}
export const chatTypes = ['FIRST_CHAT','SECOND_CHAT'] as const;
/** Chat identity/lifecycle projected by GET second-chat/status. Not a transactional snapshot with attendance. */
export type StatusChatMetadata = {
  id: string; matchId: string; connectionId: string | null; chatType: typeof chatTypes[number]; status: typeof chatStates[number];
  timeoutAt: string; expiresAt: string; endedAt: string | null; readOnlyUntil: string | null;
};
// Absent (omitted/null) metadata keeps the independent chat read; present metadata must be fully valid.
function chatMetadata(v: unknown, chatId: string | null): StatusChatMetadata | null {
  if (v == null) return null;
  if (!object(v)) return invalid();
  const result: StatusChatMetadata = { id: str(v.id), matchId: str(v.matchId), connectionId: optional(v.connectionId), chatType: member(v.chatType,chatTypes), status: member(v.status,chatStates),
    timeoutAt: date(v.timeoutAt), expiresAt: date(v.expiresAt), endedAt: optionalDate(v.endedAt), readOnlyUntil: optionalDate(v.readOnlyUntil) };
  // One response cannot name two chats.
  return result.id === chatId ? result : invalid();
}
export interface SecondStatus {
  connectionId: string; chatId: string | null; chatMetadata: StatusChatMetadata | null; scheduledAt: string; onTimeUntil: string; entryClosesAt: string; absoluteExpiresAt: string; serverTime: string;
  myAttendanceStatus: Attendance; partnerAttendanceStatus: Attendance; myJoinedAt: string | null; partnerJoinedAt: string | null;
  canJoin: boolean; canClaimPartnerNoShow: boolean; activeNoShowClaim: Resolution | null; activeResolutionRequest: Resolution | null;
  chatStatus: typeof chatStates[number] | null; conversationStartedAt: string | null; readOnlyUntil: string | null; endedAt: string | null; endedReason: string | null;
  mutualCompletionEligibleAt: string | null; canRequestMutualCompletion: boolean; mutualCompletionCooldownUntil: string | null;
  inactivityClaimableAt: string | null; inactivityClosesAt: string | null; canClaimPartnerInactivity: boolean; mustRespondToPartner: boolean;
  lastMessageAt: string | null; lastMessageSenderId: string | null; audioPolicy: AudioPolicy | null;
}
export function parseSecondStatus(v: unknown, connectionId: string, participants: string[]): SecondStatus {
  if (!object(v) || v.connectionId !== connectionId) return invalid();
  const chatId = optional(v.chatId);
  const result: SecondStatus = {
    connectionId, chatId, chatMetadata: chatMetadata(v.chatMetadata,chatId), scheduledAt: date(v.scheduledAt), onTimeUntil: date(v.onTimeUntil), entryClosesAt: date(v.entryClosesAt), absoluteExpiresAt: date(v.absoluteExpiresAt), serverTime: date(v.serverTime),
    myAttendanceStatus: member(v.myAttendanceStatus,attendanceStates), partnerAttendanceStatus: member(v.partnerAttendanceStatus,attendanceStates), myJoinedAt: optionalDate(v.myJoinedAt), partnerJoinedAt: optionalDate(v.partnerJoinedAt),
    canJoin: bool(v.canJoin), canClaimPartnerNoShow: bool(v.canClaimPartnerNoShow), activeNoShowClaim: resolution(v.activeNoShowClaim,participants), activeResolutionRequest: resolution(v.activeResolutionRequest,participants),
    chatStatus: v.chatStatus == null ? null : member(v.chatStatus,chatStates), conversationStartedAt: optionalDate(v.conversationStartedAt), readOnlyUntil: optionalDate(v.readOnlyUntil), endedAt: optionalDate(v.endedAt), endedReason: optional(v.endedReason),
    mutualCompletionEligibleAt: optionalDate(v.mutualCompletionEligibleAt), canRequestMutualCompletion: bool(v.canRequestMutualCompletion), mutualCompletionCooldownUntil: optionalDate(v.mutualCompletionCooldownUntil),
    inactivityClaimableAt: optionalDate(v.inactivityClaimableAt), inactivityClosesAt: optionalDate(v.inactivityClosesAt), canClaimPartnerInactivity: bool(v.canClaimPartnerInactivity), mustRespondToPartner: bool(v.mustRespondToPartner), lastMessageAt: optionalDate(v.lastMessageAt), lastMessageSenderId: optional(v.lastMessageSenderId), audioPolicy: audioPolicy(v.audioPolicy),
  };
  if (result.lastMessageSenderId && !participants.includes(result.lastMessageSenderId)) return invalid();
  if (Date.parse(result.onTimeUntil) < Date.parse(result.scheduledAt) || Date.parse(result.entryClosesAt) < Date.parse(result.onTimeUntil) || Date.parse(result.absoluteExpiresAt) < Date.parse(result.entryClosesAt)) return invalid();
  return result;
}
export const joined = (s: Attendance) => s === 'ON_TIME' || s === 'LATE';
export function secondPolicy(s: SecondStatus | null, now: number) {
  const active = !!s && !!s.chatId && joined(s.myAttendanceStatus) && s.chatStatus === 'ACTIVE';
  const expired = !!s && now >= Date.parse(s.absoluteExpiresAt);
  const pending = s?.activeResolutionRequest?.status === 'PENDING' ? s.activeResolutionRequest : null;
  const claim = s?.activeNoShowClaim?.status === 'PENDING' ? s.activeNoShowClaim : null;
  const elapsedResolution = !!pending && now >= Date.parse(pending.expiresAt);
  // An elapsed MUTUAL_COMPLETION request is non-terminal and non-blocking: Backend accepts the next
  // message and times the request out. Elapsed inactivity and no-show claims still fence writes.
  const expiredCompletion = elapsedResolution && pending?.type === 'MUTUAL_COMPLETION';
  const elapsedInactivity = !!s?.inactivityClosesAt && now >= Date.parse(s.inactivityClosesAt);
  // B1: only a request that is still live in this snapshot blocks the capabilities. An elapsed MUTUAL_COMPLETION
  // (`expiresAt <= serverTime`), still PENDING until a write or the lifecycle job times it out, is non-blocking and
  // Backend already computed the booleans for it. Judged at the snapshot's serverTime, never by a local timer.
  const blocking = !!pending && !(pending.type === 'MUTUAL_COMPLETION' && !!s && Date.parse(pending.expiresAt) <= Date.parse(s.serverTime));
  const cutoff = !!s && joined(s.myAttendanceStatus) && !joined(s.partnerAttendanceStatus) && now >= Date.parse(s.entryClosesAt);
  const readable = !!s?.chatId && (active && !expired || !!s?.readOnlyUntil && ['FINISHED','ABANDONED','EXPIRED'].includes(s.chatStatus ?? '') && now < Date.parse(s.readOnlyUntil));
  return { active, expired, pending, claim, readable, expiredCompletion, writable: active && !expired && (!elapsedResolution || expiredCompletion) && !elapsedInactivity && !(claim && now >= Date.parse(claim.expiresAt)),
    canReturn: !s || !active || expired || cutoff, cutoff,
    canJoin: !!s && s.canJoin && now >= Date.parse(s.scheduledAt) && now < Date.parse(s.entryClosesAt) && !expired,
    noShow: active && !expired && !claim && !!s?.canClaimPartnerNoShow && now < Date.parse(s.entryClosesAt),
    completion: active && !expired && !blocking && !!s?.canRequestMutualCompletion && !s.mutualCompletionCooldownUntil,
    inactivity: active && !expired && !blocking && !!s?.canClaimPartnerInactivity && !elapsedInactivity,
  };
}

export type SecondPresentation = 'loading' | 'pre-entry' | 'waiting' | 'active' | 'terminal-readable' | 'terminal-unavailable' | 'unavailable';
export function secondPresentation(s: SecondStatus | null, now: number): SecondPresentation {
  if (!s) return 'loading';
  if (['FINISHED','ABANDONED','EXPIRED','CANCELLED','CLOSED'].includes(s.chatStatus ?? '')) {
    return secondPolicy(s,now).readable ? 'terminal-readable' : 'terminal-unavailable';
  }
  if (s.chatStatus === 'ACTIVE' && joined(s.myAttendanceStatus) && s.chatId) return joined(s.partnerAttendanceStatus) ? 'active' : 'waiting';
  if ((s.chatStatus === null || s.chatStatus === 'AVAILABLE' || s.chatStatus === 'ACTIVE') && !joined(s.myAttendanceStatus) && s.myAttendanceStatus !== 'NO_SHOW' && now < Date.parse(s.entryClosesAt)) return 'pre-entry';
  return 'unavailable';
}
