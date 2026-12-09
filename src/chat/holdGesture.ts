/** Product thresholds for hold-and-release recording (WEB-AUDIO-01); see the parity matrix, area 13. */
/** A primary touch or mouse press held this long enters hold mode and starts recording. */
export const HOLD_ACTIVATION_MS = 300;
/** Minimum admitted duration of a hold recording; ordinary recordings keep their own rules. */
export const HOLD_MINIMUM_MS = 1_000;
/** Leftward travel (CSS px) after activation that commits slide-to-cancel. */
export const HOLD_CANCEL_DISTANCE_PX = 80;
/** Upward travel (CSS px) after activation that locks the recording hands-free (WEB-AUDIO-02). */
export const HOLD_LOCK_DISTANCE_PX = 80;
/**
 * Directional dead zone (CSS px from the press origin) after activation: inside it no direction is chosen and
 * nothing follows the finger. Leaving it chooses the dominant axis (left = cancel, up = lock; right or down
 * choose nothing), which stays chosen until the finger returns inside the dead zone, so a diagonal movement
 * never switches between cancelling and locking.
 */
export const HOLD_AXIS_DEAD_ZONE_PX = 12;
/** Movement before activation beyond this is not a hold: the press stays an ordinary tap. */
export const HOLD_MOVE_TOLERANCE_PX = 10;
/**
 * Conservative early discard on release: only a recorder elapsed time this far below the minimum is
 * discarded without preparation. The admitted media duration still decides every other release.
 */
export const HOLD_EARLY_DISCARD_MARGIN_MS = 250;
/** How long a consumed hold may still swallow its own compatibility click. */
export const HOLD_CLICK_WINDOW_MS = 700;

/** Interruptions after activation. None of them is an intentional release, so none may send. */
export type HoldInterruption = 'pointercancel' | 'lostpointercapture' | 'contextmenu' | 'blur' | 'hidden' | 'pagehide';

export interface HoldCallbacks {
  /** Presentation only: true when an accepted press begins, false when that press ends for any reason. */
  press?: (pressed: boolean) => void;
  /** Whether a recording may start now; checked when the press reaches the activation time. */
  canActivate: () => boolean;
  activate: () => void;
  /**
   * Offset that follows the finger while held, before an outcome is committed: at most one axis is non-zero,
   * `x` ≤ 0 toward cancellation or `y` ≤ 0 toward the lock.
   */
  slide: (offset: { x: number; y: number }) => void;
  /** Slide-to-cancel committed: the recording ends and a later release never sends. */
  cancel: () => void;
  /** Whether the press's attempt may be locked now (its recorder is actually recording); absent means never. */
  canLock?: () => boolean;
  /**
   * Upward lock committed: the recording continues hands-free. The press stays owned until its pointer ends,
   * but nothing about that pointer (release, cancel, lost capture, blur) touches the recording any more.
   */
  lock?: () => void;
  /** Intentional release of an activated hold. */
  release: () => void;
  interrupt: (reason: HoldInterruption) => void;
}

interface Press {
  readonly id: number; readonly type: string; readonly x: number; readonly y: number;
  phase: 'armed' | 'held' | 'cancelled' | 'locked';
  /** Direction chosen after leaving the dead zone; reset by returning inside it. */
  axis: 'x' | 'y' | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  captured: boolean;
}

/**
 * One press of the microphone control at a time. Ownership moves to a stable surface (the composer
 * section) once the press becomes a hold, independent of the animated recording control that follows the
 * finger. Window-level listeners follow only the owning pointer for the lifetime of the press; nothing
 * changes scrolling, selection or context menus outside that press. A short press is left to the native
 * click (and keyboard activation never arrives here), so ordinary recording keeps its existing path.
 */
export class HoldGesture {
  private press: Press | null = null;
  private suppressUntil = 0;
  constructor(private readonly callbacks: () => HoldCallbacks, private readonly surface: () => HTMLElement | null) {}

  get held() { return this.press?.phase === 'held'; }

