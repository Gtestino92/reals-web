import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import type { AudioPolicy } from './contracts';
import { detectContainer, prepareRecording } from './audio';
import { admissionDetail, AUDIO_FAILURE_COPY, AudioFailure, errorName, failureKind, type AdmissionContext, type AudioFailureKind } from './audioFailure';
import { PERMISSION_LABEL, readMicrophonePermission, watchMicrophonePermission, type MicrophonePermission } from './microphonePermission';
import { microphoneFailure, recorderCandidates, recordingCapability, startRecorder, type RecorderCandidate } from './recording';
import { ChatIcon } from './ChatIcon';
import { preserveTextDraftFocus } from './ChatControls';
import { MessageAudio, stopAudioWithin } from './MessageAudio';
import { HOLD_CANCEL_DISTANCE_PX, HOLD_EARLY_DISCARD_MARGIN_MS, HOLD_LOCK_DISTANCE_PX, HOLD_MINIMUM_MS, HoldGesture, type HoldCallbacks } from './holdGesture';
import type { AudioReservation, ReservationOutcome } from './audioReservation';

/** Past half the cancel distance the affordance says that continuing will cancel; likewise for the lock. */
const HOLD_CANCEL_HINT_PX = HOLD_CANCEL_DISTANCE_PX / 2, HOLD_LOCK_HINT_PX = HOLD_LOCK_DISTANCE_PX / 2;
/** Exit animations of the hold strip (CSS uses the same durations); skipped under reduced motion. */
const HOLD_RELEASE_MS = 200, HOLD_DISCARD_MS = 220;
/**
 * Hold presentation, independent of the recording phase: `active` while the press owns its attempt, `locked`
 * once its recording continues hands-free (WEB-AUDIO-02), or a short purely visual exit (`release` returns the
 * control to rest, `discard` drops it into the trash). The delivery pipeline never waits for it.
 */
type HoldView = 'active' | 'locked' | 'release' | 'discard';
/**
 * Composer-relative geometry of the composer row and the resting microphone's center. Measured after each
 * committed render while the strip exists (and on resize), never at press time: notices above the row appear
 * and disappear in the same render that starts a hold.
 */
type HoldGeometry = { top: number; left: number; width: number; height: number; micX: number; micY: number };
const sameGeometry = (a: HoldGeometry | null, b: HoldGeometry) => !!a && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height && a.micX === b.micX && a.micY === b.micY;
const elapsedLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
type Phase = 'idle' | 'permission' | 'recording' | 'checking';
/** Hold-mode copy; the thresholds live in holdGesture.ts. */
export const HOLD_COPY = {
  hint: 'Tocá para grabar o mantené presionado para enviar.',
  release: 'Soltá para enviar',
  slide: 'Deslizá para cancelar',
  slideNear: 'Seguí deslizando para cancelar',
  /** Narrow viewports: the full hint does not fit between the timer and the control. */
  slideShort: 'Cancelar',
  /** Announced only to assistive technology: the discard animation and the restored composer say it visually. */
  discarded: 'Grabación descartada. No se envió.',
  lockHint: 'Deslizá hacia arriba para grabar sin mantener presionado.',
  locked: 'Grabación bloqueada: podés soltar. Detener la revisa, Enviar audio la envía y Cancelar grabación la descarta.',
  tooShort: 'El audio fue demasiado corto. No se envió.',
  permissionReleased: 'Soltaste antes de habilitar el micrófono. No se grabó audio: mantené presionado de nuevo o tocá para grabar.',
  enableNeeded: 'Para grabar manteniendo presionado, primero abrí el micrófono por 10 segundos.',
  enable: 'Habilitar micrófono',
  enabling: 'Esperando permiso de micrófono…',
  enabled: 'Micrófono abierto por 10 segundos. Mantené presionado para grabar y soltá para enviar.',
  interrupted: 'La grabación se interrumpió. No se envió: volvé a intentar.',
} as const;
type Draft = {
  file: Blob;
  url: string;
  duration: number;
};
/** Session-owned handoff for a direct-send recording whose bytes are still being prepared. */
export type AudioHandoff = AudioReservation;
/**
 * Records and previews one audio at a time. Sending hands the immutable bytes to the session's delivery
 * queue: the composer never waits for the upload, and a direct send keeps preparing after the composer
 * is released, owned by its reservation rather than by the recorder generation.
 */
