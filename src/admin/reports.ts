import { object } from '../auth/api';
import { mediaUrl } from './model';
import type { Row } from './model';

// Presentation model for validated safety-report DTOs. The store keeps the validated
// server rows; these helpers only read them and never invent missing facts.
export const reasonLabels: Record<string, string> = {
  INAPPROPRIATE_BEHAVIOR: 'Comportamiento inapropiado',
  HARASSMENT: 'Acoso',
  CHILD_SAFETY_CONCERN: 'Riesgo para la seguridad infantil',
  OTHER: 'Otro motivo',
};
export const statusLabels: Record<string, string> = {
  PENDING: 'Pendiente',
  DISMISSED: 'Desestimado',
  DISMISSED_ABUSIVE_OR_UNJUSTIFIED: 'Desestimado por abusivo o injustificado',
  CONFIRMED: 'Confirmado con sanción',
};
export const sourceLabels: Record<string, string> = { USER: 'Usuario', ADMIN: 'Administración', SYSTEM: 'Sistema' };
// CHAT does not distinguish First Chat from Second Chat in the current contract.
export const contextLabels: Record<string, string> = {
  CHAT: 'Chat',
  VISUAL_PROFILE: 'Perfil visual',
  PERSONAL_MESSAGE: 'Mensaje personal',
  PROFILE_PHOTO: 'Foto de perfil',
  USER: 'Usuario (general)',
};
export const penaltyLabels: Record<string, string> = { TEMPORARY_BAN: 'Suspensión temporal', PERMANENT_BAN: 'Suspensión permanente' };
const accountLabels: Record<string, string> = { ACTIVE: 'Activa', DELETED: 'Eliminada' };

export function label(labels: Record<string, string>, value: unknown) {
  if (typeof value !== 'string' || !value) return 'No informado';
  return Object.hasOwn(labels, value) ? labels[value]! : `Valor no reconocido (${value})`;
}
const text = (value: unknown) => typeof value === 'string' && value ? value : null;
const date = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
const row = (value: unknown): Row | null => object(value) ? value : null;

export interface Participant { userId: string; account: string; createdAt: string | null; deletedAt: string | null; emailMasked: string | null }
export interface Counters { pending: number | null; confirmed: number | null; confirmedLast30Days: number | null }
export interface ReportSummary {
  id: string; reason: string; status: string; statusCode: string; source: string; context: string; priority: boolean;
  createdAt: string | null; reviewedAt: string | null; reporter: Participant | null; reported: Participant; counters: Counters | null;
  chatId: string | null; technical: [string, string | null][];
}
export type SenderRole = 'reporter' | 'reported' | 'unknown';
export interface Message {
  id: string; role: SenderRole; senderUserId: string | null; sentAt: string | null;
  kind: 'text' | 'audio' | 'unsupported'; type: string | null; content: string | null;
  audio: { url: string | null; durationMillis: number | null; contentType: string | null; sizeBytes: number | null } | null;
}
export interface Evidence { messageCount: number | null; firstMessageAt: string | null; lastMessageAt: string | null; capturedAt: string | null; technical: [string, string | null][] }
export interface Penalty { type: string; active: boolean | null; createdAt: string | null; expiresAt: string | null; userId: string | null }
export interface ReportDetail { summary: ReportSummary; details: string; verdictNotes: string | null; evidence: Evidence | null; messages: Message[]; penalty: Penalty | null }

function participant(value: unknown): Participant | null {
  const user = row(value), userId = text(user?.userId);
  if (!user || !userId) return null;
  return { userId, account: label(accountLabels, user.status), createdAt: date(user.createdAt), deletedAt: date(user.deletedAt), emailMasked: text(user.emailMasked) };
}

// Requires a row already accepted by model.report().
export function reportSummary(report: Row): ReportSummary {
  const counters = row(report.reportedUserCounters);
  const reported = participant(report.reported)!, reporter = participant(report.reporter);
  return {
    id: String(report.id), reason: label(reasonLabels, report.reason), status: label(statusLabels, report.status), statusCode: String(report.status),
    source: label(sourceLabels, report.source), context: label(contextLabels, report.contextType), priority: report.priorityReview === true,
    createdAt: date(report.createdAt), reviewedAt: date(report.reviewedAt), reporter, reported,
    counters: counters && { pending: count(counters.pendingReportsTotal), confirmed: count(counters.confirmedReportsTotal), confirmedLast30Days: count(counters.confirmedReportsLast30Days) },
    chatId: text(report.chatId),
    technical: [
      ['ID del reporte', String(report.id)], ['Tipo de contexto', text(report.contextType)], ['ID de contexto', text(report.contextId)],
      ['ID de chat', text(report.chatId)], ['ID de match', text(report.matchId)], ['ID de conexión', text(report.connectionId)],
      ['ID del denunciante', reporter?.userId ?? null], ['ID del usuario reportado', reported.userId],
      ['Creado por administrador', text(report.createdByAdminUserId)], ['Revisado por', text(report.reviewedByUserId)], ['ID de sanción', text(report.penaltyId)],
    ],
  };
}

function message(value: unknown, summary: ReportSummary): Message {
  const m = row(value)!, senderUserId = text(m.senderUserId), type = text(m.messageType), audio = row(m.audio);
  const role: SenderRole = senderUserId && senderUserId === summary.reporter?.userId ? 'reporter' : senderUserId && senderUserId === summary.reported.userId ? 'reported' : 'unknown';
  return {
    id: String(m.id), role, senderUserId, sentAt: date(m.sentAt), type,
    kind: type === 'TEXT' ? 'text' : type === 'AUDIO' ? 'audio' : 'unsupported',
    content: typeof m.content === 'string' ? m.content : null,
    audio: audio && { url: mediaUrl(audio.url), durationMillis: count(audio.durationMillis), contentType: text(audio.contentType), sizeBytes: count(audio.sizeBytes) },
  };
}

// Requires a row already accepted by model.detail().
export function reportDetail(detail: Row): ReportDetail {
  const summary = reportSummary(row(detail.report)!);
  const evidence = row(detail.evidence), penalty = row(detail.penalty);
  const messages = (Array.isArray(detail.messages) ? detail.messages : []).map(value => message(value, summary));
  // The server returns ascending send time; a stable sort keeps that order for equal or missing times.
  const chronological = messages.every(m => m.sentAt) ? [...messages].sort((a, b) => Date.parse(a.sentAt!) - Date.parse(b.sentAt!)) : messages;
  return {
    summary, details: typeof detail.details === 'string' ? detail.details : '', verdictNotes: text(detail.verdictNotes), messages: chronological,
    evidence: evidence && {
      messageCount: count(evidence.messageCount), firstMessageAt: date(evidence.firstMessageAt), lastMessageAt: date(evidence.lastMessageAt), capturedAt: date(evidence.capturedAt),
      technical: [['ID de evidencia', text(evidence.id)], ['Hash SHA-256 de la transcripción', text(evidence.transcriptSha256)], ['ID de chat capturado', text(evidence.chatId)], ['ID de match capturado', text(evidence.matchId)], ['ID de conexión capturada', text(evidence.connectionId)]],
    },
    penalty: penalty && { type: label(penaltyLabels, penalty.type), active: typeof penalty.active === 'boolean' ? penalty.active : null, createdAt: date(penalty.createdAt), expiresAt: date(penalty.expiresAt), userId: text(penalty.userId) },
  };
}

const dateTime = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short' });
export function formatDateTime(value: string) { return dateTime.format(new Date(value)); }
export function formatDuration(millis: number) {
  const seconds = Math.round(millis / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
