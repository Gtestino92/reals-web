import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode, RefObject } from 'react';
import { UpdateCoordinator, type UpdateStatus } from './updateCoordinator';
import { runningBuild } from './versionCheck';
import './update.css';

const UpdateContext = createContext<UpdateCoordinator | null>(null);

/** Owns the document's update coordinator. Inert (no checks) when the running build has no deployed identity. */
export function UpdateProvider({ children, coordinator }: { children: ReactNode; coordinator?: UpdateCoordinator }) {
  const [owned] = useState(() => coordinator ?? new UpdateCoordinator({ running: runningBuild(import.meta.env) }));
  useEffect(() => { owned.start(); return () => owned.stop(); }, [owned]);
  return <UpdateContext.Provider value={owned}>{children}</UpdateContext.Provider>;
}

/**
 * Registers this surface's positive claim that a reload would lose nothing. The claim is evaluated
 * lazily at decision time with the latest render's values; it is false whenever `element` is missing,
 * disconnected, hidden or inert (for example under the legal overlay).
 */
export function useUpdateSafeSurface(claim: () => boolean, element?: RefObject<HTMLElement | null>) {
  const coordinator = useContext(UpdateContext);
  const latest = useRef({ claim, element });
  latest.current = { claim, element };
  useLayoutEffect(() => coordinator?.safety.register(() => {
    const { claim: current, element: owner } = latest.current;
    if (owner) {
      const node = owner.current;
      if (!node?.isConnected || node.closest('[hidden], [inert]')) return false;
    }
    return current();
  }), [coordinator]);
}

const idle = () => 'idle' as const;
const ignore = () => () => {};
export function useUpdateStatus(): UpdateStatus {
  const coordinator = useContext(UpdateContext);
  return useSyncExternalStore(coordinator?.subscribe ?? ignore, coordinator?.getSnapshot ?? idle);
}

/**
 * Discreet, non-modal notice for a deployed version that is waiting for a safe moment. `onHome` offers an
 * explicit way to reach the settled Home surface, where the pending update applies itself; it never reloads.
 */
export function UpdateNotice({ onHome, homeDisabled = false }: { onHome?: (() => void) | undefined; homeDisabled?: boolean }) {
  const coordinator = useContext(UpdateContext), status = useUpdateStatus();
  const [refused, setRefused] = useState(false);
  useEffect(() => { if (status !== 'failed' && status !== 'manual') setRefused(false); }, [status]);
  if (!coordinator || status === 'idle') return null;
  if (status === 'pending') return onHome ? <div className="update-notice" role="status">
    <p>Hay una nueva versión de Reals. Se actualizará cuando termines lo que estás haciendo.</p>
    <button type="button" className="login-button login-outlined" disabled={homeDisabled} onClick={onHome}>Ir a Inicio para actualizar</button>
  </div> : <p className="update-notice" role="status">Hay una nueva versión de Reals. Se actualizará cuando termines lo que estás haciendo.</p>;
  return <div className="update-notice" role="status">
    <p>Hay una nueva versión de Reals, pero no pudimos cargarla automáticamente.</p>
    <button type="button" className="login-button login-outlined" onClick={() => setRefused(!coordinator.apply())}>Actualizar ahora</button>
    {refused && <p>Terminá lo que estás haciendo y volvé a intentar.</p>}
  </div>;
}
