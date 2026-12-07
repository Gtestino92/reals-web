import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { MessageAudio, stopAudioWithin } from '../chat/MessageAudio';
import { Confirmation } from './Confirmation';
import { payload } from './model';
import type { Action, Row } from './model';
import { formatDateTime, formatDuration, reportDetail } from './reports';
import type { Counters, Message, Participant, ReportDetail } from './reports';
import type { AdminStore } from './store';

type ReportAction = Extract<Action, 'dismissal' | 'abusive-dismissal' | 'TEMPORARY_BAN' | 'PERMANENT_BAN'>;
const actionLabels: Record<ReportAction, string> = { dismissal: 'Desestimar reporte', 'abusive-dismissal': 'Desestimar por abusivo o injustificado', TEMPORARY_BAN: 'Aplicar suspensión temporal', PERMANENT_BAN: 'Aplicar suspensión permanente' };
const consequences: Record<ReportAction, string> = {
  dismissal: 'Cierra el reporte como desestimado. No crea ninguna sanción.',
  'abusive-dismissal': 'Cierra el reporte como abusivo o injustificado, sin sancionar al usuario reportado. Esta operación puede afectar la confiabilidad del denunciante. No equivale a una desestimación ordinaria.',
  TEMPORARY_BAN: 'Confirma el reporte y suspende temporalmente al usuario reportado durante las horas indicadas.',
  PERMANENT_BAN: 'Confirma el reporte y suspende al usuario reportado de forma permanente.',
};
const roleLabels: Record<Message['role'], string> = { reporter: 'Denunciante', reported: 'Usuario reportado', unknown: 'Remitente desconocido' };

function When({ value, missing = 'No informado' }: { value: string | null; missing?: string }) {
  return value ? <time dateTime={value}>{formatDateTime(value)}</time> : <>{missing}</>;
}
function Item({ term, children }: { term: string; children: ReactNode }) { return <div><dt>{term}</dt><dd>{children}</dd></div>; }
const counted = (value: number | null) => value === null ? 'No disponible' : String(value);

function ParticipantCard({ title, user, missing }: { title: string; user: Participant | null; missing: string }) {
  return <article className="admin-participant" aria-label={title}><h4>{title}</h4>{user ? <dl>
    <Item term="Cuenta">{user.account}</Item>
    <Item term="Cuenta creada"><When value={user.createdAt} /></Item>
    {user.deletedAt && <Item term="Cuenta eliminada"><When value={user.deletedAt} /></Item>}
    {user.emailMasked && <Item term="Email enmascarado">{user.emailMasked}</Item>}
    <Item term="ID de usuario"><code>{user.userId}</code></Item>
  </dl> : <p>{missing}</p>}</article>;
}

function History({ counters }: { counters: Counters | null }) {
  return <section aria-labelledby="admin-report-history"><h3 id="admin-report-history">Historial del usuario reportado</h3>
    {counters ? <dl className="admin-counters">
      <Item term="Reportes pendientes (sin resolver)">{counted(counters.pending)}</Item>
      <Item term="Reportes confirmados (total)">{counted(counters.confirmed)}</Item>
      <Item term="Reportes confirmados en los últimos 30 días">{counted(counters.confirmedLast30Days)}</Item>
    </dl> : <p>El servidor no informó el historial de reportes.</p>}
    <p className="admin-hint">Los reportes pendientes todavía no fueron revisados y no indican una falta confirmada.</p>
  </section>;
}

// The shared player creates media only after an explicit play and renews at most once per attempt.
const unsupportedAudio = 'El navegador no puede reproducir este audio: el formato no es compatible o el archivo no está disponible.';
function MessageBody({ message, renew }: { message: Message; renew: (messageId: string) => Promise<string | null> }) {
  if (message.kind === 'text') return message.content ? <p className="admin-message-text">{message.content}</p> : <p className="admin-hint">Mensaje de texto sin contenido disponible.</p>;
  if (message.kind === 'audio') {
    const audio = message.audio;
    const duration = audio?.durationMillis != null ? `Audio de ${formatDuration(audio.durationMillis)}` : 'Audio (duración no informada)';
    return <div className="admin-message-audio"><p>{duration}</p>{audio?.url ? <MessageAudio label="Audio de evidencia" source={audio.url} durationMillis={audio.durationMillis ?? 0} refresh={() => renew(message.id)} unsupportedError={unsupportedAudio} /> : <p role="note">El audio no está disponible: el servidor no envió una dirección válida.</p>}</div>;
  }
  return <p className="admin-hint">Tipo de mensaje no admitido{message.type ? ` (${message.type})` : ''}.</p>;
}

