import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

// One modal confirmation; a second click on Confirm is ignored until it unmounts.
export function Confirmation({ title, children, onCancel, onConfirm }: { title: string; children: ReactNode; onCancel: () => void; onConfirm: () => void }) {
  const node = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null), claimed = useRef(false);
  useLayoutEffect(() => { const previous = document.activeElement; node.current?.showModal(); cancel.current?.focus(); const pop = () => onCancel(); window.addEventListener('popstate',pop); return () => { node.current?.close(); window.removeEventListener('popstate',pop); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); }; },[onCancel]);
  return <dialog ref={node} aria-labelledby="admin-confirm-title" onCancel={e => { e.preventDefault(); onCancel(); }}><h2 id="admin-confirm-title">{title}</h2>{children}<button ref={cancel} onClick={onCancel}>Cancelar</button><button onClick={() => { if (claimed.current) return; claimed.current = true; onConfirm(); }}>Confirmar decisión</button></dialog>;
}
