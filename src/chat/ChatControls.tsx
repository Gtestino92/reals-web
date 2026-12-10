import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { plainText } from './contracts';
import { ChatIcon } from './ChatIcon';
type DialogAction = 'mutual' | 'safety' | 'block';

export function submitChatOnEnter(event: KeyboardEvent<HTMLTextAreaElement>, composing: boolean, canSend: boolean) {
  // Use desktop input capabilities and a concrete key code as a conservative
  // proxy for a physical keyboard.
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
    composing || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
    !['Enter','NumpadEnter'].includes(event.code) || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
  event.preventDefault();
  if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit();
}

export function preserveTextDraftFocus(event: MouseEvent<Element>, draft?: HTMLTextAreaElement | null) {
  // A tap can dispatch a compatibility mousedown. Cancel only its focus
  // transfer, leaving native click and keyboard activation intact.
  if (event.button === 0 && draft && draft.ownerDocument.activeElement === draft) event.preventDefault();
}

// Links (WEB-LINKS-01) also stay native: they take focus from the draft, so the
// virtual keyboard closes before the destination opens and does not reopen on return.
const nativeField = 'input,textarea,select,[contenteditable],a[href]';
/**
 * Ordinary touch taps on a chat surface keep the chat's own, already focused
 * draft. Browsers dispatch a touch tap's compatibility mousedown only once the
 * gesture is a tap, never for scrolling, swipes, long-press selection or
 * pinch; cancelling it suppresses only the focus transfer. Mouse and pen keep
 * native focus and text selection, native fields (such as the audio seek
 * range) and message links keep their own behavior, and a tap that would
 * clear a visible text selection inside the surface stays native. Nothing is
 * ever focused here.
 */
export function useTapDraftFocus(draft: RefObject<HTMLTextAreaElement | null>) {
  const touch = useRef(false);
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => { if (event.isPrimary) touch.current = event.pointerType === 'touch'; },
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      const tapped = touch.current;
      touch.current = false;
      if (!tapped || (event.target instanceof Element && event.target.closest(nativeField))) return;
      const selection = event.currentTarget.ownerDocument.getSelection();
      if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
      preserveTextDraftFocus(event, draft.current);
    },
  };
}

export function TextSendButton({ draft, disabled, className, children }: {
  draft: RefObject<HTMLTextAreaElement | null>; disabled: boolean; className?: string; children: ReactNode;
}) {
  return <span className="chat-send-target"
    onPointerDown={event => {
      if (disabled && draft.current && draft.current.ownerDocument.activeElement === draft.current) event.preventDefault();
    }}
    onMouseDown={event => {
      if (disabled && event.button === 0 && draft.current && draft.current.ownerDocument.activeElement === draft.current) event.preventDefault();
    }}>
    <button type="submit" className={className} aria-label="Enviar mensaje" disabled={disabled} onMouseDown={event => preserveTextDraftFocus(event, draft.current)}>{children}</button>
  </span>;
}

/** Connection recovery. The surrounding alert explains the problem; the label stays short. */
export function RecoveryButton({ recovering, disabled, onRecover }: { recovering: boolean; disabled: boolean; onRecover: () => void }) {
  return <button type="button" aria-busy={recovering} disabled={disabled || recovering} onClick={onRecover}>{recovering ? 'Reconectando\u2026' : 'Reintentar'}</button>;
}

/** Retry of an unconfirmed send: reconciles history first and resends only the same UUID when still unconfirmed. */
export function DeliveryRetryButton({ retrying, disabled, onRetry }: { retrying: boolean; disabled: boolean; onRetry: () => void }) {
  return <button type="button" aria-label={retrying ? 'Reintentando env\u00edo\u2026' : 'Reintentar env\u00edo'} aria-busy={retrying} disabled={disabled || retrying} onClick={onRetry}>{retrying ? 'Reintentando\u2026' : 'Reintentar'}</button>;
}

export function ConfirmDialog({ kind, verifying = false, busy, pending = busy, disabled = false, feedback, close, confirm }: {
  kind: DialogAction; verifying?: boolean; busy: boolean; pending?: boolean; disabled?: boolean; feedback?: ReactNode; close: () => void; confirm: (body?: unknown) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null), [details,setDetails] = useState(''), [reason,setReason] = useState('INAPPROPRIATE_BEHAVIOR'), [block,setBlock] = useState(false);
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  const safety = kind === 'safety';
  return <dialog data-mutual={kind === 'mutual' || undefined} className="chat-confirm-dialog" ref={ref} aria-labelledby="chat-dialog-title" onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <h3 id="chat-dialog-title">{safety ? 'Reportar y cerrar chat' : kind === 'block' ? 'Bloquear a esta persona' : 'Solicitar salida consensuada'}</h3>
    <p>{safety ? 'Describí qué pasó. Este reporte cerrará el chat por seguridad y será revisado.' : kind === 'block' ? 'Se cerrará la interacción y esta persona quedará bloqueada.' : 'La conversación se pausa hasta resolver la solicitud. Tanto aceptar como rechazar la salida cierran el chat.'}</p>
    {safety && <div className="chat-confirm-fields"><label>Motivo<select value={reason} onChange={e => setReason(e.target.value)} disabled={busy}><option value="INAPPROPRIATE_BEHAVIOR">Comportamiento inapropiado</option><option value="HARASSMENT">Acoso</option><option value="CHILD_SAFETY_CONCERN">Seguridad de menores</option><option value="OTHER">Otro</option></select></label><label>Detalle<textarea value={details} maxLength={1000} onChange={e => setDetails(e.target.value)} disabled={busy}/></label><label className="chat-confirm-checkbox"><input type="checkbox" checked={block} onChange={e => setBlock(e.target.checked)} disabled={busy}/>Bloquear también a esta persona</label></div>}
    <ConfirmDialogActions verifying={verifying} busy={busy} disabled={disabled || (safety && !plainText(details.trim()))} feedback={feedback} close={close} confirm={() => confirm(safety ? { reason, details: details.trim(), blockUser: block } : undefined)} label={verifying ? 'Verificando…' : kind === 'mutual' && pending ? 'Solicitando salida…' : 'Confirmar'} pendingLabel={pending && kind !== 'mutual' ? safety ? 'Enviando reporte…' : kind === 'block' ? 'Bloqueando…' : 'Confirmando…' : undefined}/>
  </dialog>;
}

