import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** Finger travel that commits a vertical gesture; below it the browser keeps ordinary scrolling. */
export const pullSlop = 10;
/** Indicator travel (after resistance) required to request a refresh on release. */
export const pullThreshold = 64;
const pullMax = 96;
const resistance = 0.5;
const overscrollClass = 'home-pull-refresh';

type Gesture = { id: number; x: number; y: number; phase: 'pending' | 'pulling'; distance: number };

const atTop = () => Math.max(window.scrollY, document.documentElement.scrollTop, document.body.scrollTop) <= 0;
const editable = (node: Element) => node.closest('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"]') !== null;
// A nested scroller that is not at its own top owns the downward gesture.
function nestedScrolled(target: Element, scope: Element) {
  for (let node: Element | null = target; node && node !== scope; node = node.parentElement) if (node.scrollTop > 0) return true;
  return false;
}

/**
 * Application-owned pull-to-refresh for the Home document scroller.
 * Listeners, overscroll suppression and the indicator exist only while `enabled`.
 * A completion that arrives after disable/unmount (navigation, sign-out, account replacement) is ignored.
 */
export function HomePullToRefresh({ enabled, surface, onRefresh }: { enabled: boolean; surface: RefObject<HTMLElement | null>; onRefresh: () => Promise<unknown> }) {
  const [pull, setPull] = useState(0), [refreshing, setRefreshing] = useState(false);
  const latest = useRef(onRefresh); latest.current = onRefresh;
  const owner = useRef({ generation: 0, refreshing: false });
  useLayoutEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    root.classList.add(overscrollClass);
    const generation = ++owner.current.generation;
    let gesture: Gesture | null = null;
    const reset = () => { gesture = null; setPull(0); };
    const current = () => owner.current.generation === generation;
    const start = (event: TouchEvent) => {
      gesture = null;
      const touch = event.touches[0], target = event.target, scope = surface.current?.closest('main') ?? surface.current;
      if (owner.current.refreshing || event.touches.length !== 1 || !touch || !scope || !(target instanceof Element) || !scope.contains(target)) return;
      if (!atTop() || editable(target) || nestedScrolled(target, scope)) return;
      gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, phase: 'pending', distance: 0 };
    };
    const move = (event: TouchEvent) => {
      if (!gesture) return;
      const touch = Array.from(event.touches).find(t => t.identifier === gesture?.id);
      if (event.touches.length !== 1 || !touch) { reset(); return; }
      const dx = touch.clientX - gesture.x, dy = touch.clientY - gesture.y;
      if (gesture.phase === 'pending') {
        if (!atTop() || dy < -pullSlop || (Math.abs(dx) > pullSlop && Math.abs(dx) >= Math.abs(dy))) { reset(); return; }
        if (dy <= pullSlop || dy <= Math.abs(dx)) return;
        gesture.phase = 'pulling';
      }
      if (dy < 0) { reset(); return; } // The user returned to ordinary scrolling.
      // Suppress the browser's own reload/overscroll only for a committed downward pull at the top.
      if (event.cancelable) event.preventDefault();
      gesture.distance = Math.min(pullMax, Math.max(0, (dy - pullSlop) * resistance));
      setPull(gesture.distance);
    };
    const end = (event: TouchEvent) => {
      if (!gesture) return;
      const released = gesture;
      if (!Array.from(event.changedTouches).some(t => t.identifier === released.id)) return;
      reset();
      if (released.phase !== 'pulling' || released.distance < pullThreshold || owner.current.refreshing) return;
      owner.current.refreshing = true; setRefreshing(true);
      void Promise.resolve().then(() => latest.current()).catch(() => null).finally(() => {
        if (!current()) return;
        owner.current.refreshing = false; setRefreshing(false);
      });
    };
    const cancel = () => { if (gesture) reset(); };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end, { passive: true });
    document.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      owner.current.generation++; owner.current.refreshing = false;
      root.classList.remove(overscrollClass);
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', cancel);
      setPull(0); setRefreshing(false);
    };
  }, [enabled, surface]);
  if (!enabled || (!pull && !refreshing)) return null;
  const offset = refreshing ? pullThreshold : pull, ready = refreshing || pull >= pullThreshold;
  return createPortal(<div className="home-pull" data-state={refreshing ? 'refreshing' : ready ? 'ready' : 'pulling'} style={{ transform: `translate(-50%, ${offset - 48}px)`, opacity: Math.min(1, offset / pullThreshold) }}>
    <span className="home-pull-indicator" aria-hidden="true" style={refreshing ? undefined : { transform: `rotate(${Math.round(offset / pullThreshold * 270)}deg)` }}/>
    {refreshing && <span className="login-visually-hidden" role="status">Actualizando Inicio…</span>}
  </div>, document.body);
}
