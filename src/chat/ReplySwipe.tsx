import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';

const threshold = 60;
const controls = 'button,a,audio,input,textarea,select,label,summary,[contenteditable],[role=button],[role=link]';
// Message links (MessageText) are part of the bubble: a swipe that starts on one still replies.
const messageLink = (target: EventTarget | null) => target instanceof Element && !!target.closest('a[data-message-link]');
const nestedControl = (target: EventTarget) => {
  const control = target instanceof Element ? target.closest(controls) : null;
  return !!control && !control.matches('a[data-message-link]');
};
export function resistedReplyOffset(distance: number) {
  const raw = Math.max(0, Math.min(distance, threshold * 2.5));
  return raw <= threshold ? raw : threshold + (raw - threshold) * .2;
}

// One owner per target: no document listeners, timers or deferred reply callbacks.
export function ReplySwipe({ enabled, label, onReply, children, className = '', mouseDoubleClick = false }: {
  enabled: boolean; label: string; onReply: () => void; children: ReactNode; className?: string; mouseDoubleClick?: boolean;
}) {
  const mouseTap = useRef(false);
  const firstMouseClick = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  // A swipe that became horizontal must not also activate the link it started on.
  const swiped = useRef(false);
  const gesture = useRef<{ id: number; x: number; y: number; raw: number; horizontal: boolean; captured: boolean } | null>(null);
  const [offset, setOffset] = useState(0), [dragging, setDragging] = useState(false);
  const reset = () => {
    const active = gesture.current;
    gesture.current = null;
    if (active && root.current?.hasPointerCapture(active.id)) root.current.releasePointerCapture(active.id);
    setOffset(0); setDragging(false);
  };
  useEffect(() => {
    const owner = root.current;
    if (!enabled) { reset(); mouseTap.current = false; firstMouseClick.current = false; }
    return () => {
      const active = gesture.current;
      gesture.current = null;
      if (active && owner?.hasPointerCapture(active.id)) owner.releasePointerCapture(active.id);
    };
  }, [enabled]);
  const down = (event: PointerEvent<HTMLDivElement>) => {
    mouseTap.current = false; swiped.current = false;
    if (!enabled || !event.isPrimary || event.button !== 0) return;
    if (gesture.current) { reset(); return; }
    if (nestedControl(event.target)) return;
    // Shift-drag keeps native text selection. Ordinary right drags, including
    // those starting on text, reply. Left drags stay native.
    if (event.pointerType === 'mouse' && event.shiftKey) return;
    // A captured pointer's click goes to the capturing owner, not the link, and
    // a long-press menu needs the link as its target: links capture only once
    // the gesture is horizontal. Touch keeps its implicit capture meanwhile.
    const link = messageLink(event.target);
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, raw: 0, horizontal: false, captured: !link };
    // Capture before the first move: a fast pointer can already be outside a
    // short bubble when that move is dispatched. Native pan-y can still cancel.
    if (!link) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    const dx = event.clientX - active.x, dy = event.clientY - active.y;
    if (!active.horizontal) {
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { reset(); return; }
      if (Math.abs(dx) < 8) return;
      if (dx <= 0 || dx <= Math.abs(dy) * 1.5) { reset(); return; }
      active.horizontal = true;
      if (!active.captured) { active.captured = true; event.currentTarget.setPointerCapture(event.pointerId); }
      if (event.pointerType === 'mouse') window.getSelection()?.removeAllRanges();
      setDragging(true);
    }
    active.raw = Math.max(0, Math.min(dx, threshold * 2.5));
    event.preventDefault();
    setOffset(resistedReplyOffset(active.raw));
  };
  return <div ref={root} className={`reply-swipe ${enabled ? 'reply-swipe-enabled' : ''} ${mouseDoubleClick ? 'reply-swipe-mouse-quote' : ''} ${className}`} title={enabled ? mouseDoubleClick ? 'Deslizá a la derecha o hacé doble clic para responder. Shift + arrastrar selecciona texto.' : 'Deslizá a la derecha para responder. Con mouse, Shift + arrastrar selecciona texto.' : undefined} style={{ transform: `translateX(${offset}px)`, transition: dragging ? 'none' : undefined, userSelect: dragging ? 'none' : undefined }}
    onPointerDown={down} onPointerMove={move} onPointerUp={event => {
      const active = gesture.current;
      if (!active || active.id !== event.pointerId) return;
      // A quick drag can coalesce the last move. Use the release coordinates,
      // while a previously rejected/cancelled vertical gesture remains absent.
      const dx = event.clientX - active.x, dy = event.clientY - active.y;
      const horizontal = active.horizontal || (dx >= 8 && dx > Math.abs(dy) * 1.5);
      const select = enabled && horizontal && dx >= threshold;
      mouseTap.current = mouseDoubleClick && event.pointerType === 'mouse' && !event.shiftKey && !horizontal && Math.abs(dx) < 8 && Math.abs(dy) < 8;
      swiped.current = horizontal;
      reset();
      if (select) onReply();
    }} onClickCapture={event => {
      // Completed or cancelled swipes never navigate. Keyboard activation (detail 0) is never a swipe.
      if (!swiped.current) return;
      swiped.current = false;
      if (event.detail === 0) return;
      event.preventDefault(); event.stopPropagation();
    }} onClick={mouseDoubleClick ? event => {
      const eligible = enabled && mouseTap.current && !event.shiftKey && !nestedControl(event.target);
      mouseTap.current = false;
      if (event.detail === 1) firstMouseClick.current = eligible;
      else if (event.detail === 2) {
        const select = firstMouseClick.current && eligible;
        firstMouseClick.current = false;
        if (select) { window.getSelection()?.removeAllRanges(); onReply(); }
      }
    } : undefined} onPointerCancel={reset} onLostPointerCapture={event => {
      // Touch starts with implicit capture on the text node. Transferring it to
      // this owner emits a bubbling loss for that child, not a cancelled gesture.
      if (event.target === event.currentTarget && gesture.current?.id === event.pointerId) reset();
    }} onDragStart={event => { if (gesture.current) event.preventDefault(); }} onPointerLeave={() => { if (!gesture.current?.horizontal) reset(); }}>
    {children}
    {(enabled || mouseDoubleClick) && (
      <button
        type="button"
        className="reply-keyboard-action"
        aria-label={label}
        disabled={!enabled}
        onClick={onReply}
      >
        {mouseDoubleClick ? <span aria-hidden="true">↩</span> : 'Responder'}
      </button>
    )}
  </div>;
}