function Conversation({ detail, renew }: { detail: ReportDetail; renew: (messageId: string) => Promise<string | null> }) {
  const { evidence, messages, summary } = detail;
  const captured = evidence?.messageCount ?? null;
  return <section aria-labelledby="admin-report-conversation"><h3 id="admin-report-conversation">Conversación</h3>
    {evidence ? <p>Evidencia capturada: <When value={evidence.capturedAt} missing="fecha no informada" />, {captured === null ? 'cantidad de mensajes no informada' : `${captured} ${captured === 1 ? 'mensaje' : 'mensajes'}`}{evidence.firstMessageAt && <> (del <When value={evidence.firstMessageAt} /> al <When value={evidence.lastMessageAt} missing="último no informado" />)</>}.</p> : <p>No hay metadatos de evidencia capturada para este reporte.</p>}
    {summary.chatId || messages.length ? <>
      <p className="admin-hint">Estos son los mensajes disponibles hoy en el chat asociado, no una copia verificada e inmutable de la evidencia.</p>
      {captured !== null && captured !== messages.length && <p role="note">Hay {messages.length} {messages.length === 1 ? 'mensaje disponible' : 'mensajes disponibles'} y la evidencia capturada registró {captured}. Esta diferencia es un dato a considerar; por sí sola no indica una manipulación.</p>}
      {messages.length ? <ol className="admin-conversation" aria-label="Mensajes">{messages.map(message => <li key={message.id} className="admin-message" data-role={message.role}>
        <p className="admin-message-meta"><strong>{roleLabels[message.role]}</strong> · <When value={message.sentAt} missing="Hora no informada" /></p>
        <MessageBody message={message} renew={renew} />
      </li>)}</ol> : <p>No hay mensajes disponibles en el chat asociado.</p>}
    </> : <p>Este reporte no tiene una conversación asociada.</p>}
  </section>;
}

function Technical({ detail }: { detail: ReportDetail }) {
  const rows = [...detail.summary.technical, ...(detail.evidence?.technical ?? []), ...detail.messages.map((m): [string, string | null] => [`Mensaje ${m.id}`, m.senderUserId ? `Remitente ${m.senderUserId}` : 'Remitente no informado'])];
  return <details className="admin-technical"><summary>Detalles técnicos</summary><dl>{rows.filter(([, value]) => value !== null).map(([term, value]) => <Item key={term} term={term}><code>{value}</code></Item>)}</dl></details>;
}

function Decision({ detail }: { detail: ReportDetail }) {
  const { summary, verdictNotes, penalty } = detail;
  if (summary.statusCode === 'PENDING' && !verdictNotes && !penalty) return null;
  return <section aria-labelledby="admin-report-decision"><h3 id="admin-report-decision">Decisión registrada</h3><dl>
    <Item term="Estado">{summary.status}</Item>
    <Item term="Revisado"><When value={summary.reviewedAt} /></Item>
    {verdictNotes && <Item term="Notas de la decisión"><span className="admin-text">{verdictNotes}</span></Item>}
  </dl>{penalty && <><h4>Sanción asociada</h4><dl>
    <Item term="Tipo">{penalty.type}</Item>
    <Item term="Vigente">{penalty.active === null ? 'No informado' : penalty.active ? 'Sí' : 'No'}</Item>
    <Item term="Aplicada"><When value={penalty.createdAt} /></Item>
    <Item term="Vence"><When value={penalty.expiresAt} missing="Sin vencimiento informado" /></Item>
    {penalty.userId && <Item term="Usuario sancionado"><code>{penalty.userId}</code></Item>}
  </dl></>}</section>;
}

function affected(action: ReportAction, detail: ReportDetail) {
  if (action === 'dismissal') return <p>Afecta al reporte <code>{detail.summary.id}</code>. Ningún usuario recibe una sanción.</p>;
  if (action === 'abusive-dismissal') return <p>Usuario afectado: <strong>Denunciante</strong> {detail.summary.reporter ? <code>{detail.summary.reporter.userId}</code> : '(sin denunciante registrado)'}</p>;
  return <p>Usuario afectado: <strong>Usuario reportado</strong> <code>{detail.summary.reported.userId}</code></p>;
}

/**
 * `concealed` keeps the same report mounted behind the narrow list so its unsaved draft survives, but
 * retires its playback: players stop, release media and cancel any pending play or renewal intent.
 */
