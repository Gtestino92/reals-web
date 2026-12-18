import { OutgoingMessage } from './OutgoingMessage';
import { useChatDraftHeight, useChatViewport } from './useChatViewport';
import { activityId } from '../notifications/activityPolicy';
import { usePresentedActivity } from '../notifications/usePresentedActivity';
import type { HomeNavigation } from '../home/useHomeNavigation';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useCallback, type ComponentProps } from 'react';
import type { SessionController } from '../auth/session';
import { SecondChatSession, type SecondChatEntryIntent, type SecondChatTerminal } from './SecondChatSession';
import { unresolvedNotice, type Delivery } from './deliveryQueue';
import { PartnerProfile } from '../scheduling/PartnerProfile';
import { stopAudioWithin } from './MessageAudio';
import { secondPresentation } from './secondContracts';
import { chatMessageText, type Message } from './contracts';
import { AudioComposer } from './AudioComposer';
import { MessageAudio } from './MessageAudio';
import { MessageText } from './MessageText';
import { ReplySwipe } from './ReplySwipe';
import { ReplyQuote, revealCitation, replyPreview } from './ReplyQuote';
import { ReactionLane } from './ReactionLane';
import { ChatMenu, ConfirmDialog, ConfirmDialogActions, submitChatOnEnter, TextSendButton, preserveTextDraftFocus, useTapDraftFocus, RecoveryButton, DeliveryRetryButton } from './ChatControls';
import { ChatIcon } from './ChatIcon';
import { SecondChatLoading } from './SecondChatLoading';
import { acknowledgeCompletionCoachmark, completionCoachmarkAcknowledged } from './completionCoachmark';
import { useStartupDestination } from '../SessionLoading';
import './chat.css';
const endedCopy: Record<string,string> = {
  SECOND_CHAT_MUTUAL_COMPLETION: 'Finalizaron el chat de común acuerdo.', SECOND_CHAT_PARTNER_INACTIVITY: 'El chat terminó por falta de respuesta.',
  SECOND_CHAT_NO_CONVERSATION_STARTED: 'El chat terminó porque no comenzaron a conversar.', SECOND_CHAT_NO_SHOW: 'La otra persona no se presentó.',
  SECOND_CHAT_ABSOLUTE_TIMEOUT: 'Terminó el tiempo del segundo chat.',
};
function absoluteCountdownCopy(remainingSeconds: number) {
  const inSeconds = remainingSeconds <= 60;
  const amount = inSeconds ? remainingSeconds : Math.ceil(remainingSeconds / 60);
  const unit = inSeconds ? 'segundo' : 'minuto';
  return `El segundo chat termina en ${amount} ${unit}${amount === 1 ? '' : 's'}.`;
}
function ResolutionDialog({ kind, partner, ...actions }: { kind: 'completion' | 'inactivity'; partner: string | undefined } & Pick<ComponentProps<typeof ConfirmDialogActions>, 'busy' | 'disabled' | 'feedback' | 'pendingLabel' | 'close' | 'confirm'>) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); },[]);
  return <dialog className="chat-confirm-dialog" ref={ref} aria-labelledby="second-resolution-title" onCancel={e => { e.preventDefault(); if (!actions.busy) actions.close(); }}>
    <h3 id="second-resolution-title">{kind === 'completion' ? 'Finalizar de común acuerdo' : 'Reclamar falta de respuesta'}</h3>
    <p>{partner || 'La otra persona'} tendrá un minuto para {kind === 'completion' ? 'confirmar. Pueden seguir conversando. Si alguien envía un mensaje, la solicitud se cancela.' : 'responder. Si alguien envía un nuevo mensaje, el reclamo se cancela.'}</p>
    <ConfirmDialogActions {...actions} backLabel="Cancelar" label={kind === 'completion' ? 'Enviar solicitud' : 'Enviar reclamo'}/>
  </dialog>;
}
export function SecondChat({ controller, connectionId, matchId, active = true, onHome, navigation, entryIntent, partnerName, restoredSession }: { controller: SessionController; active?: boolean; connectionId: string; matchId: string; onHome: (message?: string, terminal?: SecondChatTerminal | null) => void; navigation?: HomeNavigation; entryIntent?: SecondChatEntryIntent | undefined; partnerName?: string | null | undefined; restoredSession?: SecondChatSession | undefined }) {
  const identity = useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  const [owner] = useState(() => ({ id: identity.account?.id, controller }));
  if (identity.phase !== 'ready' || identity.account?.id !== owner.id || controller !== owner.controller) return null;
  return <SecondChatView active={active} key={JSON.stringify([connectionId,matchId])} controller={controller} connectionId={connectionId} matchId={matchId} onHome={onHome} entryIntent={entryIntent} partnerName={partnerName} restoredSession={restoredSession} {...(navigation ? { navigation } : {})}/>;
}
function SecondChatView({ controller, connectionId, matchId, active = true, onHome, navigation, entryIntent, partnerName, restoredSession }: { controller: SessionController; active?: boolean; connectionId: string; matchId: string; onHome: (message?: string, terminal?: SecondChatTerminal | null) => void; navigation?: HomeNavigation; entryIntent?: SecondChatEntryIntent | undefined; partnerName?: string | null | undefined; restoredSession?: SecondChatSession | undefined }) {
  const [session] = useState(() => restoredSession ?? new SecondChatSession(controller,connectionId,matchId,controller.snapshot.account?.id ?? '',partnerName));
  const state = useSyncExternalStore(session.subscribe,session.getSnapshot);
  const [,tick] = useState(0), [draft,setDraft] = useState(''), [reply,setReply] = useState<NonNullable<Message['replyTo']> | null>(null);
  const [audioDirty,setAudioDirty] = useState(false), [audioEpoch] = useState(0), [dialog,setDialog] = useState<'completion' | 'inactivity' | 'safety' | 'block' | null>(null);
  const [unseen,setUnseen] = useState(false), [coachmark,setCoachmark] = useState<string | null>(null);
  const coach = useRef<{ previous: boolean | null; shown: boolean }>({ previous: null, shown: false });
  const root = useRef<HTMLElement>(null), observedHeight = useRef(0), timeline = useRef<HTMLOListElement>(null), atBottom = useRef(true), input = useRef<HTMLTextAreaElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const composing = useRef(false);
  const lease = useRef(0);
  // StrictMode replay must not dispose the freshly verified restoration snapshot.
  // A real unmount retires the session in the next microtask; listeners/timers stop now.
  useEffect(() => {
    const epoch = ++lease.current;
    session.start();
    const owner = controller.sessionSignal;
    const retire = () => session.dispose();
    if (owner?.aborted) { retire(); return; }
    owner?.addEventListener('abort',retire,{once:true});
    // Defer until setup survives StrictMode cleanup, before consuming the one-shot intent.
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) { if (entryIntent) void session.openFromUserAction(entryIntent); else if (!restoredSession || !session.getSnapshot().status) void session.refresh(); } });
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void session.poll(); },2500);
    const clock = window.setInterval(() => tick(v => v+1),500);
    const resume = () => { session.invalidateForeground(); if (document.visibilityState === 'visible') { tick(v => v+1); void session.resume(); } };
    window.addEventListener('online',session.online); window.addEventListener('offline',session.offline);
    if (navigator.onLine === false) session.offline();
    document.addEventListener('visibilitychange',resume);
    return () => { cancelled = true; owner?.removeEventListener('abort',retire); clearInterval(timer); clearInterval(clock); window.removeEventListener('online',session.online); window.removeEventListener('offline',session.offline); document.removeEventListener('visibilitychange',resume); queueMicrotask(() => { if (lease.current === epoch) session.dispose(); }); };
  },[session]);
  const s = state.status, p = session.rules, now = session.now;
  const presentation = secondPresentation(s,now);
  // The full loading presentation covers initial preparation only. Once this view has presented the chat,
  // later reads (polls, recovery, lifecycle reconciliation, explicit Join) keep the chat chrome mounted.
  const presented = useRef(false);
  const loading = !presented.current && !state.returnHome && !state.error && presentation !== 'terminal-unavailable' && !(p.active && p.expired) &&
    (!s || state.entryPending || (p.readable && !state.historyReady));
  useLayoutEffect(() => { if (!loading) presented.current = true; });
  const starting = useStartupDestination(!loading);
  const historyVisible = p.readable && state.historyReady && !state.returnHome && !loading;
  // Readable but not yet verified history (for example after Join or during reconciliation) stays hidden.
  const historyPending = !loading && p.readable && !state.historyReady && !state.returnHome && !state.error;
  const headingFocused = useRef(false);
  useLayoutEffect(() => {
    if (!starting && !loading && !headingFocused.current && heading.current) {
      headingFocused.current = true;
      heading.current.focus({ preventScroll: true });
    }
  },[loading, starting]);
  // Partner profile: an explicit, in-place surface over the same session (no Join, no new
  // session, no history entry). Backend authorizes /visual-profile for a non-closed connection;
  // the chat must still be live here, and the profile is concealed as soon as it is not.
  const [profileOpen,setProfileOpen] = useState(false);
  const profileAvailable = p.active && !p.expired && historyVisible && !state.returnHome && state.audioAccess !== 'RESTRICTED';
  const showProfile = profileOpen && profileAvailable;
  const profileMenuTrigger = useRef<HTMLButtonElement>(null), timelinePosition = useRef<number | null>(null), pagePosition = useRef(0), profileShown = useRef(false);
  useEffect(() => { if (profileOpen && !profileAvailable) setProfileOpen(false); },[profileOpen,profileAvailable]);
  useLayoutEffect(() => {
    const page = document.scrollingElement ?? document.documentElement;
    // The profile scrolls with the document; it starts at the top and never moves the chat's own offset.
    if (showProfile) { profileShown.current = true; page.scrollTop = 0; return; }
    if (!profileShown.current) return;
    profileShown.current = false;
    page.scrollTop = pagePosition.current;
    // A hidden timeline loses its scroll offset; restore the reading position and return focus.
    const list = timeline.current, position = timelinePosition.current;
    timelinePosition.current = null;
    if (list && position !== null) { if (atBottom.current) list.scrollTop = list.scrollHeight; else list.scrollTop = position; }
    profileMenuTrigger.current?.focus({ preventScroll: true });
  },[showProfile]);
  usePresentedActivity(root, p.active && historyVisible && !showProfile ? activityId('SECOND_CHAT_AVAILABLE', connectionId, s?.scheduledAt) : null);
  const writable = p.writable && !state.blocked, ordinary = writable && !state.busy && !audioDirty;
  // Lifecycle actions other than safety wait for every admitted intent to settle; the composer never does.
  const pendingDelivery = state.deliveries.length > 0, settled = ordinary && !pendingDelivery;
  const suspended = state.deliveries[0]?.phase === 'failed' || state.deliveries[0]?.phase === 'uncertain';
  const textEnabled = session.canSendText && session.replyAvailable(reply) && !audioDirty;
  const canHome = session.canReturnHome;
  const terminalDelivery = presentation === 'terminal-unavailable' && pendingDelivery ? unresolvedNotice(state.deliveries) : '';
  // An ended chat can no longer send a draft or recording; only unresolved delivery still deserves a warning.
  // Once the session has retired for an authoritative transition, leaving is never questioned.
  const unsent = (draft || audioDirty) && presentation !== 'terminal-readable' && presentation !== 'terminal-unavailable';
  const confirmLeave = () => !!state.returnHome || session.canReturnHome && (!(unsent || pendingDelivery) ||
    window.confirm(terminalDelivery ? `${terminalDelivery} ¿Querés salir y descartar el envío pendiente?` : 'Hay un borrador o envío pendiente. ¿Querés salir y descartarlo?'));
  // Terminal evidence is passed only when the lifecycle outcome is authoritatively known.
  const returnWith = (message?: string) => { const terminal = session.terminalEvidence; if (terminal) onHome(message, terminal); else if (message === undefined) onHome(); else onHome(message); };
  const leave = () => returnWith(terminalDelivery ? `Este segundo chat ya no está disponible. ${terminalDelivery}` : undefined);
  const home = () => { if (confirmLeave()) leave(); };
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => { if (!state.returnHome && (!session.canReturnHome || unsent || pendingDelivery || state.busy)) e.preventDefault(); };
    window.addEventListener('beforeunload',unload);
    return () => { window.removeEventListener('beforeunload',unload); };
  });
  const exitPolicy = useRef<{ canLeave: () => boolean; leave: () => void }>({ canLeave: () => false, leave: () => {} });
  const profileBack = useRef<() => boolean>(() => false);
  profileBack.current = () => { if (!showProfile) return false; setProfileOpen(false); return true; };
  exitPolicy.current = { canLeave: confirmLeave, leave };
  const register = navigation?.registerSecondChat;
  useLayoutEffect(() => register?.({ canLeave: () => exitPolicy.current.canLeave(), leave: () => exitPolicy.current.leave(), back: () => profileBack.current() }),[register]);
  const returned = useRef(false);
  // Before paint: the retired session is already emptied, so a passive effect would flash it for a frame.
  useLayoutEffect(() => { if (state.returnHome && !returned.current) { returned.current = true; returnWith(state.returnHome); } },[state.returnHome,onHome,session]);
  useEffect(() => {
    if (presentation === 'terminal-unavailable' && !pendingDelivery && !state.busy && !returned.current) { returned.current = true; returnWith('Este segundo chat ya no est\u00e1 disponible.'); }
  },[presentation,state.busy,pendingDelivery,onHome,session]);
  useEffect(() => { session.checkAbsoluteExpiry(); },[session,now,state.busy]);
  useEffect(() => {
    if (state.audioAccess === 'RESTRICTED' && reply?.type === 'MESSAGE' && reply.messageType === 'AUDIO' && reply.senderId !== session.me) setReply(null);
  }, [state.audioAccess, reply, session]);
  const jumpToLatest = () => {
    atBottom.current = true;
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
    input.current?.focus({ preventScroll: true });
  };
  const coachChat = s?.chatId ?? null;
  // Shown on an observed eligibility transition; an acknowledgement is persisted per account and chat.
  useEffect(() => { if (!historyVisible) return; const c = coach.current; if (!c.shown && c.previous === false && p.completion && coachChat && !completionCoachmarkAcknowledged(session.me,coachChat)) { c.shown = true; setCoachmark(coachChat); } c.previous = p.completion; },[historyVisible,p.completion,coachChat,session]);
  const acknowledgeCoachmark = () => { acknowledgeCompletionCoachmark(session.me,coachmark); setCoachmark(null); };
  useLayoutEffect(() => { const list = timeline.current; if (list && atBottom.current) list.scrollTop = list.scrollHeight; else if (list) setUnseen(true); },[state.messages.length + state.deliveries.length,historyVisible]);
  const { attach: setInput, resize: resizeInput } = useChatDraftHeight(input, draft);
  useChatViewport(root, timeline, atBottom, observedHeight, historyVisible, resizeInput, showProfile);
  // Ordinary taps on messages and on the request panel keep this chat's already focused draft (see useTapDraftFocus).
  const tapDraftFocus = useTapDraftFocus(input);
  const partner = state.partnerName?.trim();
  // Temporary write gates keep the active compose draft mounted. Ending the
  // conversation releases local media; the session owns delivery reconciliation.
  useEffect(() => { if (!p.active || p.expired) setAudioDirty(false); },[p.active,p.expired]);
  const boundaryKey = useRef('');
  useEffect(() => {
    if (!s) return;
    const deadlines = [s.absoluteExpiresAt,s.entryClosesAt,s.readOnlyUntil,s.activeResolutionRequest?.expiresAt,s.activeNoShowClaim?.expiresAt,s.inactivityClosesAt,s.mutualCompletionCooldownUntil];
    const key = deadlines.filter((value): value is string => !!value && now >= Date.parse(value)).join('|');
    if (key !== boundaryKey.current) { boundaryKey.current = key; if (key) void session.refresh(); }
  },[s,now,session]);
  const request = p.pending ?? p.claim, seconds = (time: string) => Math.max(0,Math.ceil((Date.parse(time)-now)/1000));
  const absoluteRemainingSeconds = s ? seconds(s.absoluteExpiresAt) : null;
  const absoluteDeadlineElapsed = p.expired || absoluteRemainingSeconds === 0;
  const me = session.me, eligible = session.eligible;
  const navigateQuote = (citation: { type: string; targetId: string } | null | undefined) => {
    return revealCitation(root.current, timeline.current, atBottom, citation);
  };
  const safety = p.active && !p.expired && !state.busy;
  const safetyOpening = useRef(0);
  const safetyChat = useRef(s?.chatId);
  const [verification,setVerification] = useState<'checking' | 'ready' | 'failed'>('checking');
  const openSafety = async (kind: 'safety' | 'block') => {
    const opening = ++safetyOpening.current;
    safetyChat.current = s?.chatId;
    setDialog(kind);
    setVerification('checking');
    const verified = await session.prepareSafety();
    if (opening === safetyOpening.current) setVerification(verified ? 'ready' : 'failed');
  };
  const closeSafety = useCallback(() => {
    safetyOpening.current++;
    session.cancelSafetyVerification();
    setDialog(null);
  }, [session]);
  const safetyDialog = dialog === 'safety' || dialog === 'block';
  // A resolution dialog stays stable while its request is pending and closes in the same render that
  // installs an authoritative state no longer offering it (its request, another outcome, or the end).
  // A rejected request keeps it open with its feedback. Safety dialogs close on the Home return.
  const resolutionOffered = dialog !== 'completion' && dialog !== 'inactivity' || p[dialog];
  const shownDialog = p.active && !p.expired && !state.returnHome && resolutionOffered && (!safetyDialog || safetyChat.current === s?.chatId) ? dialog : null;
  useEffect(() => {
    if (!dialog || shownDialog) return;
    if (safetyDialog) closeSafety();
    else setDialog(null);
  }, [dialog, shownDialog, safetyDialog, closeSafety]);
  // A completion dialog opened while this composer owned focus returns it once, only after the user's own
  // Cancelar/Escape or after the authoritative acknowledgement of this user's own submitted request (no failure
  // recorded). An unsolicited withdrawal (polling, a partner action, a deadline), a failed, ambiguous or obsolete
  // action, a hidden document, a terminal transition, concealment or unmount never restores it. The remaining guards
  // require the same mounted, enabled draft of the same writable chat and that nothing else took focus. Inactivity
  // claims keep native dialog focus. One focus call, never a timer or a poll.
  const completionShown = shownDialog === 'completion';
  const completionReturn = useRef<{ draft: HTMLTextAreaElement; chat: string | null | undefined; intent: 'cancel' | 'submit' | null } | null>(null);
  const completionIntent = (intent: 'cancel' | 'submit') => { if (completionReturn.current) completionReturn.current.intent = intent; };
  useLayoutEffect(() => {
    if (completionShown) {
      // Layout effects run before the dialog's showModal(), so focus has not moved yet.
      const draft = input.current;
      completionReturn.current = draft && draft.ownerDocument.activeElement === draft ? { draft, chat: s?.chatId, intent: null } : null;
      return;
    }
    const owned = completionReturn.current, draft = input.current, active = document.activeElement;
    completionReturn.current = null;
    const acknowledged = owned?.intent === 'submit' && !state.error && !state.diagnostic &&
      p.pending?.type === 'MUTUAL_COMPLETION' && p.pending.requesterUserId === me;
    if (owned && (owned.intent === 'cancel' || acknowledged) && document.visibilityState === 'visible' &&
      draft === owned.draft && draft.isConnected && !draft.disabled && owned.chat === s?.chatId &&
      writable && p.active && !p.expired && !showProfile && !state.returnHome && !root.current?.hidden &&
      (!active || active === document.body)) draft.focus({ preventScroll: true });
  }, [completionShown]);
  const error = state.error && <p role="alert">{state.error} <RecoveryButton recovering={state.recovering} disabled={state.busy || state.retrying} onRecover={() => void session.recover()}/></p>;
  // Temporary write gates (an elapsed request or claim awaiting authoritative status) keep the composer mounted.
  const temporarilyRestricted = p.active && !p.expired && !p.writable;
  const requestElapsed = !!request && !seconds(request.expiresAt);
  // The session ignores repeated submissions while a lifecycle write is in flight.
  const confirmAction = (kind: NonNullable<typeof dialog>, body?: unknown) => { void session.action(kind,body); };
  const openProfile = () => {
    if (!profileAvailable || dialog) return;
    timelinePosition.current = timeline.current?.scrollTop ?? null;
    pagePosition.current = (document.scrollingElement ?? document.documentElement).scrollTop;
    // No background playback while the conversation is concealed.
    stopAudioWithin(root.current);
    setProfileOpen(true);
  };
  const safetyMenu = (fromProfile: boolean) => <ChatMenu decisionOnly={false} triggerRef={fromProfile ? undefined : profileMenuTrigger} actions={[
    ...(!fromProfile && profileAvailable ? [{ label: 'Ver perfil', disabled: dialog !== null, run: openProfile }] : []),
    ...(!fromProfile && p.completion ? [{ label: 'Finalizar de común acuerdo', disabled: !settled, run: () => setDialog('completion') }] : []),
    { label: 'Reportar por seguridad', disabled: !safety, run: () => { if (fromProfile) setProfileOpen(false); void openSafety('safety'); } },
    { label: 'Bloquear', disabled: !safety, run: () => { if (fromProfile) setProfileOpen(false); void openSafety('block'); } },
  ]}/>;
  if (state.returnHome) return null;
  if (loading) return <SecondChatLoading partnerName={state.partnerName}/>;
  return <><section ref={root} hidden={showProfile} inert={showProfile} className="first-chat second-chat" aria-label="Segundo chat">
    <div className="chat-chrome">
    <header className="chat-heading chat-heading-actions second-chat-heading"><div className="chat-identity">{state.partnerName && <p className="chat-phase">SEGUNDO CHAT</p>}<h2 ref={heading} tabIndex={-1}>{state.partnerName || 'Segundo chat'}</h2></div>{historyVisible && p.active && !p.expired && safetyMenu(false)}</header>
    {canHome && <button onClick={home}>Volver a Inicio</button>}
    {state.notice && <p role="status">{state.notice}</p>}
    {!shownDialog && error}
    {coachmark !== null && coachmark === coachChat && <aside className="chat-panel">Ya podés proponer finalizar de común acuerdo desde las opciones del chat. <button type="button" onPointerDown={event => preserveTextDraftFocus(event, input.current)} onMouseDown={event => preserveTextDraftFocus(event, input.current)} onClick={acknowledgeCoachmark}>Entendido</button></aside>}
    {s && presentation === 'pre-entry' && <aside className="chat-panel"><h3>{now < Date.parse(s.scheduledAt) ? 'Todavía no está disponible' : now >= Date.parse(s.entryClosesAt) ? 'Segundo chat vencido' : 'Entrada al segundo chat'}</h3><p>{now < Date.parse(s.scheduledAt) ? `El segundo chat abre a las ${new Date(s.scheduledAt).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})}.` : now >= Date.parse(s.entryClosesAt) ? 'La ventana para entrar terminó.' : 'Entrar registra tu asistencia.'}</p>{p.canJoin && <button aria-busy={state.entryPending} disabled={state.busy || state.blocked} onClick={() => void session.join()}>{state.entryPending ? 'Entrando…' : 'Entrar al segundo chat'}</button>}</aside>}
    {s && historyVisible && presentation === 'waiting' && <aside className="chat-panel"><h3>Esperando a {partner || 'la otra persona'}</h3>{s.myAttendanceStatus === 'LATE' && <p>Llegaste tarde.</p>}<p>Podés mandar mensajes mientras esperás.</p>{p.noShow && <button disabled={!settled} onClick={() => void session.action('no-show')}>{partner || 'La otra persona'} no se presentó</button>}{state.pendingAction === 'no-show' && <p role="status">Enviando reclamo…</p>}{p.cutoff && <p>La ventana para entrar terminó. Podés volver a Inicio.</p>}</aside>}
    {historyVisible && request && <aside className="chat-panel" {...tapDraftFocus}><h3>{request.type === 'MUTUAL_COMPLETION' ? request.requesterUserId === me ? 'Cierre propuesto' : 'Te propusieron finalizar' : request.type === 'PARTNER_INACTIVITY' ? request.responderUserId === me ? 'Respondé para mantener el chat' : 'Reclamo por falta de respuesta' : 'Reclamo por ausencia pendiente'}</h3><p>{seconds(request.expiresAt) ? `Quedan ${seconds(request.expiresAt)}s.` : p.expiredCompletion ? 'La solicitud venció.' : 'La solicitud venció. Actualizando estado…'}</p>{!requestElapsed && request.type !== 'PARTNER_NO_SHOW' && <p>Pueden seguir conversando; un nuevo mensaje cancela la solicitud.</p>}{request.type === 'MUTUAL_COMPLETION' && request.responderUserId === me && <>{!requestElapsed && <><button disabled={!settled} onMouseDown={event => preserveTextDraftFocus(event, input.current)} onClick={() => void session.action('ACCEPTED')}>Finalizar el chat</button><button disabled={!settled} onMouseDown={event => preserveTextDraftFocus(event, input.current)} onClick={() => void session.action('REJECTED')}>Seguir conversando</button></>}{(state.pendingAction === 'ACCEPTED' || state.pendingAction === 'REJECTED') && <p role="status">{state.pendingAction === 'ACCEPTED' ? 'Finalizando el chat…' : 'Enviando respuesta…'}</p>}</>}</aside>}
    {historyVisible && p.inactivity && <button disabled={!settled} onClick={() => setDialog('inactivity')}>{partner || 'La otra persona'} no respondió</button>}
    {s && p.active && absoluteRemainingSeconds !== null && absoluteRemainingSeconds <= 600 && <p role={absoluteDeadlineElapsed ? 'status' : 'timer'} aria-live={absoluteDeadlineElapsed ? 'polite' : 'off'}>{absoluteDeadlineElapsed ? 'El plazo local terminó. Actualizando el estado del servidor…' : absoluteCountdownCopy(absoluteRemainingSeconds)}</p>}
    {s && (presentation === 'terminal-readable' || presentation === 'terminal-unavailable') && <aside className="chat-panel"><p>{endedCopy[s.endedReason ?? ''] ?? 'Este segundo chat ya no está activo.'}</p>{p.readable && s.readOnlyUntil && <p>Podés leerlo hasta {new Date(s.readOnlyUntil).toLocaleString('es-AR')}.</p>}{!p.readable && <p>El segundo chat no está disponible para lectura.</p>}</aside>}
    {presentation === 'unavailable' && <aside className="chat-panel"><p>No se puede entrar en este momento. La ventana de entrada puede haber terminado.</p></aside>}
    {historyVisible && state.historyLimited && <p>El historial visible puede estar limitado por el servidor.</p>}
    </div>
    {historyPending && <div className="chat-history second-chat-history-pending"><span className="startup-indicator" aria-hidden="true"/><p role="status">Cargando la conversación…</p></div>}
    {historyVisible && <div className="chat-history"><ol className={`chat-timeline${presentation === 'terminal-readable' ? ' chat-timeline-retained' : ''}`} aria-label="Mensajes" ref={timeline} {...tapDraftFocus} onScroll={() => { const l = timeline.current; if (l && !root.current?.hidden && (observedHeight.current === 0 || observedHeight.current === l.clientHeight)) { atBottom.current = l.scrollHeight-l.scrollTop-l.clientHeight < 100; if (atBottom.current) setUnseen(false); } }}>
      {state.messages.map((m, index, messages) => <li data-message-id={m.id} key={m.id} className={`chat-message-row ${m.senderId === me ? 'outgoing' : 'incoming'}${messages[index - 1]?.senderId === m.senderId ? ' chat-message-continuation' : ''}`}><ReplySwipe enabled={session.canSelectReply && !audioDirty && m.senderId !== me} label={partner ? `Responder mensaje de ${partner}` : 'Responder mensaje'} onReply={() => { setReply({ type:'MESSAGE',targetId:m.id,previewText:m.messageType === 'AUDIO' ? 'Mensaje de audio' : m.content,senderId:m.senderId,messageType:m.messageType,audioDurationMillis:m.audio?.durationMillis ?? null }); input.current?.focus({ preventScroll: true }); }}><article className={`chat-message ${m.senderId === me ? 'outgoing' : 'incoming'}`}>
      {m.replyTo && <blockquote className="chat-quote"><ReplyQuote navigate={() => navigateQuote(m.replyTo)} {...replyPreview(m.replyTo,me,state.partnerId,state.partnerName)}/></blockquote>}
      {m.messageType === 'AUDIO' && m.audio ? <MessageAudio source={m.audio.url} durationMillis={m.audio.durationMillis} refresh={() => session.renewAudio(m.id)} draft={input}/> : m.content == null ? <p>Mensaje no compatible.</p> : <MessageText content={m.content}/>}<time dateTime={m.sentAt}>{new Date(m.sentAt).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'})}</time></article></ReplySwipe>
      {m.senderId === me ? m.reactionType && <span className="chat-received-heart" role="img" aria-label={(partner || 'La otra persona') + ' reaccionó con corazón'}><ChatIcon name="heart"/></span> : <ReactionLane pending={state.reactions[m.id] === 'pending'} failed={state.reactions[m.id] === 'error'} confirmed={m.reactionType === 'HEART'} eligible={p.active && !p.expired && eligible.has(m.id)} disabled={!ordinary} react={() => session.react(m.id)}/>}</li>)}
      {p.active && !p.expired && state.deliveries.map((d, index) => {
        // Only the head can block dispatch, so only the head offers retry or edit.
        const head = index === 0, quote = d.quote;
        return <OutgoingMessage key={d.key} verifying={head && state.retrying} navigate={() => navigateQuote(quote)} message={d} continuation={index > 0 || state.messages.at(-1)?.senderId === me} quote={quote ? replyPreview({ previewText: null, ...quote },me,state.partnerId,partner) : null}>
          {head && (d.phase === 'failed' || d.phase === 'uncertain') && d.retryable && state.audioAccess !== 'RESTRICTED' && <DeliveryRetryButton retrying={state.retrying} disabled={state.busy || state.recovering || !p.writable} onRetry={() => void session.retry()}/>}
          {head && d.phase === 'failed' && !d.ambiguous && d.kind === 'text' && <button disabled={state.busy || state.retrying || !!draft} title={draft ? 'Enviá o borrá el mensaje actual para editar este envío.' : undefined} onClick={() => editFailed(d)}>Editar borrador</button>}
          {((d.phase === 'failed' && !d.ambiguous) || d.phase === 'preparing' || (d.phase === 'queued' && suspended)) && <button disabled={state.retrying} onClick={() => session.discard(d.clientMessageId)}>{d.phase === 'failed' ? 'Descartar envío fallido' : 'Cancelar envío'}</button>}
        </OutgoingMessage>;
      })}
    </ol>{unseen && <button className="chat-new-messages" onClick={() => { const l = timeline.current; if (l) l.scrollTop=l.scrollHeight; atBottom.current=true; setUnseen(false); }}>Ver mensajes nuevos</button>}</div>}
    {historyVisible && p.active && <form className="chat-composer" aria-busy={temporarilyRestricted} onSubmit={e => { e.preventDefault(); if (textEnabled && !composing.current && chatMessageText(draft)) sendText(); }}>
      {temporarilyRestricted && !requestElapsed && !state.error && <p className="chat-composer-status" role="status">Verificando el estado del chat…</p>}
      {!session.hasCapacity && <p className="chat-composer-status" role="status">Hay demasiados mensajes pendientes. Esperá a que se envíen; conservamos tu borrador.</p>}
      {reply && <aside className="chat-reply-preview" aria-label="Respuesta seleccionada"><ReplyQuote {...replyPreview(reply,me,state.partnerId,state.partnerName)}/><button type="button" className="chat-icon-button" aria-label="Quitar respuesta" onMouseDown={event => preserveTextDraftFocus(event, input.current)} onClick={() => setReply(null)}><ChatIcon name="close"/></button></aside>}
      <AudioComposer key={audioEpoch} textDraft={input} policy={session.audioPolicy} quotaUnsettled={state.audioAccess === 'RESTRICTED' || state.deliveries.some(d => d.kind === 'audio')} writeUnverified={state.blocked || state.recovering || temporarilyRestricted} disabled={state.blocked && !state.transientReadFailure || (!p.writable && !temporarilyRestricted) || state.busy || dialog !== null || showProfile} capacity={session.audioCapacity} textConfirmationVersion={state.textConfirmationVersion} onDirtyChange={setAudioDirty}
        onSend={(file, duration) => { const admitted = !!session.send('', reply, file, duration); if (admitted) { setReply(null); jumpToLatest(); } return admitted; }}
        reserve={() => { const reserved = session.reserveAudio(reply); if (reserved) { setReply(null); jumpToLatest(); } return reserved; }}>{microphone => <>{!!draft && !chatMessageText(draft) && <p>Usá texto sin caracteres de control. Máximo 1000 caracteres.</p>}<div className="chat-composer-row"><label className="chat-visually-hidden" htmlFor="second-draft">Mensaje</label><textarea ref={setInput} id="second-draft" placeholder="Mensaje" rows={1} maxLength={1000} value={draft} disabled={audioDirty} onChange={e => setDraft(e.target.value)}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onBlur={() => { composing.current = false; }}
        onKeyDown={event => submitChatOnEnter(event, composing.current, textEnabled && chatMessageText(draft))}/>{microphone}<TextSendButton draft={input} className="chat-icon-button chat-send" disabled={!textEnabled || !chatMessageText(draft)}><ChatIcon name="send"/></TextSendButton></div></>}</AudioComposer>
    </form>}
    {(shownDialog === 'safety' || shownDialog === 'block') && <ConfirmDialog kind={shownDialog} verifying={verification === 'checking'} busy={state.busy && state.pendingAction !== 'prepare-safety'} pending={state.pendingAction === shownDialog} disabled={state.blocked || verification !== 'ready'} feedback={verification === 'failed' ? <p role="alert">No pudimos verificar el chat. <button type="button" onClick={() => void openSafety(shownDialog)}>Reintentar verificación</button></p> : error} close={() => { session.dismissMutationError(); closeSafety(); }} confirm={body => { if (verification === 'ready') confirmAction(shownDialog,body); }}/>}
    {(shownDialog === 'completion' || shownDialog === 'inactivity') && <ResolutionDialog partner={partner} kind={shownDialog} busy={state.busy} disabled={state.blocked} feedback={error} pendingLabel={state.pendingAction === shownDialog ? shownDialog === 'completion' ? 'Enviando solicitud…' : 'Enviando reclamo…' : undefined} close={() => { if (shownDialog === 'completion') completionIntent('cancel'); session.dismissMutationError(); setDialog(null); }} confirm={() => { if (shownDialog === 'completion') completionIntent('submit'); confirmAction(shownDialog); }}/>}
  </section>{showProfile && <PartnerProfile active={active} controller={controller} matchId={matchId} partnerName={state.partnerName || null} onBack={() => setProfileOpen(false)} disabled={false} menu={safetyMenu(true)}/>}</>;
}
