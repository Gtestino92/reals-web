/** Product thresholds for hold-and-release recording (WEB-AUDIO-01); see the parity matrix, area 13. */
/** A primary touch or mouse press held this long enters hold mode and starts recording. */
export const HOLD_ACTIVATION_MS = 300;
/** Minimum admitted duration of a hold recording; ordinary recordings keep their own rules. */
export const HOLD_MINIMUM_MS = 1_000;
/** Leftward travel (CSS px) after activation that commits slide-to-cancel. */
export const HOLD_CANCEL_DISTANCE_PX = 80;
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
  /** Horizontal offset (≤ 0) while held, before cancellation is committed. */
  slide: (offset: number) => void;
  /** Slide-to-cancel committed: the recording ends and a later release never sends. */
  cancel: () => void;
  /** Intentional release of an activated hold. */
  release: () => void;
  interrupt: (reason: HoldInterruption) => void;
}

interface Press {
  readonly id: number; readonly type: string; readonly x: number; readonly y: number;
  phase: 'armed' | 'held' | 'cancelled';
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
    const press: Press = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, phase: 'armed', timer: undefined, captured: false };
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
    if (dx <= -HOLD_CANCEL_DISTANCE_PX) { press.phase = 'cancelled'; this.callbacks().cancel(); return; }
    this.callbacks().slide(Math.min(0, dx));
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
