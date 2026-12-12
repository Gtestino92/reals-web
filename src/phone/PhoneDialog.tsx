import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';

const focusable = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Modal presentation for the phone verification operation (PHONE-UX-02).
 *
 * It is deliberately not a native `<dialog>` opened with `showModal()`: the top layer would cover Google's
 * reCAPTCHA challenge (appended by Google to `document.body` with its own z-index) and make it inert. Instead
 * the panel is portalled to `document.body` as an `aria-modal` dialog and the application root it was opened
 * from (`appRoot`'s top-level ancestor) becomes `inert` while it is shown. That blocks background pointer,
 * keyboard and assistive-technology interaction without touching anything Google adds to the body, so a real
 * challenge stays visible above the overlay (lower z-index) and operable. Tab wraps inside the panel only
 * while focus is in the panel; focus in a provider challenge is never redirected.
 *
 * Escape and browser Back call `onDismiss`, which the owner turns into a cancellation only when one is safe.
 * Focus returns to `returnFocus` (the control that opened it), else the previously focused element, else
 * `fallbackFocus`, when the dialog closes.
 */
export function PhoneDialog({ labelledBy, describedBy, appRoot, returnFocus, fallbackFocus, onDismiss, panel, children }: {
  labelledBy: string; describedBy?: string | undefined; appRoot: RefObject<HTMLElement | null>; returnFocus: RefObject<HTMLElement | null>; fallbackFocus: RefObject<HTMLElement | null>;
  onDismiss: () => void; panel: RefObject<HTMLDivElement | null>; children: ReactNode;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useLayoutEffect(() => {
    const previous = document.activeElement;
    // The application's top-level container (`#root` in the app) becomes inert; the overlay itself and anything a
    // provider appended to the body stay interactive.
    let root: HTMLElement | null = appRoot.current;
    while (root?.parentElement && root.parentElement !== document.body) root = root.parentElement;
    const owned = !!root && root.parentElement === document.body && root !== overlay.current && !root.hasAttribute('inert');
    if (owned) root!.setAttribute('inert', '');
    const node = overlay.current, viewport = window.visualViewport;
    // Keyboard-safe sizing (same approach as the password dialog): follow the visual viewport when it is not zoomed.
    const sync = () => {
      if (!node) return;
      if (viewport && viewport.scale === 1 && viewport.height > 0) {
        node.style.setProperty('--phone-viewport-height', `${Math.floor(viewport.height)}px`);
        node.style.setProperty('--phone-viewport-top', `${Math.max(0, viewport.offsetTop)}px`);
      } else { node.style.removeProperty('--phone-viewport-height'); node.style.removeProperty('--phone-viewport-top'); }
    };
    sync();
    viewport?.addEventListener('resize', sync); viewport?.addEventListener('scroll', sync); window.addEventListener('resize', sync);
    const back = () => dismiss.current();
    window.addEventListener('popstate', back);
    return () => {
      viewport?.removeEventListener('resize', sync); viewport?.removeEventListener('scroll', sync); window.removeEventListener('resize', sync);
      window.removeEventListener('popstate', back);
      if (owned) root!.removeAttribute('inert');
      // After the commit that removed the dialog, so the restored control is no longer inert or replaced.
      // Safari does not focus a clicked button, so the opener is tracked explicitly before the focused element.
      const opener = returnFocus.current, fallback = fallbackFocus.current;
      const usable = (element: Element | null): element is HTMLElement => element instanceof HTMLElement && element.isConnected && element !== document.body && !element.closest('[inert], [hidden]');
      queueMicrotask(() => { (usable(opener) ? opener : usable(previous) ? previous : fallback)?.focus({ preventScroll: true }); });
    };
  }, [appRoot, returnFocus, fallbackFocus]);
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss.current(); return; }
    if (event.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(focusable)].filter(item => !item.closest('[hidden], [inert]'));
    const first = items[0], last = items.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || !panel.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  return createPortal(<div ref={overlay} className="phone-dialog-overlay" onKeyDown={keyDown}>
    <div ref={panel} className="phone-dialog" role="dialog" aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy}>{children}</div>
  </div>, document.body);
}