export function ReportReview({ store, row, concealed = false, onBackToList }: { store: AdminStore; row: Row; concealed?: boolean; onBackToList?: () => void }) {
  const detail = reportDetail(row), { summary } = detail;
  const [notes,setNotes] = useState(''), [reason,setReason] = useState(''), [hours,setHours] = useState('24');
  const [error,setError] = useState(''), [confirmation,setConfirmation] = useState<{ action: ReportAction; body: Record<string, unknown> } | null>(null);
  const root = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), ids = useId();
  useLayoutEffect(() => {
    if (concealed) { stopAudioWithin(root.current); setConfirmation(null); }
    else if (window.matchMedia?.('(max-width: 700px)').matches) heading.current?.focus();
  }, [concealed]);
  const pending = summary.statusCode === 'PENDING';
  // A refreshed detail that is no longer PENDING retires any open confirmation immediately.
  useLayoutEffect(() => { if (!pending) setConfirmation(null); }, [pending]);
  const request = (action: ReportAction) => {
    try { setConfirmation({ action, body: payload(action,notes,reason,hours,row) }); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Revisá los campos.'); }
  };
  const actionButton = (action: ReportAction) => <button type="button" aria-describedby={`${ids}-${action}`} onClick={() => request(action)}>{actionLabels[action]}</button>;
  const consequence = (action: ReportAction) => <p id={`${ids}-${action}`} className="admin-hint">{consequences[action]}</p>;
  const body = confirmation?.body;
  return <section ref={root} className="admin-report" aria-labelledby={`${ids}-title`} hidden={concealed}>
    {onBackToList && <button type="button" className="admin-back-to-list" onClick={onBackToList}>Volver a la lista de reportes</button>}
    <h2 id={`${ids}-title`} ref={heading} tabIndex={-1}>Detalle del reporte</h2>
    <section aria-labelledby={`${ids}-summary`}><h3 id={`${ids}-summary`}>Resumen</h3><dl className="admin-summary">
      <Item term="Motivo">{summary.reason}</Item>
      <Item term="Estado">{summary.status}</Item>
      <Item term="Revisión">{summary.priority ? 'Prioritaria (determinada por el servidor)' : 'Normal'}</Item>
      <Item term="Contexto">{summary.context}</Item>
      <Item term="Origen">{summary.source}</Item>
      <Item term="Creado"><When value={summary.createdAt} /></Item>
      {summary.reviewedAt && <Item term="Revisado"><When value={summary.reviewedAt} /></Item>}
    </dl></section>
    <section aria-labelledby={`${ids}-description`}><h3 id={`${ids}-description`}>Descripción del reporte</h3>{detail.details.trim() ? <p className="admin-text">{detail.details}</p> : <p className="admin-hint">Sin descripción.</p>}</section>
    <section aria-labelledby={`${ids}-participants`}><h3 id={`${ids}-participants`}>Participantes</h3><div className="admin-participants">
      <ParticipantCard title="Denunciante" user={summary.reporter} missing={`Sin denunciante registrado (origen: ${summary.source}).`} />
      <ParticipantCard title="Usuario reportado" user={summary.reported} missing="No informado." />
    </div></section>
    <History counters={summary.counters} />
    <Conversation detail={detail} renew={messageId => store.renewAudio(summary.id, messageId)} />
    <Decision detail={detail} />
    <Technical detail={detail} />
    <section aria-labelledby={`${ids}-actions`}><h3 id={`${ids}-actions`}>Acciones de moderación</h3>{pending ? <>
      <label>Notas (opcionales, se envían con cualquier decisión)<textarea maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <div className="admin-action-group"><h4>Desestimar</h4>{actionButton('dismissal')}{consequence('dismissal')}{actionButton('abusive-dismissal')}{consequence('abusive-dismissal')}</div>
      <fieldset className="admin-action-group"><legend>Sancionar al usuario reportado</legend>
        <label>Motivo de la sanción<input maxLength={255} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <label>Duración temporal (horas, solo para suspensión temporal)<input inputMode="numeric" value={hours} onChange={e => setHours(e.target.value)} /></label>
        {actionButton('TEMPORARY_BAN')}{consequence('TEMPORARY_BAN')}{actionButton('PERMANENT_BAN')}{consequence('PERMANENT_BAN')}
      </fieldset>
    </> : <p>Este reporte ya fue resuelto y no admite nuevas decisiones.</p>}</section>
    {error && <p role="alert">{error}</p>}
    {pending && confirmation && body && <Confirmation title={actionLabels[confirmation.action]} onCancel={() => setConfirmation(null)} onConfirm={() => { const c = confirmation; setConfirmation(null); void store.decide(c.action,c.body); }}>
      {affected(confirmation.action, detail)}
      <p>{consequences[confirmation.action]}</p>
      <dl>
        {typeof body.type === 'string' && <Item term="Duración">{body.type === 'TEMPORARY_BAN' ? `${String(body.durationHours)} horas` : 'Permanente'}</Item>}
        {typeof body.reason === 'string' && <Item term="Motivo de la sanción">{body.reason}</Item>}
        <Item term="Notas"><span className="admin-text">{typeof body.notes === 'string' ? body.notes : 'Sin notas'}</span></Item>
      </dl>
    </Confirmation>}
  </section>;
}
