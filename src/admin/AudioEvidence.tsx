import { useLayoutEffect, useRef, useState } from 'react';

export function AudioEvidence({ url, onRetry }: { url: string; onRetry: () => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const [error,setError] = useState(false);
  const player = useRef<HTMLAudioElement | null>(null);
  useLayoutEffect(() => {
    const clear = () => { const node = player.current; if (node) { node.pause(); node.removeAttribute('src'); node.load(); node.remove(); player.current = null; } };
    const hide = () => { if (document.visibilityState !== 'visible') clear(); };
    document.addEventListener('visibilitychange',hide); return () => { clear(); document.removeEventListener('visibilitychange',hide); };
  },[url]);
  return <div><button onClick={() => { if (player.current) return; const node = document.createElement('audio'); node.controls = true; node.preload = 'none'; node.setAttribute('referrerpolicy','no-referrer'); node.onerror = () => setError(true); node.src = url; slot.current?.append(node); player.current = node; }}>Habilitar audio</button><div ref={slot} />{error && <p role="alert">El audio no está disponible. <button onClick={onRetry}>Consultar estado</button></p>}</div>;
}