export function ConfirmDialogActions({ verifying = false, busy, disabled, feedback, close, confirm, label, pendingLabel, backLabel = 'Volver' }: {
  verifying?: boolean; busy: boolean; disabled?: boolean; feedback?: ReactNode; close: () => void; confirm: () => void; label: string; pendingLabel?: string | undefined; backLabel?: string;
}) {
  return <>
    {feedback}
    <div className="chat-confirm-actions">
      <button type="button" disabled={busy} onClick={close}>{backLabel}</button>
      <button type="button" className="chat-confirm-primary" aria-live="polite" aria-busy={busy || verifying} disabled={busy || disabled} onClick={confirm}>{label}</button>
    </div>
    {pendingLabel && <p role="status">{pendingLabel}</p>}
  </>;
}
/**
 * Whether a trigger press is an ordinary touch on a phone-like device held in landscape. Android may hide its
 * keyboard while the composer keeps DOM focus, so retaining that focus through the menu is only safe where it
 * was validated (portrait). Orientation comes from the Screen Orientation API, which reports the device and is
 * unaffected by a keyboard shrinking the viewport; a coarse primary pointer excludes touch-capable desktops.
 * Unknown orientation or input keeps the existing behavior.
 */
function landscapeTouch(event: ReactPointerEvent<Element>) {
  if (!event.isPrimary || event.pointerType !== 'touch') return false;
  const view = event.currentTarget.ownerDocument.defaultView;
  const type: unknown = view?.screen.orientation?.type;
  return typeof type === 'string' && type.startsWith('landscape') && view?.matchMedia?.('(pointer: coarse)').matches === true;
}

export function ChatMenu({ actions, decisionOnly, triggerRef }: { triggerRef?: RefObject<HTMLButtonElement | null> | undefined; decisionOnly: boolean; actions: { label: string; disabled: boolean; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const boundary = useRef<HTMLDivElement>(null), localTrigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const trigger = triggerRef ?? localTrigger;
  // A landscape touch on the trigger hands the composer's focus to the menu instead of retaining it.
  const yieldPress = useRef(false), yieldOnOpen = useRef(false);
  const previousMode=useRef(decisionOnly);
  useEffect(()=>{if(previousMode.current!==decisionOnly){previousMode.current=decisionOnly;if(open){setOpen(false);trigger.current?.focus({preventScroll:true});}}},[decisionOnly,open]);
  const activeDraft = () => {
    const draft = boundary.current?.closest('.first-chat')?.querySelector<HTMLTextAreaElement>('.chat-composer textarea');
    return draft && document.activeElement === draft ? draft : null;
  };
  const close = () => {
    setOpen(false);
    if (!activeDraft()) trigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!open) return;
    const yielding = yieldOnOpen.current;
    yieldOnOpen.current = false;
    if (yielding || !activeDraft()) {
      const first = menu.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
      if (first) first.focus();
      else if (yielding) trigger.current?.focus({ preventScroll: true });
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !boundary.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return <div ref={boundary} className="chat-overflow" onBlur={event => {
    // Trigger and popup share one focus boundary. Pointer focus reaches the
    // trigger before click; closing here would make that click reopen the menu.
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); close(); } }}><button ref={trigger} aria-label="Opciones del chat" aria-haspopup="menu" aria-expanded={open} onPointerDown={event => {
      yieldPress.current = landscapeTouch(event);
      if (!yieldPress.current) preserveTextDraftFocus(event, activeDraft());
    }} onPointerCancel={() => { yieldPress.current = false; }} onMouseDown={event => { if (!yieldPress.current) preserveTextDraftFocus(event, activeDraft()); }} onClick={() => {
      const yielding = yieldPress.current;
      yieldPress.current = false;
      if (!open) yieldOnOpen.current = yielding;
      setOpen(current => !current);
    }} onKeyDown={event => { yieldPress.current = false; if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); } }}><ChatIcon name="more"/></button>
    {open && <div ref={menu} role="menu" aria-label="Decisiones y seguridad" className="chat-menu" onKeyDown={event => {
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      const index = items.findIndex(item => item === document.activeElement);
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }
    }}>{actions.map(action => <button role="menuitem" onMouseDown={event => { if (event.button === 0) event.preventDefault(); }} key={action.label} disabled={action.disabled} onClick={() => { close(); action.run(); }}>{action.label}</button>)}</div>}
  </div>;
}
