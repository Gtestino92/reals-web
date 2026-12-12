import { useEffect, useLayoutEffect, useId, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import './phone-badge.css';

interface BadgeProps {
  phoneVerified?: boolean | undefined;
  owner?: boolean;
  composer?: RefObject<HTMLTextAreaElement | null>;
}

export function PhoneVerificationBadge({ phoneVerified, ...props }: BadgeProps) {
  return phoneVerified === true ? <VerifiedBadge {...props}/> : null;
}

function VerifiedBadge({ owner, composer }: Omit<BadgeProps, 'phoneVerified'>) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const open = position !== null;

  useLayoutEffect(() => {
    if (!position || !popup.current || !button.current) return;
    const height = popup.current.getBoundingClientRect().height;
    if (position.top + height > window.innerHeight - 8) {
      const top = Math.max(8, button.current.getBoundingClientRect().top - height - 4);
      if (top !== position.top) setPosition({ ...position, top });
    }
  }, [position]);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => setPosition(null);
    const outside = (event: Event) => {
      if (event.target instanceof Node && !button.current?.contains(event.target) && !popup.current?.contains(event.target)) dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dismiss();
      }
    };
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [open]);

  function preserveComposer(event: MouseEvent) {
    if (event.button === 0 && composer?.current && document.activeElement === composer.current) event.preventDefault();
  }

  return <>
    <button type="button" ref={button} className="phone-badge" aria-label="Teléfono verificado"
      aria-expanded={open} aria-describedby={open ? id : undefined}
      onPointerDown={preserveComposer} onMouseDown={preserveComposer} onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        setPosition(open ? null : { left: rect.left, top: rect.bottom + 4 });
      }}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path d="m12 2 3 2.3 3.8.4.9 3.7L22 12l-2.3 3.6-.9 3.7-3.8.4L12 22l-3-2.3-3.8-.4-.9-3.7L2 12l2.3-3.6.9-3.7L9 4.3Z"/>
        <path d="m8 12 2.6 2.6 5.4-5.4"/>
      </svg>
    </button>
    {position && createPortal(<span ref={popup} role="tooltip" id={id} className="phone-badge-info"
      style={{ left: `clamp(8px, ${position.left}px, 100% - min(18rem, 100% - 16px) - 8px)`, top: position.top }}>
      <strong>Teléfono verificado</strong>
      {owner ? 'Verificaste el número de teléfono asociado a tu cuenta.' : 'Esta persona verificó el número de teléfono asociado a su cuenta.'}
    </span>, document.body)}
  </>;
}