export function AudioComposer({ policy, disabled, writeUnverified = false, capacity = true, quotaUnsettled = false, onSend, reserve, onDirtyChange, children, textDraft, textConfirmationVersion = 0 }: {
  policy: AudioPolicy | null; disabled: boolean; writeUnverified?: boolean;
  /** Local backpressure: false while the delivery queue cannot admit another audio. */
  capacity?: boolean;
  /** Suppress positive quota copy while an audio outcome or access is unresolved. */
  quotaUnsettled?: boolean;
  /** Admit a previewed recording; false when nothing was admitted and the preview must be kept. */
  onSend: (file: Blob, durationMillis: number) => boolean;
  /** Reserve the queue position of a direct send before its bytes exist. */
  reserve: () => AudioHandoff | null;
  onDirtyChange: (dirty: boolean) => void;
  children?: (microphone: ReactNode) => ReactNode;
  textDraft?: RefObject<HTMLTextAreaElement | null>;
  textConfirmationVersion?: number;
}) {
  const [phase, setPhase] = useState<Phase>('idle'), [draft, setDraft] = useState<Draft | null>(null);
  const [showPermissionNotice, setShowPermissionNotice] = useState(false);
  const [error, setError] = useState(''), [seconds, setSeconds] = useState(0);
  const [dismissed,setDismissed]=useState<string[]>([]), confirmedText=useRef(textConfirmationVersion), explanationId=useId();
  const unavailable=policy?.remainingMessages===0?'LIMIT_REACHED':!policy?.enabled?policy?.unavailableReason ?? 'UNAVAILABLE':null;
  useEffect(()=>{if(textConfirmationVersion>confirmedText.current){confirmedText.current=textConfirmationVersion;if(unavailable==='LIMIT_REACHED')setDismissed(current=>current.includes(unavailable)?current:[...current,unavailable]);}},[textConfirmationVersion,unavailable]);
  // The draft preview player renders its media element inside this section.
  const root = useRef<HTMLElement>(null);
  // Mode-switch focus ownership: the composer control that last held focus, until focus leaves the composer.
  const focused = useRef<HTMLElement | null>(null);
  const modeFocus = { idle: useRef<HTMLButtonElement>(null), recording: useRef<HTMLButtonElement>(null), checking: useRef<HTMLButtonElement>(null), draft: useRef<HTMLButtonElement>(null), discard: useRef<HTMLButtonElement>(null) };
  const callbacks = useRef({ onSend, reserve }); callbacks.current = { onSend, reserve };
  const writeDisabled = disabled || writeUnverified;
  const settings = useRef({ policy, disabled: writeDisabled, capacity }); settings.current = { policy, disabled: writeDisabled, capacity };
  const owner = useRef({ recorder: null as MediaRecorder | null, stream: null as MediaStream | null, timer: null as number | null,
    url: null as string | null, generation: 0, alive: true, life: 0, phase: 'idle' as Phase,
    /** Generation of the attempt a hold gesture started; any other value means the attempt is no longer the hold's. */
    holdGeneration: -1, started: 0 });
  /** Per-recorder minimum admitted duration: set only for a hold recording, so no later attempt inherits it. */
  const minimums = useRef(new WeakMap<MediaRecorder, number>());
  const [holdView, setHoldView] = useState<HoldView | null>(null);
  const [holdGeometry, setHoldGeometry] = useState<HoldGeometry | null>(null);
  const [pressed, setPressed] = useState(false), [nearCancel, setNearCancel] = useState(false), [nearLock, setNearLock] = useState(false);
  /** The hold strip; its drag offset is written directly so following the finger never re-renders the composer. */
  const strip = useRef<HTMLDivElement>(null), holdOffset = useRef({ x: 0, y: 0 }), holdExit = useRef<number | null>(null);
  /** Last geometry installed, so a measurement that changes nothing never re-renders. */
  const geometryRef = useRef<HoldGeometry | null>(null);
  /** Hold outcomes the composer already shows visually (discard, lock), announced only to assistive technology. */
  const [announcement, setAnnouncement] = useState('');
  /** Explicit microphone enabling offered to a hold press when a prompt could interrupt the press. */
  const [enablePanel, setEnablePanel] = useState<'needed' | 'busy' | 'done' | null>(null);
  /** Last known permission state; read without ever prompting. */
  const permission = useRef<MicrophonePermission>('unknown');
  /**
   * Technical detail for the current acquisition or admission failure only: error name and permission state, or the
   * admission code, recorder MIME labels, detected container and byte count. Never audio, device identifiers or exception text.
   */
  const [diagnostic, setDiagnostic] = useState<{ message: string; detail: string } | null>(null);
  /** Stopped recorders whose bytes belong to a delivery reservation, not to this composer. */
  const detached = useRef(new Map<MediaRecorder, AudioHandoff>());
  const holdViewRef = useRef<HoldView | null>(null);
  const showHold = (view: HoldView | null) => { holdViewRef.current = view; setHoldView(view); };
  const changePhase = (next: Phase) => {
    owner.current.phase = next;
    if (next !== 'permission') setShowPermissionNotice(false);
    // A locked presentation belongs to a running recording: it never outlives it, whoever ended it.
    if (next !== 'recording' && holdViewRef.current === 'locked') showHold(null);
    setPhase(next);
  };
  const releaseTracks = () => {
    const r = owner.current;
    if (r.timer !== null) clearInterval(r.timer); r.timer = null;
    r.stream?.getTracks().forEach(track => track.stop()); r.stream = null;
  };
  // One foreground gesture may reacquire after a recent completed capture. No stream is retained.
  const reacquireUntil = useRef(0);
  const cancel = () => {
    reacquireUntil.current = 0;
    cancelEnable();
    const r = owner.current; r.generation++;
    const recorder = r.recorder; r.recorder = null;
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); }
    catch { if (r.alive) setError('No pudimos finalizar la grabación. El micrófono fue liberado.'); }
    finally { releaseTracks(); changePhase('idle'); }
  };
  // Cancels the preview's pending play intent too, not only an element that is already playing.
  const pausePreview = () => stopAudioWithin(root.current);
  const discard = () => {
    pausePreview();
    if (owner.current.url) URL.revokeObjectURL(owner.current.url);
    owner.current.url = null; setDraft(null); setError('');
  };
  useEffect(() => { onDirtyChange(!!draft || phase === 'recording' || phase === 'checking'); }, [draft, phase, onDirtyChange]);
  useEffect(()=>{
    if(phase!=='permission')return;
    const generation=owner.current.generation;
    const timeout=window.setTimeout(()=>{if(owner.current.alive && owner.current.generation===generation && owner.current.phase==='permission'){cancel();setError('El permiso de micrófono sigue sin respuesta. Podés escribir o volver a solicitarlo.');}},30000);
    const notice = window.setTimeout(() => {
      if (owner.current.alive && owner.current.generation === generation && owner.current.phase === 'permission') {
        setShowPermissionNotice(true);
      }
    }, 500);
    return () => { clearTimeout(timeout); clearTimeout(notice); };
  },[phase]);
  useEffect(() => {
    const r = owner.current; r.alive = true; r.life++;
    const hide = () => { if (document.visibilityState !== 'visible') { cancel(); pausePreview(); } };
    // Leaving the page ends any recording, including one locked hands-free after its pointer was released (the
    // gesture's own listeners exist only while it owns a pointer).
    const leave = () => { cancel(); pausePreview(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => { r.alive = false; r.life++; cancel(); if (r.url) URL.revokeObjectURL(r.url); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); if (holdExit.current !== null) clearTimeout(holdExit.current); };
  }, []);
  useEffect(() => watchMicrophonePermission(state => {
    permission.current = state;
    if (state !== 'denied') return;
    const inUse = owner.current.phase === 'permission' || owner.current.phase === 'recording' || enabling.current || !!prepared.current;
    cancel();
    if (inUse) acquisitionFailed('blocked', 'permiso bloqueado', state);
  }), []);
  useEffect(() => { if (disabled || !policy?.enabled || policy.remainingMessages === 0) { cancel(); pausePreview(); } }, [disabled, policy?.enabled, policy?.remainingMessages]);
  useEffect(() => {
    if (writeUnverified || !capacity) { reacquireUntil.current = 0; cancelEnable(); }
    if (writeUnverified && owner.current.phase === 'permission') cancel();
  }, [writeUnverified, capacity]);
  const keepPreview = (file: Blob, duration: number) => {
    const r = owner.current;
    if (r.url) URL.revokeObjectURL(r.url);
    r.url = URL.createObjectURL(file);
    setDraft({ file, url: r.url, duration });
  };
  /**
   * Feedback for a detached recording's outcome. Only a recoverable recording returns as the single
   * preview, and never over a newer recording or draft; discarded, revoked or retired bytes are dropped.
   */
  const settleDetached = (outcome: ReservationOutcome, file: Blob, duration: number) => {
    const r = owner.current;
    if (!r.alive || outcome === 'queued' || outcome === 'cancelled' || outcome === 'retired') return;
    if (outcome === 'restricted') { setError('El chat ya no admite este audio. No se envió.'); return; }
    if (r.phase !== 'idle' || r.url) { setError('No pudimos enviar el audio anterior. Conservamos tu grabación actual.'); return; }
    keepPreview(file, duration);
    setError(outcome === 'expired' ? 'El audio tardó demasiado en prepararse. Revisalo y volvé a enviarlo.' : 'No pudimos agregar el audio a los envíos pendientes. Revisalo y volvé a enviarlo.');
  };
  /** Hand a previewed recording to the queue; the preview is released as soon as it is admitted. */
  const send = (current: Draft) => {
    const s = settings.current;
    if (s.disabled || !s.capacity || !s.policy?.enabled || s.policy.remainingMessages === 0) return;
    if (callbacks.current.onSend(current.file, current.duration)) discard();
    else setError('No pudimos agregar el audio a los envíos pendientes. Revisá el estado e intentá de nuevo.');
  };
  const stop = (sendAfter = false) => {
    const r = owner.current, recorder = r.recorder;
    if (r.phase !== 'recording' || !recorder) return;
    // A direct send reserves its position now; preparation continues without holding the composer.
    const handoff = sendAfter && !settings.current.disabled && settings.current.capacity ? callbacks.current.reserve() : null;
    // Transfer ownership before stopping: the recorder may deliver its final data synchronously.
    if (handoff) { detached.current.set(recorder, handoff); r.recorder = null; r.generation++; }
    else changePhase('checking');
    try { recorder.stop(); releaseTracks(); }
    catch {
      if (handoff) { detached.current.delete(recorder); handoff.abandon(); releaseTracks(); changePhase('idle'); }
      else cancel();
      setError('No pudimos finalizar la grabación. Volvé a intentar.'); return;
    }
    if (!prepareNextHold.current && !settings.current.disabled && settings.current.capacity) reacquireUntil.current = performance.now() + 30000;
    if (handoff) changePhase('idle');
  };
  /** A detached recording failed after its composer moved on: say that it was not sent. */
  const detachedFailure = (kind: AudioFailureKind) => `El audio no se envió. ${AUDIO_FAILURE_COPY[kind]}`;
  /**
   * One explicit attempt: a single permission request, then bounded recorder negotiation on that
   * stream. Failures are reported per attempt and never disable later attempts.
   */
  const startable = () => {
    const r = owner.current, s = settings.current;
    return !recordingCapability() && !!s.policy?.enabled && s.policy.remainingMessages !== 0 && !s.disabled && s.capacity && r.phase === 'idle' && !r.url && !enabling.current;
  };
  /** A failed acquisition: its message, plus a technical detail (error name and permission state) for support. */
  const acquisitionFailed = (kind: AudioFailureKind, name: string, state: MicrophonePermission = permission.current) => {
    if (state !== 'unknown') permission.current = state;
    const message = AUDIO_FAILURE_COPY[kind];
    setError(message);
    // An undecided browser can report the same rejection for dismissing its sheet and refusing access.
    setDiagnostic(kind === 'permission' ? null : { message, detail: `Detalle técnico: ${name || 'sin nombre'} · permiso ${PERMISSION_LABEL[state]}` });
  };
  /** A rejected recording: its message plus the bounded admission detail (WEB-AUDIO-03), shown beside it. */
  const admissionFailed = (message: string, failure: unknown, context: AdmissionContext) => {
    setError(message); setDiagnostic({ message, detail: admissionDetail(failure, context) });
  };
  /** A denial is refined by the state the browser reports afterwards, never by its localized message. */
  const deniedState = async (failure: unknown) => {
    if (errorName(failure) !== 'NotAllowedError') return permission.current;
    return readMicrophonePermission();
  };
  /** An explicit enabling request in flight (the composer stays idle meanwhile). */
  const enabling = useRef(false), enableEpoch = useRef(0);
  const prepared = useRef<MediaStream | null>(null);
  const preparationTimer = useRef<number | undefined>(undefined);
  const prepareNextHold = useRef(false);
  const preparedUntil = useRef(0);
  const preparedIsUsable = () =>
    !!prepared.current &&
    performance.now() < preparedUntil.current &&
    prepared.current.getAudioTracks().some(track => track.readyState === 'live');
  const takePrepared = () => {
    clearTimeout(preparationTimer.current);
    const stream = prepared.current;
    prepared.current = null;
    preparedUntil.current = 0;
    return stream;
  };
  const cancelEnable = () => {
    enableEpoch.current++;
    enabling.current = false;
    takePrepared()?.getTracks().forEach(track => track.stop());
    setEnablePanel(null);
  };
  const enableMicrophone = async () => {
    const r = owner.current;
    if (!startable()) return;
    if (permission.current === 'denied') { setEnablePanel(null); acquisitionFailed('blocked', 'no se solicitó'); return; }
    const epoch = ++enableEpoch.current; enabling.current = true; setEnablePanel('busy'); setError(''); setAnnouncement('');
    preparationTimer.current = window.setTimeout(() => {
      cancelEnable();
      setError('El permiso de micrófono sigue sin respuesta. Podés volver a solicitarlo.');
    }, 30000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!r.alive || epoch !== enableEpoch.current || document.visibilityState !== 'visible') {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      clearTimeout(preparationTimer.current);
      prepared.current = stream;
      preparedUntil.current = performance.now() + 10000;
      preparationTimer.current = window.setTimeout(cancelEnable, 10000);
      setEnablePanel('done');
    } catch (failure) {
      if (epoch !== enableEpoch.current) return;
      const state = await deniedState(failure);
      if (r.alive && epoch === enableEpoch.current) { cancelEnable(); acquisitionFailed(microphoneFailure(failure, state), errorName(failure), state); }
    } finally { if (epoch === enableEpoch.current) enabling.current = false; }
  };
  const start = async (mode: 'ordinary' | 'hold' = 'ordinary') => {
    const r = owner.current;
    if (!startable()) return;
    // A denied permission is not requested again: the browser would refuse without asking.
    if (permission.current === 'denied') { setAnnouncement(''); setEnablePanel(null); acquisitionFailed('blocked', 'no se solicitó'); return; }
    if (prepared.current && !preparedIsUsable()) {
      cancelEnable();
      prepareNextHold.current = true;
      if (mode === 'hold') {
        setEnablePanel('needed');
        showHold(null);
        return;
      }
    }
    const generation = ++r.generation; changePhase('permission'); setError(''); setDiagnostic(null); setAnnouncement(''); setEnablePanel(null);
    r.holdGeneration = mode === 'hold' ? generation : -1;
    stopAudioWithin(document);
    const preparedStream = takePrepared();
    const optimistic = mode === 'hold' && !preparedStream && permission.current !== 'granted';
    const requestedAt = performance.now();
    reacquireUntil.current = 0;
    // Consume this attempt before awaiting the browser. Failure, timeout or release leaves preparation required.
    if (optimistic) prepareNextHold.current = true;
    let stream: MediaStream;
    try { stream = preparedStream ?? await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); }
    catch (failure) {
      if (!r.alive || generation !== r.generation) return;
      // The attempt stays owned (phase `permission`) while the state is read: a release meanwhile still cancels it.
      const state = await deniedState(failure);
      if (r.alive && generation === r.generation) { cancel(); acquisitionFailed(microphoneFailure(failure, state), errorName(failure), state); }
      return;
    }
    // Eligibility and ownership may have changed while the permission prompt was open.
    const s = settings.current, current = r.alive && generation === r.generation;
    if (!current || s.disabled || !s.capacity || !s.policy?.enabled || s.policy.remainingMessages === 0) {
      stream.getTracks().forEach(track => track.stop());
      if (current) cancel();
      return;
    }
    // A slow reacquisition may have shown another native prompt. Keep explicit preparation in that case.
    if (permission.current === 'granted' || (optimistic && performance.now() - requestedAt < 500)) prepareNextHold.current = false;
    r.stream = stream;
    let started = 0;
    /** Installed on each candidate before start(); only the recorder that becomes `r.recorder` is ever owned. */
    const wire = (recorder: MediaRecorder, candidate: RecorderCandidate) => {
      const owns = () => r.alive && generation === r.generation && r.recorder === recorder;
      const handoff = () => detached.current.get(recorder);
      const chunks: Blob[] = []; let size = 0;
      // A hold recorder owns its minimum before it starts, so no recorder event can settle it without the rule;
      // it belongs to this recorder, including a detached preparation, and a later ordinary attempt is unaffected.
      if (mode === 'hold') minimums.current.set(recorder, HOLD_MINIMUM_MS);
      const release = (kind: AudioFailureKind) => {
        const reserved = handoff();
        if (reserved) { detached.current.delete(recorder); reserved.abandon(); if (r.alive) { setError(detachedFailure(kind)); setDiagnostic(null); } }
        else if (owns()) { cancel(); setError(AUDIO_FAILURE_COPY[kind]); setDiagnostic(null); }
      };
      recorder.ondataavailable = event => {
        if (!owns() && !handoff()) return;
        size += event.data.size; chunks.push(event.data);
        if (size > (settings.current.policy?.maxFileSizeBytes ?? 0)) release('too-large');
      };
      // An established recording is never restarted automatically after an asynchronous error.
      recorder.onerror = () => release('interrupted');
      recorder.onstop = async () => {
        const reserved = handoff();
        if (!owns() && !reserved) return;
        // Release and the duration limit both move a hold out of `recording` before stopping its recorder: one
        // that stops while still recording ended under the finger (its stream ended), so it is interrupted and
        // its bytes are dropped. The generation moves on, so the later release neither sends nor restarts it.
        if (!reserved && mode === 'hold' && r.phase === 'recording') { retireHoldView(null); cancel(); setError(HOLD_COPY.interrupted); return; }
        if (!reserved) { changePhase('checking'); releaseTracks(); }
        // Diagnostic labels only: the configuration that started, the recorder's own MIME label, then container and size.
        let context: AdmissionContext = { requested: candidate.mimeType, actual: recorder.mimeType };
        try {
          // The native MIME label is metadata only; the bytes decide admission.
          const native = new Blob(chunks, { type: recorder.mimeType }), limit = settings.current.policy?.maxFileSizeBytes;
          context = { ...context, bytes: native.size };
          if (!native.size) throw new AudioFailure('empty', 'empty');
          if (limit !== undefined && native.size > limit) throw new AudioFailure('too-large', 'size');
          const bytes = await native.arrayBuffer(), current = settings.current.policy;
          context = { ...context, container: detectContainer(bytes) };
          if (reserved ? handoff() !== reserved : !owns()) return;
          if (!current?.enabled || current.remainingMessages === 0) {
            if (reserved) { detached.current.delete(recorder); reserved.abandon(); if (r.alive) setError('Los audios ya no están disponibles en este chat. El audio no se envió.'); }
            return;
          }
          const prepared = prepareRecording(bytes, current.maxDurationMillis, current.maxFileSizeBytes);
          const duration = prepared.duration, minimum = minimums.current.get(recorder) ?? 0;
          // The admitted media duration, not the press or the UI timer, decides a hold recording's minimum.
          if (duration < minimum) {
            if (reserved) { detached.current.delete(recorder); reserved.abandon(); if (r.alive) setError(HOLD_COPY.tooShort); }
            else if (owns()) setError(HOLD_COPY.tooShort);
            return;
          }
          // Normalize MIME only after binary admission; never transcode.
          const file = new Blob([prepared.bytes], { type: 'audio/mp4' });
          if (reserved) {
            detached.current.delete(recorder);
            // The session decides the outcome (sign-out, terminal chat, revocation, discarded intent, capacity).
            settleDetached(reserved.fulfil(file, duration), file, duration);
            return;
          }
          if (!owns()) return;
          keepPreview(file, duration);
        } catch (failure) {
          const kind = failureKind(failure, 'malformed');
          // Abandon only a reservation this recording still holds: never one already fulfilled or released.
          if (reserved) { if (handoff() === reserved) { detached.current.delete(recorder); reserved.abandon(); if (r.alive) admissionFailed(detachedFailure(kind), failure, context); } }
          else if (owns()) admissionFailed(AUDIO_FAILURE_COPY[kind], failure, context);
        }
        finally { if (!reserved && owns()) { r.recorder = null; changePhase('idle'); } }
      };
    };
    try {
      // Keep one recording segment (no timeslice). Fragment boundaries inside it may still carry small decode-time
      // gaps (Chrome Android); mp4Recording.ts admits only bounded ones and preserves their timing, never transcoding.
      // Duration still stops locally; binary size/duration are checked before upload.
      r.recorder = startRecorder(stream, recorderCandidates(), wire);
    } catch (failure) {
      cancel(); setError(AUDIO_FAILURE_COPY[failureKind(failure, 'initialization')]); return;
    }
    // Starting on explicit preparation restores the normal post-recording reacquisition window.
    if (preparedStream) prepareNextHold.current = false;
    // Elapsed time belongs to the recorder that actually started, not to permission or failed candidates.
    started = performance.now(); r.started = started; setSeconds(0); changePhase('recording');
    r.timer = window.setInterval(() => {
      if (!r.alive || generation !== r.generation || !r.recorder) return;
      const elapsed = performance.now() - started; setSeconds(Math.floor(elapsed / 1000));
      if (elapsed >= Math.max(1000, (settings.current.policy?.maxDurationMillis ?? 0) - 500)) {
        // The limit sends the hold's recording: its control returns to rest exactly as on release.
        if (r.holdGeneration === generation && holdViewRef.current === 'active') retireHoldView('release');
        stop(true);
      }
    }, 100);
  };
  /**
   * Ends the hold presentation, at once or after its short exit animation. Purely visual: the attempt has
   * already been sent, cancelled or retired by the caller, and nothing waits for the animation.
   */
  const retireHoldView = (exit: 'release' | 'discard' | null) => {
    if (holdExit.current !== null) { clearTimeout(holdExit.current); holdExit.current = null; }
    setNearCancel(false); setNearLock(false);
    // Only a visible strip animates its exit.
    if (!exit || reducedMotion() || !owner.current.alive || owner.current.phase !== 'recording') { showHold(null); return; }
    showHold(exit);
    holdExit.current = window.setTimeout(() => { holdExit.current = null; showHold(null); }, exit === 'release' ? HOLD_RELEASE_MS : HOLD_DISCARD_MS);
  };
  /** Composer row and resting microphone geometry, relative to the composer, for the strip that covers the row. */
  const measureHold = (): HoldGeometry | null => {
    const section = root.current, mic = modeFocus.idle.current;
    if (!section || !mic) return null;
    const row = mic.closest('.chat-composer-row') ?? mic, s = section.getBoundingClientRect(), b = row.getBoundingClientRect(), m = mic.getBoundingClientRect();
    return { top: b.top - s.top, left: b.left - s.left, width: b.width, height: b.height, micX: m.left + m.width / 2 - b.left, micY: m.top + m.height / 2 - b.top };
  };
  /** Installs a measured geometry only when it changed; keeps the last one while the row is not mounted. */
  const placeHold = () => {
    const next = measureHold();
    if (!next || sameGeometry(geometryRef.current, next)) return;
    geometryRef.current = next; setHoldGeometry(next);
  };
  /**
   * Ends the hold's own attempt (permission or recording) without sending; never touches a newer attempt. An
   * intentional cancellation is shown by the discard animation and announced only to assistive technology; an
   * interruption the person did not choose is an actionable error.
   */
  const endHold = (reason: 'cancel' | 'interrupt') => {
    const r = owner.current;
    const owned = r.holdGeneration === r.generation && (r.phase === 'permission' || r.phase === 'recording');
    if (!owned) { if (holdViewRef.current === 'active') retireHoldView(null); return; }
    if (r.phase === 'permission') prepareNextHold.current = true;
    retireHoldView(reason === 'cancel' ? 'discard' : null);
    cancel();
    if (reason === 'cancel') setAnnouncement(HOLD_COPY.discarded); else setError(HOLD_COPY.interrupted);
  };
  /** Offsets as CSS variables of the strip: the control and its affordances follow without re-rendering. */
  const followStyle = ({ x, y }: { x: number; y: number }) => ({
    '--hold-dx': `${x}px`, '--hold-dy': `${y}px`,
    '--hold-progress': String(Math.min(1, -x / HOLD_CANCEL_DISTANCE_PX)), '--hold-lock': String(Math.min(1, -y / HOLD_LOCK_DISTANCE_PX)),
  });
  /** The strip follows the finger: written straight to its style, so dragging never re-renders the composer. */
  const followHold = (offset: { x: number; y: number }) => {
    holdOffset.current = offset;
    const element = strip.current;
    if (element) for (const [name, value] of Object.entries(followStyle(offset))) element.style.setProperty(name, value);
    setNearCancel(offset.x <= -HOLD_CANCEL_HINT_PX); setNearLock(offset.y <= -HOLD_LOCK_HINT_PX);
  };
  /** The hands-free recording: the same recorder, stream, generation, timer and minimum, no longer owned by a finger. */
  const lockHold = () => {
    const r = owner.current;
    if (r.holdGeneration !== r.generation || r.phase !== 'recording' || !r.recorder || holdViewRef.current !== 'active') return;
    holdOffset.current = { x: 0, y: 0 }; setNearCancel(false); setNearLock(false);
    showHold('locked'); setAnnouncement(HOLD_COPY.locked);
  };
  /** Explicit discard of a locked recording: like the ordinary recording's cancel, nothing reserved or sent. */
  const discardLocked = () => { cancel(); setAnnouncement(HOLD_COPY.discarded); };
  const holdActions = useRef<HoldCallbacks | null>(null);
  holdActions.current = {
    press: setPressed,
    canActivate: startable,
    activate: () => {
      if (permission.current === 'denied') { setAnnouncement(''); acquisitionFailed('blocked', 'no se solicitó'); return; }
      // A first prompt shown under a held finger can be dismissed by the press itself (or never shown), so a hold
      // needs explicit preparation unless permission is granted or a recent capture permits one fresh attempt.
      if (prepared.current && !preparedIsUsable()) {
        cancelEnable();
        prepareNextHold.current = true;
      }
      if (!prepared.current && (prepareNextHold.current || (permission.current !== 'granted' && performance.now() >= reacquireUntil.current))) { setError(''); setAnnouncement(''); setEnablePanel('needed'); return; }
      // An earlier exit animation never finishes over this attempt, and its strip restarts from rest.
      if (holdExit.current !== null) { clearTimeout(holdExit.current); holdExit.current = null; }
      followHold({ x: 0, y: 0 });
      // Geometry is measured after this render commits (notices above the row may disappear in it).
      geometryRef.current = null; setHoldGeometry(null);
      showHold('active'); void start('hold');
    },
    slide: followHold,
    cancel: () => endHold('cancel'),
    canLock: () => { const r = owner.current; return r.holdGeneration === r.generation && r.phase === 'recording' && !!r.recorder && holdViewRef.current === 'active'; },
    lock: lockHold,
    interrupt: () => endHold('interrupt'),
    release: () => {
      const r = owner.current;
      // An attempt that already ended (sent at the limit, failed, cancelled) is not the release's to end.
      if (r.holdGeneration !== r.generation) { if (holdViewRef.current === 'active') retireHoldView(null); return; }
      // Released while the permission prompt was open: never let a late grant record unattended.
      if (r.phase === 'permission') { retireHoldView(null); cancel(); prepareNextHold.current = true; setError(HOLD_COPY.permissionReleased); return; }
      if (r.phase !== 'recording' || !r.recorder) { if (holdViewRef.current === 'active') retireHoldView(null); return; }
      if (performance.now() - r.started < HOLD_MINIMUM_MS - HOLD_EARLY_DISCARD_MARGIN_MS) { retireHoldView('discard'); cancel(); setError(HOLD_COPY.tooShort); return; }
      // The queue reservation happens now; the return animation runs alongside it.
      retireHoldView('release'); stop(true);
    },
  };
  // The strip follows the committed row: after every render that shows it (a notice above the row appearing or
  // disappearing, permission feedback, an error) and before paint, so no frame shows an obsolete position.
  useLayoutEffect(() => {
    const view = holdViewRef.current;
    if (view === 'active' || view === 'release' || view === 'discard') placeHold();
  });
  // Reflows outside React while held (rotation, viewport or virtual keyboard changes, fonts): observed, not polled.
  useEffect(() => {
    if (holdView !== 'active') return;
    const section = root.current, observer = typeof ResizeObserver === 'function' ? new ResizeObserver(placeHold) : null;
    if (section) observer?.observe(section);
    window.addEventListener('resize', placeHold);
    return () => { observer?.disconnect(); window.removeEventListener('resize', placeHold); };
  }, [holdView]);
  const [gesture] = useState(() => new HoldGesture(() => holdActions.current ?? { canActivate: () => false, activate() {}, slide() {}, cancel() {}, release() {}, interrupt() {} }, () => root.current));
  useEffect(() => () => gesture.dispose(), [gesture]);
  /** Static capability only: rendering never requests permission or probes formats. */
  const capability = recordingCapability();
  const locked = !capacity;
  const remaining = policy?.remainingMessages;
  const quotaNotice = policy?.enabled && policy.unavailableReason === null &&
    !writeDisabled && !quotaUnsettled && !locked && !capability &&
    typeof remaining === 'number' && Number.isInteger(remaining) && remaining > 0
    ? remaining === 1 ? 'Te queda 1 audio disponible.' : `Te quedan ${remaining} audios disponibles.`
    : null;
  // Missing capability is shown as a visible, dismissible notice too: a disabled button's tooltip is not reachable on touch devices.
  const noticeKey = unavailable ?? (capability ? `CAPABILITY:${capability}` : quotaNotice ? `QUOTA_AVAILABLE:${remaining}` : null);
  const reasons: Record<string, string> = { GUIDANCE_REQUIRED: 'Avancen en las preguntas guiadas para habilitar audios.', LIMIT_REACHED: 'Alcanzaste el límite de audios.', GUIDANCE_NOT_AVAILABLE: 'Los audios se habilitarán al avanzar en las preguntas.', WAITING_FOR_BOTH: 'El audio se habilita cuando ambas personas hayan ingresado.', WAITING_DELAY: 'El audio todavía no está disponible.', CHAT_NOT_WRITABLE: 'Este chat no admite nuevos audios.' };
  const explanation=unavailable?reasons[unavailable] ?? 'El servidor no habilitó los audios en este momento.':capability?AUDIO_FAILURE_COPY[capability]:locked?'Esperá a que se envíen los mensajes pendientes para grabar otro audio.':disabled?'El chat no permite grabar en este momento.':HOLD_COPY.hint;
  const microphone = policy && policy.unavailableReason!=='FEATURE_DISABLED' ? <button ref={modeFocus.idle} type="button" className="chat-icon-button chat-microphone" aria-label="Grabar audio" aria-describedby={explanationId} title={unavailable || capability?explanation:'Grabar audio'} disabled={!!capability || !policy.enabled || writeDisabled || locked || phase==='permission' || enablePanel === 'busy' || policy.remainingMessages === 0} data-pressed={pressed || undefined} onPointerDown={event => gesture.down(event.nativeEvent)} onClick={() => void start()}>{phase==='permission'?<span className="chat-spinner" aria-hidden="true"/>:<ChatIcon name="mic" />}</button> : null;
  const mode = phase === 'recording' ? 'recording' : phase === 'checking' ? 'checking' : draft ? 'draft' : 'idle';
  /** The strip appears once the hold's recorder actually runs, and stays for its exit animation. */
  const holdStrip = holdView !== null && holdView !== 'locked' && holdGeometry !== null && (holdView !== 'active' || phase === 'recording');
  /** The hands-free presentation exists only while its recording does. */
  const lockedHold = holdView === 'locked' && phase === 'recording';
  const stripStyle = holdGeometry && {
    '--hold-top': `${holdGeometry.top}px`, '--hold-left': `${holdGeometry.left}px`, '--hold-width': `${holdGeometry.width}px`, '--hold-height': `${holdGeometry.height}px`,
    '--hold-mic-x': `${holdGeometry.micX}px`, '--hold-mic-y': `${holdGeometry.micY}px`, ...followStyle(holdOffset.current),
  } as CSSProperties;
  const previousMode = useRef(mode);
  useLayoutEffect(() => {
    // Ownership kept across a focus fixup lasts only while its control stays disabled: enabled again without
    // focus (permission denied or cancelled), it is no longer where the person's focus is.
    const kept = focused.current;
    if (kept?.isConnected && kept !== document.activeElement && !kept.matches(':disabled')) focused.current = null;
    if (previousMode.current === mode) return;
    previousMode.current = mode;
    // Only a composer control this switch removed, with focus fallen to the document, is handed on; the text
    // draft is never refocused (that would reopen a virtual keyboard), and focus elsewhere is left alone.
    const lost = focused.current, active = document.activeElement;
    if (!lost || lost.isConnected || (active && active !== document.body)) return;
    focused.current = null;
    // A switch caused by leaving the page (hidden-document cancellation) never takes focus on return.
    if (document.visibilityState !== 'visible') return;
    const next = [modeFocus[mode].current, mode === 'draft' ? modeFocus.discard.current : null].find(control => control && !control.disabled);
    next?.focus({ preventScroll: true });
  });
  return <section ref={root} aria-label="Audio y mensaje" className="chat-audio-composer" data-hold={holdStrip ? holdView ?? undefined : undefined} onPointerDownCapture={() => gesture.newPress()} onClickCapture={event => {
    // Only the click a consumed hold generated: a later tap or keyboard activation always reaches its control.
    if (gesture.consumeClick(event.nativeEvent)) { event.preventDefault(); event.stopPropagation(); }
  }} onFocus={event => { focused.current = event.target; }} onBlur={event => {
    const target = event.target, next = event.relatedTarget;
    if (next instanceof Node && root.current?.contains(next)) return;
    if (next) { focused.current = null; return; }
    // Focus fixup: a control the composer itself disabled (the microphone while permission is pending) loses
    // focus without the person moving it, and keeps ownership for the mode switch that later removes it.
    if (target.matches(':disabled')) return;
    // Focus moving to nothing is either an intentional blur (the control is still there) or the removal a
    // mode switch performs (the control is gone): only the latter keeps ownership for the hand-off.
    queueMicrotask(() => { if (target.isConnected && focused.current === target) focused.current = null; });
  }} onKeyDown={event=>{if(event.key==='Escape' && phase==='permission'){event.preventDefault();cancel();}}}>
    {error && <p role="alert">{error}{diagnostic?.message === error && <small className="chat-audio-diagnostic">{diagnostic.detail}</small>}</p>}

    {policy && noticeKey &&
      policy.unavailableReason !== 'FEATURE_DISABLED' &&
      !dismissed.includes(noticeKey) &&
      <div className="chat-composer-support">
        <p>{unavailable || capability ? explanation : quotaNotice}</p>
        <button
          type="button"
          className="chat-icon-button"
          aria-label="Ocultar aviso de audio"
          onMouseDown={event =>
            preserveTextDraftFocus(event, textDraft?.current)
          }
          onClick={() =>
            setDismissed(current => [...current, noticeKey])
          }
        >
          <ChatIcon name="close"/>
        </button>
      </div>
    }
    <span className="chat-visually-hidden" role="status">{announcement}</span>
    {enablePanel && <div className="chat-permission-notice chat-microphone-enable">
      <span role="status">{enablePanel === 'needed' ? HOLD_COPY.enableNeeded : enablePanel === 'busy' ? HOLD_COPY.enabling : HOLD_COPY.enabled}</span>
      {enablePanel === 'needed' && <button type="button" className="chat-text-action" onClick={() => void enableMicrophone()}>{HOLD_COPY.enable}</button>}
      {enablePanel === 'busy' && <button type="button" className="chat-text-action" onClick={cancelEnable}>Cancelar solicitud</button>}
      {enablePanel === 'done' && <button type="button" className="chat-icon-button" aria-label="Cerrar micrófono" onClick={cancelEnable}><ChatIcon name="close"/></button>}
    </div>}
    {/* An active hold keeps the ordinary composer row mounted (draft, geometry, stable gesture surface) under its strip;
        an exit animation never delays what follows (the ordinary row, a check or a recoverable preview). */}
    {holdView === 'active' ? children ? children(microphone) : microphone
      : lockedHold ? <div className="chat-recording chat-recording-locked">
        <div className="chat-composer-row">
          <span className="chat-locked-status"><span className="chat-hold-dot" aria-hidden="true"/><span className="chat-locked-badge" title="Grabación bloqueada"><ChatIcon name="lock"/></span><span role="timer" aria-label={`Grabando: ${seconds} s de ${Math.ceil((policy?.maxDurationMillis ?? 0) / 1000)} s, sin mantener presionado`}>{elapsedLabel(seconds)}</span></span>
          <button type="button" className="chat-icon-button" aria-label="Cancelar grabación" title="Descartar" onClick={discardLocked}><ChatIcon name="delete" /></button>
          <button ref={modeFocus.recording} type="button" className="chat-icon-button" aria-label="Detener" title="Detener y revisar" onClick={() => stop()}><ChatIcon name="stop" /></button>
          <button type="button" className="chat-icon-button chat-send" aria-label="Enviar audio" disabled={writeDisabled} onClick={() => stop(true)}><ChatIcon name="send" /></button>
        </div>
        <progress aria-label="Duración de la grabación" value={seconds} max={(policy?.maxDurationMillis ?? 1000) / 1000} />
      </div>
      : phase === 'recording' ? <div className="chat-recording"><span role="timer">Grabando: {seconds} s / {Math.ceil((policy?.maxDurationMillis ?? 0) / 1000)} s</span><progress aria-label="Duración de la grabación" value={seconds} max={(policy?.maxDurationMillis ?? 1000) / 1000} /><div className="chat-composer-row"><button type="button" className="chat-icon-button" aria-label="Cancelar grabación" onClick={cancel}><ChatIcon name="close" /></button><button ref={modeFocus.recording} type="button" className="chat-icon-button" aria-label="Detener" title="Detener y revisar" onClick={() => stop()}><ChatIcon name="stop" /></button><button type="button" className="chat-icon-button chat-send" aria-label="Enviar audio" disabled={writeDisabled} onClick={() => stop(true)}><ChatIcon name="send" /></button></div></div>
      : phase === 'checking' ? <div className="chat-composer-row"><p role="status">Comprobando formato…</p><button ref={modeFocus.checking} type="button" className="chat-icon-button" aria-label="Cancelar grabación" onClick={cancel}><ChatIcon name="close"/></button></div>
        : draft
          ? <div className="chat-audio-draft"><span>Audio listo para enviar</span><div className="chat-composer-row"><MessageAudio key={draft.url} label="Vista previa del audio" source={draft.url} durationMillis={draft.duration} loadError="No pudimos reproducir la vista previa. Podés eliminar la grabación y volver a intentar."/><button type="button" className="chat-icon-button" ref={modeFocus.discard} aria-label="Eliminar grabación" onClick={discard}><ChatIcon name="close" /></button><button ref={modeFocus.draft} type="button" className="chat-icon-button chat-send" aria-label="Enviar audio" disabled={writeDisabled || !policy?.enabled || policy.remainingMessages === 0 || locked} onClick={() => send(draft)}><ChatIcon name="send" /></button></div>
      </div> : children ? children(microphone) : microphone}
    {holdStrip && <div ref={strip} className="chat-hold-strip" data-stage={holdView} data-near-cancel={nearCancel || undefined} style={stripStyle ?? undefined}>
      <div className="chat-hold-track"><span className="chat-hold-elapsed">
        <span className="chat-hold-indicator" aria-hidden="true"><span className="chat-hold-dot"/><span className="chat-hold-trash"><ChatIcon name="delete"/></span></span>
        {holdView === 'active' ? <span role="timer" aria-label={`Grabando: ${seconds} s`}>{elapsedLabel(seconds)}</span> : <span>{elapsedLabel(seconds)}</span>}
      </span></div>
      <div className="chat-hold-drag">
        <span className="chat-hold-slide"><span className="chat-hold-chevron"><ChatIcon name="next"/></span><span className="chat-hold-slide-full">{nearCancel ? HOLD_COPY.slideNear : HOLD_COPY.slide}</span><span className="chat-hold-slide-short" aria-hidden="true">{HOLD_COPY.slideShort}</span></span>
        <span className="chat-hold-anchor">
          <span className="chat-hold-lock" data-near={nearLock || undefined} aria-hidden="true"><ChatIcon name="lockOpen"/><span className="chat-hold-lock-chevron"><ChatIcon name="next"/></span><span className="chat-hold-lock-chevron"><ChatIcon name="next"/></span></span>
          <span className="chat-hold-control"><ChatIcon name="mic"/></span>
        </span>
      </div>
      {holdView === 'active' && <><span className="chat-visually-hidden" role="status">{HOLD_COPY.release}</span><span className="chat-visually-hidden">{HOLD_COPY.lockHint}</span></>}
    </div>}
    {phase==='permission' && showPermissionNotice && <div className="chat-permission-notice"><span role="status">Esperando permiso de micrófono…</span><button type="button" className="chat-text-action" onClick={cancel}>Cancelar solicitud</button></div>}
    <span id={explanationId} className="chat-visually-hidden">
    {explanation}
    </span>
  </section>;
}