  down(event: PointerEvent) {
    if (this.press) return; // a second pointer during a press is ignored
    if (!event.isPrimary || event.button !== 0 || (event.pointerType !== 'touch' && event.pointerType !== 'mouse')) return;
    // A new press is a new intent: it never inherits the previous press's click suppression.
    this.suppressUntil = 0;
    const press: Press = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, phase: 'armed', axis: null, timer: undefined, captured: false };
    press.timer = setTimeout(() => this.activate(press), HOLD_ACTIVATION_MS);
    this.press = press;
    window.addEventListener('pointermove', this.move, true);
    window.addEventListener('pointerup', this.up, true);
    window.addEventListener('pointercancel', this.cancelled, true);
    window.addEventListener('contextmenu', this.menu, true);
    window.addEventListener('blur', this.blur);
    window.addEventListener('pagehide', this.pagehide);
    document.addEventListener('visibilitychange', this.visibility);
    this.surface()?.addEventListener('lostpointercapture', this.lost);
    this.callbacks().press?.(true);
  }

  /**
   * A new press anywhere in the composer is a new intent: a browser's compatibility click never follows a new
   * pointerdown, so a deliberate tap on a control that appeared under the finger (the locked recording's
   * buttons) is never mistaken for the consumed press's click.
   */
  newPress() { if (!this.press) this.suppressUntil = 0; }

  /** Swallows only the pointer-generated click of a press this gesture consumed. */
  consumeClick(event: MouseEvent): boolean {
    if (event.detail === 0 || this.suppressUntil === 0) return false;
    const consumed = performance.now() <= this.suppressUntil;
    this.suppressUntil = 0;
    return consumed;
  }

  /** Silent teardown (unmount): the owner cancels its own recording. */
  dispose() { this.finish(false); }

  private activate(press: Press) {
    if (this.press !== press || press.phase !== 'armed') return;
    press.timer = undefined;
    if (!this.callbacks().canActivate()) { this.finish(false); return; }
    press.phase = 'held';
    const surface = this.surface();
    try { surface?.setPointerCapture(press.id); press.captured = !!surface?.hasPointerCapture(press.id); } catch { press.captured = false; }
    this.callbacks().activate();
  }

  private owns(event: PointerEvent) { return !!this.press && event.pointerId === this.press.id; }

  private move = (event: PointerEvent) => {
    const press = this.press;
    if (!press || !this.owns(event)) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    if (press.phase === 'armed') { if (Math.hypot(dx, dy) > HOLD_MOVE_TOLERANCE_PX) this.finish(false); return; }
    if (press.phase !== 'held') return;
    if (Math.hypot(dx, dy) <= HOLD_AXIS_DEAD_ZONE_PX) press.axis = null;
    else press.axis ??= -dy > Math.abs(dx) ? 'y' : -dx >= Math.abs(dy) ? 'x' : null;
    const callbacks = this.callbacks();
    if (press.axis === 'x') {
      // Committed outcomes are final for this press: one press never both cancels and locks.
      if (dx <= -HOLD_CANCEL_DISTANCE_PX) { press.phase = 'cancelled'; callbacks.cancel(); return; }
      callbacks.slide({ x: Math.min(0, dx), y: 0 }); return;
    }
    if (press.axis === 'y') {
      if (dy <= -HOLD_LOCK_DISTANCE_PX && callbacks.canLock?.() && callbacks.lock) { press.phase = 'locked'; callbacks.lock(); return; }
      // Not lockable yet (permission pending): the movement stays reversible and never locks by itself.
      callbacks.slide({ x: 0, y: Math.max(-HOLD_LOCK_DISTANCE_PX, Math.min(0, dy)) }); return;
    }
    callbacks.slide({ x: 0, y: 0 });
  };

  private up = (event: PointerEvent) => {
    const press = this.press;
    if (!press || !this.owns(event)) return;
    if (press.phase === 'armed') { this.finish(false); return; }
    const held = press.phase === 'held';
    this.finish(true);
    if (held) this.callbacks().release();
  };

  private interrupt(reason: HoldInterruption) {
    const press = this.press;
    if (!press) return;
    const held = press.phase === 'held';
    this.finish(press.phase !== 'armed');
    if (held) this.callbacks().interrupt(reason);
  }

  private cancelled = (event: PointerEvent) => { if (this.owns(event)) this.interrupt('pointercancel'); };
  // Only the surface's own capture: a button's implicit touch capture handed to the surface also bubbles here.
  private lost = (event: PointerEvent) => { if (this.owns(event) && event.target === this.surface() && this.press?.captured) this.interrupt('lostpointercapture'); };
  private menu = (event: MouseEvent) => {
    const press = this.press;
    if (!press) return;
    // A touch long-press menu on the gesture surface is the press itself; any other menu interrupts it.
    if (press.type === 'touch' && event.target instanceof Node && this.surface()?.contains(event.target)) { event.preventDefault(); return; }
    this.interrupt('contextmenu');
  };
  private blur = () => this.interrupt('blur');
  private pagehide = () => this.interrupt('pagehide');
  private visibility = () => { if (document.visibilityState !== 'visible') this.interrupt('hidden'); };

  private finish(consumed: boolean) {
    const press = this.press;
    if (!press) return;
    this.press = null;
    clearTimeout(press.timer);
    const surface = this.surface();
    if (press.captured) { try { if (surface?.hasPointerCapture(press.id)) surface.releasePointerCapture(press.id); } catch { /* already released */ } }
    window.removeEventListener('pointermove', this.move, true);
    window.removeEventListener('pointerup', this.up, true);
    window.removeEventListener('pointercancel', this.cancelled, true);
    window.removeEventListener('contextmenu', this.menu, true);
    window.removeEventListener('blur', this.blur);
    window.removeEventListener('pagehide', this.pagehide);
    document.removeEventListener('visibilitychange', this.visibility);
    surface?.removeEventListener('lostpointercapture', this.lost);
    if (consumed) this.suppressUntil = performance.now() + HOLD_CLICK_WINDOW_MS;
    this.callbacks().press?.(false);
  }
}
