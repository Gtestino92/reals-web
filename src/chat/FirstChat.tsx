import { PhoneVerificationBadge } from '../phone/PhoneVerificationBadge';
import { OutgoingMessage } from './OutgoingMessage';
import { useChatDraftHeight, useChatViewport } from './useChatViewport';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStartupDestination } from '../SessionLoading';
import type { SessionController } from '../auth/session';
import { ChatSession, type Delivery, type FirstChatClosure } from './ChatSession';
import { mutualExitDeadline, chatMessageText, policy } from './contracts';
import type { Message } from './contracts';
import { MessageAudio } from './MessageAudio';
import { MessageText } from './MessageText';
import { AudioComposer } from './AudioComposer';
import './chat.css';
import { ReplySwipe } from './ReplySwipe';
import { ReactionLane } from './ReactionLane';
import { ChatIcon } from './ChatIcon';
import { replyPreview, revealCitation, ReplyQuote } from './ReplyQuote';

import {
  ConfirmDialog,
  ChatMenu,
  submitChatOnEnter,
  TextSendButton,
  preserveTextDraftFocus,
  useTapDraftFocus,
  RecoveryButton,
  DeliveryRetryButton,
} from './ChatControls';
import { activityId } from '../notifications/activityPolicy';
import { usePresentedActivity } from '../notifications/usePresentedActivity';
import { SharedContactIndicator } from './SharedContactIndicator';
import { FavoriteSongDisclosure, readSongDismissals, storeSongDismissal } from './FavoriteSongDisclosure';
type DialogAction = 'mutual' | 'safety' | 'block';
export function FirstChat({ controller, matchId, chatId, onHome, preparing = false, onPrepared, onPreparationFailure }: {
  preparing?: boolean; onPrepared?: () => void;
  onPreparationFailure?: (failure: { message: string; retry: () => void; leave: () => void } | null) => void;
  controller: SessionController; matchId: string; chatId: string; onHome: (message?: string, closed?: FirstChatClosure) => void }) {
  const dirty = useRef(false), goHome = useRef(onHome);
  goHome.current = onHome;
  const [audioDirty,setAudioDirty] = useState(false), [audioEpoch,setAudioEpoch] = useState(0);
  const [session] = useState(() => new ChatSession(controller,matchId,chatId,controller.snapshot.account?.id ?? '',(message, closed) => { dirty.current = false; goHome.current(message, closed); }));
  const state = useSyncExternalStore(session.subscribe,session.getSnapshot);
  const starting = useStartupDestination((!preparing && !!state.chat) || !!state.error);
  useLayoutEffect(() => {
    if (preparing && state.foregroundVerified && document.visibilityState === 'visible' && state.chat &&
        !state.busy && !state.blocked && state.chat.myDecision === 'PENDING') onPrepared?.();
  }, [preparing, state.foregroundVerified, state.chat, state.busy, state.blocked, onPrepared]);
  useLayoutEffect(() => {
    if (preparing) onPreparationFailure?.(state.error && !state.busy ? {
      message: state.error, retry: () => void session.recover(), leave: () => goHome.current(),
    } : null);
  }, [preparing, session, state.error, state.busy, onPreparationFailure]);
  const [draft,setDraft] = useState(''), [reply,setReply] = useState<NonNullable<Message['replyTo']> | null>(null), [dialog,setDialog] = useState<DialogAction | null>(null), [now,setNow] = useState(Date.now()), [unseen,setUnseen] = useState(false);
  const guidanceKey = `reals.guidance.completed.${encodeURIComponent(session.me)}`;
  const readDismissals = (): string[] => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(guidanceKey) ?? '[]');
      return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string').slice(-32) : [];
    } catch { return []; }
  };
  const [dismissedGuidanceChat, setDismissedGuidanceChat] =
    useState<string | null>(() => {
      return readDismissals().includes(chatId) ? chatId : null;
    });
  // Independent of guidance and its dismissal; survives song replacement even when storage is denied.
  const [songDismissed, setSongDismissed] = useState(() => readSongDismissals(session.me).includes(chatId));

  const guidanceInfoDialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLElement>(null), timeline = useRef<HTMLOListElement>(null), nearBottom = useRef(true), text = useRef<HTMLTextAreaElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const composing = useRef(false), observedHeight = useRef(0);
  const { attach: setText, resize: resizeInput } = useChatDraftHeight(text, draft);
  // Ordinary taps on messages keep this chat's already focused draft (see useTapDraftFocus).
  const tapDraftFocus = useTapDraftFocus(text);
  useChatViewport(root, timeline, nearBottom, observedHeight, !preparing, resizeInput);
  useEffect(() => {
    const owner = controller.sessionSignal;
    session.start();
    const retire = () => session.dispose();
    if (owner?.aborted) { retire(); return; }
    owner?.addEventListener('abort', retire, { once: true });
    let live = true;
    queueMicrotask(() => { if (live) void session.refresh(); });
    const timer = window.setInterval(() => {
      setNow(Date.now());
      const snapshot = session.getSnapshot();
      if (document.visibilityState === 'visible' && (snapshot.chat || !snapshot.error)) void session.poll();
    },5000);
    const tick = window.setInterval(() => { setNow(Date.now()); if (document.visibilityState === 'visible') void session.checkExitTimeout(); },1000);
    const resume = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); void session.resume(); } else session.invalidateForeground(); };
    window.addEventListener('pagehide', session.concealContacts); document.addEventListener('visibilitychange',resume); window.addEventListener('online',session.online); window.addEventListener('offline',session.offline);
    if (navigator.onLine === false) session.offline();
    return () => { live = false; owner?.removeEventListener('abort', retire); session.dispose(); clearInterval(timer); clearInterval(tick); window.removeEventListener('pagehide', session.concealContacts); document.removeEventListener('visibilitychange',resume); window.removeEventListener('online',session.online); window.removeEventListener('offline',session.offline); };
  }, [session, controller]);
  useLayoutEffect(() => { if (!starting && !preparing) heading.current?.focus(); }, [starting, preparing]);
  useEffect(() => {
    if (state.audioAccess === 'RESTRICTED' && reply?.type === 'MESSAGE' && reply.messageType === 'AUDIO' && reply.senderId !== session.me) setReply(null);
  }, [state.audioAccess, reply, session]);
  const jumpToLatest = () => {
    nearBottom.current = true;
    const list = timeline.current;
    if (list) list.scrollTop = list.scrollHeight;
    setUnseen(false);
  };

  // Admission hands the immutable text and its captured reply to the queue; the composer is free at once.
  const sendText = () => {
    if (session.send(draft, reply)) {
      jumpToLatest();
      setDraft('');
      setReply(null);
    }
  };
  const editFailed = (delivery: Delivery) => {
    if (draft) return;
    const content = session.editFailed(delivery.clientMessageId);
    if (content === null) return;
    setDraft(content);
    // The restored draft carries exactly its own reply: none, or the original target while still eligible.
    setReply(delivery.quote && session.canSelectReply && session.replyAvailable(delivery.quote) ? { previewText: null, ...delivery.quote } : null);
    text.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const list = timeline.current;
    if (!list) return;
    if (nearBottom.current) { list.scrollTop = list.scrollHeight; setUnseen(false); } else setUnseen(true);
  }, [state.messages.length + state.deliveries.length, preparing]);
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); } }; window.addEventListener('beforeunload',warn); return () => window.removeEventListener('beforeunload',warn); }, []);
  const chat = state.chat, p = policy(chat,state.exits,now+state.offset), me = session.me, eligible = session.eligible, g = chat?.guidance;
  const guidanceDismissed =
    !!g?.completed && dismissedGuidanceChat === chatId;
  const showGuidanceInfo =
    !!g &&
    !g.completed &&
    g.progressionAction === 'COMPLETE' &&
    p.ordinary;
  usePresentedActivity(root, !preparing && !starting && chat?.status === 'ACTIVE' ? activityId('FIRST_CHAT', matchId, chatId) : null);
  const badgePartner = chat?.id === chatId && chat.matchId === matchId && session.me === controller.snapshot.account?.id &&
    !state.blocked && state.audioAccess !== 'RESTRICTED' ? chat.partner : null;
  const partner = chat?.partner.displayName.trim();
  // Only the latest authoritative GET discloses the song; local state can only withhold it.
  const disclosedSong = !songDismissed && chat?.id === chatId && chat.matchId === matchId && session.me === controller.snapshot.account?.id &&
    p.ordinary && !state.blocked && state.audioAccess !== 'RESTRICTED' ? chat.favoriteSong : undefined;
  const disabled = state.busy || state.blocked, ordinary = p.ordinary && !disabled;
  // Lifecycle actions other than safety wait for ordinary delivery to settle; the composer never does.
  const settled = ordinary && !session.deliveryActive;
  const textEnabled = session.canSendText && session.replyAvailable(reply) && !audioDirty;
  const decisionPanel=!p.pending && chat?.status==='ACTIVE' && chat.myDecision==='PENDING' && chat.partnerDecision==='APPROVED';
  const decisionTitle=useRef<HTMLHeadingElement>(null);
  const decisionDisabled=disabled || audioDirty || !p.decide || session.deliveryActive;
  const pausedTitle = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (!p.pending || dialog === 'safety' || dialog === 'block') return;
    setDialog(null);
    pausedTitle.current?.focus({ preventScroll: true });
  }, [p.pending?.id, preparing]);
  useEffect(()=>{if(p.decisionOnly && dialog && dialog!=='safety' && dialog!=='block'){setDialog(null);decisionTitle.current?.focus({preventScroll:true});}},[p.decisionOnly,dialog]);
  const canProgressGuidance = !!g && p.ordinary && g.canRequestNext && !g.completed && !g.myNextRequested &&
    (g.progressionAction === 'COMPLETE' || g.progressionAction === 'NEXT_QUESTION' || (g.progressionAction === null && g.questionOrdinal < g.maxQuestions));
  const deadline = chat ? Math.min(Date.parse(chat.timeoutAt), !p.decisionOnly && chat.inactivityExpiresAt ? Date.parse(chat.inactivityExpiresAt) : Infinity) : Infinity;
  const remaining = Math.max(0,Math.ceil((deadline-now-state.offset)/1000));
  const navigateQuote = (citation: { type: string; targetId: string } | null | undefined) => {
    return revealCitation(root.current, timeline.current, nearBottom, citation);
  };
  const beginReply = (target: Omit<NonNullable<Message['replyTo']>, 'previewText'>, previewText: string) => { setReply({ ...target,previewText }); text.current?.focus({ preventScroll: true }); };
  dirty.current = !!draft || state.deliveries.length > 0 || audioDirty;
  const suspended = state.deliveries[0]?.phase === 'failed' || state.deliveries[0]?.phase === 'uncertain';
  const exitSeconds = p.pending ? Math.max(0, Math.ceil((mutualExitDeadline(p.pending) - Math.max(now, Date.now()) - state.offset) / 1000)) : 0;
  if (preparing) return null;
  return <section ref={root} className="first-chat" aria-label="Primer chat">
    <div className="chat-chrome">
    <header className="chat-heading chat-heading-actions">
    <div className="chat-identity"><p className="chat-phase">PRIMER CHAT</p><div className="phone-badge-name"><h2 ref={heading} tabIndex={-1}>{chat?.partner.displayName ?? 'Cargando conversación…'}</h2>{badgePartner && <PhoneVerificationBadge key={badgePartner.userId} phoneVerified={badgePartner.phoneVerified} composer={text}/>}</div>
    {chat?.sharedContactRange && !state.blocked && state.audioAccess !== 'RESTRICTED' && !p.decisionOnly && remaining > 0 && <SharedContactIndicator key={JSON.stringify([me, chatId])} owner={me} chat={chatId} range={chat.sharedContactRange}/>}</div>
    {!p.decisionOnly && !p.pending && <button className={`chat-approve ${p.decide && !state.blocked && !audioDirty ? "chat-stable-control" : ""}`} aria-busy={!!state.decisionPending} disabled={decisionDisabled} onClick={() => { if(!decisionDisabled)void session.action('approve'); }}><span aria-live="polite">{state.decisionPending ? state.decisionPending==='approve'?'Aprobando…':'Rechazando…' : 'Aprobar chat'}</span></button>}
    <ChatMenu decisionOnly={p.decisionOnly || !!p.pending} actions={[
      ...(!decisionPanel && !p.pending ? [{ label: 'Rechazar chat', disabled: decisionDisabled, run: () => { if(!decisionDisabled)void session.action('reject'); } }] : []),
      ...(!p.decisionOnly && !p.pending ? [
        { label: 'Salida consensuada', disabled: !settled, run: () => setDialog('mutual') },
      ] : []),
      { label: 'Reportar por seguridad', disabled: disabled || !p.safety, run: () => setDialog('safety') },
      { label: 'Bloquear', disabled: disabled || !p.safety, run: () => setDialog('block') },
    ]}/></header>
    {state.error && !p.pending && !dialog && <p role="alert">{state.error} <RecoveryButton recovering={state.recovering} disabled={state.busy || state.retrying} onRecover={() => void session.recover()}/></p>}
    {chat && !p.pending && remaining <= 60 && <p role="status">{remaining ? `El plazo del chat termina en ${remaining} s.` : 'El plazo local terminó. Consultando el estado del servidor…'}</p>}
    {decisionPanel && <aside className="chat-panel chat-decision-card" aria-labelledby="chat-decision-title">
      <h3 ref={decisionTitle} id="chat-decision-title" tabIndex={-1}>{chat?.partner.displayName.trim() || 'La otra persona'} aprobó el chat.</h3>
      <p role="status">El chat está pausado mientras decidís. ¿Querés aprobar también?</p>
      <div className="chat-decision-actions"><button className="chat-decision-approve" aria-label="Aprobar" aria-busy={state.decisionPending==='approve'} disabled={decisionDisabled} onClick={()=>{if(!decisionDisabled)void session.action('approve');}}>{state.decisionPending==='approve'?'Aprobando…':'Aprobar'}</button><button aria-label="No aprobar" aria-busy={state.decisionPending==='reject'} disabled={decisionDisabled} onClick={()=>{if(!decisionDisabled)void session.action('reject');}}>{state.decisionPending==='reject'?'Rechazando…':'No aprobar'}</button></div>
    </aside>}
    {p.decisionOnly && audioDirty && <p role="status">Conservamos tu borrador de audio. <button onClick={()=>{setAudioEpoch(value=>value+1);setAudioDirty(false);}}>Descartar borrador de audio</button></p>}
      {g && !p.pending && !p.decisionOnly && !guidanceDismissed && (
        <div className="chat-guidance-viewport">
          <ReplySwipe
            mouseDoubleClick
            key={g.question.instanceId ?? g.question.text}
            enabled={session.canSelectReply && !audioDirty && !!g.question.instanceId}
            label="Responder pregunta"
            onReply={() => g.question.instanceId && beginReply(
              {
                type: 'GUIDANCE_QUESTION',
                targetId: g.question.instanceId,
              },
              g.question.text
            )}
          >
            <aside
              data-question-id={g.question.instanceId}
              data-progression-slot={g.completed ? undefined : (g.questionOrdinal >= g.maxQuestions || g.progressionAction === 'COMPLETE') ? 'complete' : 'next'}
              className="chat-panel chat-guidance"
              aria-label="Conversación guiada"
              onPointerDown={event => {
                if (
                  event.pointerType === 'touch' &&
                  text.current === document.activeElement &&
                  event.target instanceof Element &&
                  !event.target.closest('button')
                ) {
                  event.preventDefault();
                }
              }}
            >
              <div className="chat-guidance-copy">
                <p className="chat-guidance-ordinal">
                  Pregunta {g.questionOrdinal} de {g.maxQuestions}
                  {showGuidanceInfo && (
                    <button
                      type="button"
                      className="chat-guidance-info-button"
                      aria-label="Información sobre finalizar las preguntas"
                      aria-haspopup="dialog"
                      onClick={() => guidanceInfoDialog.current?.showModal()}
                    >
                      <svg
                        aria-hidden="true"
                        focusable="false"
                        viewBox="0 0 24 24"
                        width="18"
                        height="18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      >
                        <circle cx="12" cy="12" r="9"/>
                        <path d="M12 11v5"/>
                        <circle cx="12" cy="7.5" r=".8" fill="currentColor" stroke="none"/>
                      </svg>
                    </button>
                  )}
                </p>

                <p>{g.question.text}</p>

                {g.completed ? (
                  <p className="chat-guidance-state">
                    Etapa guiada completada.
                  </p>
                ) : g.myNextRequested && (
                  <p className="chat-guidance-state">
                    Esperando a {partner || 'la otra persona'} para continuar.
                  </p>
                )}
              </div>

              {canProgressGuidance && (
                <button
                  type="button"
                  className={`${g.progressionAction === 'COMPLETE'
                    ? 'chat-guidance-complete'
                    : 'chat-guidance-next'} ${!state.blocked && !audioDirty
                    ? 'chat-stable-control'
                    : ''}`}
                  aria-busy={state.guidancePending}
                  aria-label={g.progressionAction === 'COMPLETE'
                    ? 'Finalizar preguntas'
                    : 'Otra pregunta'}
                  disabled={!settled || audioDirty}
                  onMouseDown={event => preserveTextDraftFocus(event, text.current)}
                  onClick={() => void session.action('guidance')}
                >
                  {g.progressionAction === 'COMPLETE'
                    ? 'Finalizar'
                    : <ChatIcon name="next"/>}

                  {state.guidancePending && (
                    <span className="chat-visually-hidden" role="status">
                Solicitando avance…
              </span>
                  )}
                </button>
              )}

              {g.completed && (
                <button
                  type="button"
                  className="chat-icon-button"
                  aria-label="Ocultar preguntas disparadoras"
                  onClick={() => {
                    heading.current?.focus({ preventScroll: true });
                    setDismissedGuidanceChat(chatId);
                    try { localStorage.setItem(guidanceKey, JSON.stringify([...readDismissals().filter(id => id !== chatId), chatId].slice(-32))); } catch { /* Retain this view’s preference. */ }
                  }}
                >
                  <ChatIcon name="close"/>
                </button>
              )}
            </aside>
          </ReplySwipe>
        </div>
      )}
    {disclosedSong && <FavoriteSongDisclosure key={JSON.stringify([me, chatId, disclosedSong.videoId])} song={disclosedSong} draft={text} onDismiss={() => {
      if (document.activeElement !== text.current) heading.current?.focus({ preventScroll: true });
      setSongDismissed(true);
      storeSongDismissal(me, chatId);
    }}/>}
    {p.pending && <aside className="chat-panel chat-paused" aria-labelledby="paused-title">
      <h3 ref={pausedTitle} id="paused-title" tabIndex={-1}><ChatIcon name="pause"/>Conversación pausada</h3>
      <p>{p.pending.requesterUserId === me ? 'Esperando respuesta a tu solicitud de salida.' : `${partner || 'La otra persona'} propuso cerrar el chat de común acuerdo.`}</p>
      {exitSeconds > 0 && !p.expired ? <>
        <p><span role="timer">{Math.min(exitSeconds, remaining)} s</span> para responder. {p.pending.requesterUserId === me ? 'Si no hay respuesta, el chat se cerrará.' : 'Aceptar o rechazar cierra el chat.'}</p>
        {p.pending.responderUserId === me && <div className="chat-decision-actions">
          <button aria-busy={state.exitAction === 'acceptance'} disabled={disabled} onClick={() => void session.action('acceptance', undefined, p.pending?.id)}><span aria-live="polite">{state.exitAction === 'acceptance' ? 'Aceptando…' : 'Aceptar salida'}</span></button>
          <button aria-busy={state.exitAction === 'rejection'} disabled={disabled} onClick={() => void session.action('rejection', undefined, p.pending?.id)}><span aria-live="polite">{state.exitAction === 'rejection' ? 'Rechazando…' : 'Rechazar salida'}</span></button>
        </div>}
      </> : <p role="status">{p.expired && exitSeconds > 0 ? 'Verificando el plazo de la conversación…' : 'Cerrando conversación…'}</p>}
      {state.error && !dialog && <p role="alert">{state.error} <RecoveryButton recovering={state.recovering} disabled={state.busy || state.retrying} onRecover={() => void session.recover()}/></p>}
    </aside>}
    {state.historyLimited && <p>Se cargaron los últimos 500 mensajes. El servidor no ofrece acceso a páginas anteriores.</p>}
    </div>
    <div className="chat-history">
    <ol className="chat-timeline" aria-label="Mensajes" ref={timeline} {...tapDraftFocus} onScroll={() => { const l = timeline.current; if (l && (observedHeight.current === 0 || observedHeight.current === l.clientHeight)) nearBottom.current = l.scrollHeight-l.scrollTop-l.clientHeight < 100; if (nearBottom.current) setUnseen(false); }}>
      {state.messages.map((m, index, messages) => <li data-message-id={m.id} key={m.id} className={`chat-message-row ${m.senderId === me ? 'outgoing' : 'incoming'}${messages[index - 1]?.senderId === m.senderId ? ' chat-message-continuation' : ''}`}>
        <ReplySwipe enabled={session.canSelectReply && !audioDirty && m.senderId !== me && ((m.messageType === 'TEXT' && !!m.content) || (m.messageType === 'AUDIO' && !!m.audio))} label={`Responder mensaje de ${chat?.partner.displayName ?? 'tu match'}`} onReply={() => beginReply({ type: 'MESSAGE', targetId: m.id, senderId: m.senderId, messageType: m.messageType, audioDurationMillis: m.audio?.durationMillis ?? null }, m.messageType === 'AUDIO' ? 'Mensaje de audio' : m.content ?? '')}><article className={m.senderId === me ? 'chat-message outgoing' : 'chat-message incoming'}>
        {m.replyTo && <blockquote className="chat-quote"><ReplyQuote navigate={() => navigateQuote(m.replyTo)} {...replyPreview(m.replyTo,me,chat?.partner.userId,chat?.partner.displayName)}/></blockquote>}
        {m.messageType === 'TEXT' && m.content ? <MessageText content={m.content}/> : m.messageType === 'AUDIO' && m.audio ? <MessageAudio source={m.audio.url} durationMillis={m.audio.durationMillis} refresh={() => session.renewAudio(m.id)} draft={text}/> : <p>Mensaje no compatible.</p>}
        <time dateTime={m.sentAt}>{new Date(m.sentAt).toLocaleTimeString('es-AR',{ hour: '2-digit',minute:'2-digit' })}</time>
        </article></ReplySwipe>
        {m.senderId === me ? m.reactionType && <span className="chat-received-heart" role="img" aria-label={(partner || 'La otra persona') + ' reaccionó con corazón'}><ChatIcon name="heart"/></span> : <ReactionLane pending={state.reactions[m.id] === 'pending'} failed={state.reactions[m.id] === 'error'} confirmed={m.reactionType === 'HEART'} eligible={eligible.has(m.id)} disabled={!ordinary || audioDirty} react={() => session.react(m.id)}/>}
      </li>)}
      {state.deliveries.map((d, index) => {
        // Only the head can block dispatch, so only the head offers retry or edit.
        const head = index === 0, quote = d.quote;
        return <OutgoingMessage key={d.key} verifying={head && state.retrying} navigate={() => navigateQuote(quote)} message={d} continuation={index > 0 || state.messages.at(-1)?.senderId === me} quote={quote ? replyPreview({ previewText: null, ...quote },me,chat?.partner.userId,partner) : null}>
          {head && (d.phase === 'failed' || d.phase === 'uncertain') && d.retryable && state.audioAccess !== 'RESTRICTED' && <DeliveryRetryButton retrying={state.retrying} disabled={state.busy || state.recovering || !p.ordinary} onRetry={() => void session.retry()}/>}
          {head && d.phase === 'failed' && !d.ambiguous && d.kind === 'text' && <button disabled={disabled || state.retrying || !!draft} title={draft ? 'Enviá o borrá el mensaje actual para editar este envío.' : undefined} onClick={() => editFailed(d)}>Editar borrador</button>}
          {((d.phase === 'failed' && !d.ambiguous) || d.phase === 'preparing' || (d.phase === 'queued' && suspended)) && <button disabled={state.retrying} onClick={() => session.discard(d.clientMessageId)}>{d.phase === 'failed' ? 'Descartar envío' : 'Cancelar envío'}</button>}
        </OutgoingMessage>;
      })}
    </ol>
    {unseen && <button className="chat-new-messages" onClick={() => { const l = timeline.current; if (l) l.scrollTop=l.scrollHeight; nearBottom.current=true; setUnseen(false); }}>Ver mensajes nuevos</button>}
    </div>
    {/* Hide ordinary composition while retaining draft ownership and delivery reconciliation. */}
    <form hidden={p.decisionOnly || !!p.pending} className="chat-composer" onSubmit={e => { e.preventDefault(); if (textEnabled && !composing.current && chatMessageText(draft)) sendText(); }}>
      {!session.hasCapacity && <p className="chat-composer-error" role="status">Hay demasiados mensajes pendientes. Esperá a que se envíen; conservamos tu borrador.</p>}
      {reply && <aside className="chat-reply-preview" aria-label="Respuesta seleccionada"><ReplyQuote {...replyPreview(reply,me,chat?.partner.userId,chat?.partner.displayName)}/><button type="button" className="chat-icon-button" aria-label="Quitar respuesta" onMouseDown={event => preserveTextDraftFocus(event, text.current)} onClick={() => setReply(null)}><ChatIcon name="close"/></button></aside>}
      <AudioComposer key={audioEpoch} textDraft={text} textConfirmationVersion={state.textConfirmationVersion} policy={session.audioPolicy} quotaUnsettled={state.audioAccess === 'RESTRICTED' || state.deliveries.some(d => d.kind === 'audio')} writeUnverified={state.blocked || state.recovering} disabled={state.blocked && !state.transientReadFailure || !p.ordinary || state.busy || dialog !== null} capacity={session.audioCapacity} onDirtyChange={setAudioDirty}
        onSend={(file, duration) => { const admitted = !!session.send('', reply, file, duration); if (admitted) { setReply(null); jumpToLatest(); } return admitted; }}
        reserve={() => { const reserved = session.reserveAudio(reply); if (reserved) { setReply(null); jumpToLatest(); } return reserved; }}>{microphone => <>
        {!!draft && !chatMessageText(draft) && <p>Usá texto sin caracteres de control. Máximo 1000 caracteres.</p>}
        <div className="chat-composer-row">
      <label className="chat-visually-hidden" htmlFor="chat-draft">Mensaje</label><textarea placeholder="Mensaje" id="chat-draft" ref={setText} maxLength={1000} value={draft} onChange={e => setDraft(e.target.value)} disabled={!p.ordinary || state.blocked || audioDirty} rows={1}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onBlur={() => { composing.current = false; }}
        onKeyDown={event => submitChatOnEnter(event, composing.current, textEnabled && chatMessageText(draft))}/>{microphone}<TextSendButton draft={text} className="chat-icon-button chat-send" disabled={!textEnabled || !chatMessageText(draft)}><ChatIcon name="send"/></TextSendButton></div><span className="chat-character-count">{draft.length}/1000</span>
      </>}</AudioComposer>
    </form>
    {dialog && ((!p.decisionOnly && !p.pending) || dialog==='safety' || dialog==='block') && <ConfirmDialog kind={dialog} busy={state.busy} pending={dialog === 'mutual' ? state.exitAction === 'mutual' : state.busy} disabled={state.blocked} feedback={state.error && <p role="alert">{state.error} <RecoveryButton recovering={state.recovering} disabled={state.busy || state.retrying} onRecover={() => void session.recover()}/></p>} close={() => setDialog(null)} confirm={body => { void (async () => { await session.action(dialog,body); if (!session.getSnapshot().error) setDialog(current => current === dialog ? null : current); })(); }}/> }
    {showGuidanceInfo && (
      <dialog
        ref={guidanceInfoDialog}
        className="chat-confirm-dialog"
        aria-labelledby="guidance-info-title"
      >
        <h3 id="guidance-info-title">
          ¿Por qué finalizar las preguntas?
        </h3>

        <p>
          Las preguntas disparadoras están pensadas para
          ayudarlos a conocerse. Cuando ambos finalicen esta
          etapa, podrán ocultar las preguntas y seguir
          conversando libremente.
        </p>

        <p>
          Esto no finaliza el chat ni implica aprobarlo.
        </p>

        <div className="chat-confirm-actions">
          <button
            type="button"
            className="chat-confirm-primary"
            onClick={() => guidanceInfoDialog.current?.close()}
          >
            Entendido
          </button>
        </div>
      </dialog>
    )}
  </section>;
}
