import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, object } from '../auth/api';
import type { SessionController } from '../auth/session';

const path = '/me/matchmaking-preferences';
export function parseSearchPreference(raw: unknown) {
  if (!object(raw) || typeof raw.verifiedPhonePreferenceAvailable !== 'boolean' || typeof raw.preferVerifiedPhone !== 'boolean') {
    throw new ApiError('invalid');
  }
  return { ownerPhoneVerified: typeof raw.ownerPhoneVerified === 'boolean' ? raw.ownerPhoneVerified : null, verifiedPhonePreferenceAvailable: raw.verifiedPhonePreferenceAvailable, preferVerifiedPhone: raw.preferVerifiedPhone };
}

export function SearchPreference({ controller, active = true, onVerify, onSettled }: { controller: SessionController; active?: boolean; onVerify?: () => void; onSettled?: () => void }) {
  const id = useId();
  const [confirmed, setConfirmed] = useState<ReturnType<typeof parseSearchPreference> | null>(null);
  const [absent, setAbsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef<AbortController | null>(null);
  const [fresh, setFresh] = useState(false);
  const verifyButton = useRef<HTMLButtonElement>(null);
  const preferenceSwitch = useRef<HTMLInputElement>(null);
  const focusSwitch = useRef(false);
  useLayoutEffect(() => {
    if (focusSwitch.current) preferenceSwitch.current?.focus();
    focusSwitch.current = false;
  }, [confirmed]);
  const writing = useRef(false);
  const generation = controller.sessionGeneration;
  const run = useCallback(async (value?: boolean) => {
    if (writing.current || controller.sessionGeneration !== generation) return;
    operation.current?.abort();
    const task = new AbortController();
    operation.current = task;
    const current = () => !task.signal.aborted && generation === controller.sessionGeneration;
    const save = value !== undefined;
    writing.current = save;
    setSaving(save);
    if (save) setError('');
    let confirmedWriteRejected = false;
    const read = () => controller.request(path, task.signal);
    try {
      let raw: unknown;
      if (save) {
        try { raw = await controller.request(path, task.signal, 'PUT', { preferVerifiedPhone: value }); }
        catch (failure) {
          if (!current()) return;
          const eligibilityConflict = failure instanceof ApiError && failure.status === 409 &&
            ['PHONE_VERIFICATION_REQUIRED', 'VERIFIED_PHONE_PREFERENCE_UNAVAILABLE'].includes(failure.code);
          if (!eligibilityConflict && failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && failure.status !== 408) {
            confirmedWriteRejected = true;
            throw failure;
          }
          try { raw = await read(); }
          catch (readFailure) { if (current()) setConfirmed(null); throw readFailure; }
        }
      } else raw = await read();
      if (!current()) return;
      const next = parseSearchPreference(raw);
      setFresh(true);
      setError('');
      focusSwitch.current = next.verifiedPhonePreferenceAvailable && next.ownerPhoneVerified === true &&
        !!verifyButton.current && document.activeElement === verifyButton.current;
      setConfirmed(next);
      setAbsent(false);
      if (save && next.preferVerifiedPhone !== value) setError('El cambio no se aplicó. Revisá tu preferencia.');
    } catch (failure) {
      if (!current()) return;
      if (failure instanceof ApiError && failure.status === 404) { setAbsent(true); setConfirmed(null); return; }
      if (failure instanceof ApiError && ((failure.kind === 'invalid' && failure.status < 400) || [401, 403].includes(failure.status))) setConfirmed(null);
      setAbsent(false);
      if (confirmedWriteRejected) {
        setError('No pudimos guardar tu preferencia. Intentá de nuevo.');
        return;
      }
      setError(save ? 'No pudimos confirmar el cambio. Consultá tu preferencia antes de volver a intentarlo.' : 'No pudimos cargar tu preferencia. Intentá de nuevo.');
    } finally {
      if (current()) { onSettled?.(); writing.current = false; setSaving(false); operation.current = null; }
    }
  }, [controller, generation, onSettled]);

  useLayoutEffect(() => {
    if (!active) { setFresh(false); return; }
    void run();
    const resume = () => { if (!document.hidden && !operation.current) void run(); };
    document.addEventListener('visibilitychange', resume);
    return () => { document.removeEventListener('visibilitychange', resume); operation.current?.abort(); writing.current = false; };
  }, [active, run]);

  if (!active || (!confirmed && !error) || absent || (confirmed && !confirmed.verifiedPhonePreferenceAvailable && !confirmed.preferVerifiedPhone && !error)) return null;
  const suspended = confirmed?.verifiedPhonePreferenceAvailable && confirmed.ownerPhoneVerified !== true;
  return <section className="search-preference" aria-labelledby={id}>
    <h3 id={id}>Preferencias de búsqueda</h3>
    {confirmed && (confirmed.verifiedPhonePreferenceAvailable || confirmed.preferVerifiedPhone) && <label className="notification-row">
      <span className="notification-copy">
        <span className="notification-title" id={id+'-title'}>Priorizar personas con teléfono verificado</span>
        <span className="notification-description" id={id+'-detail'}>{suspended
          ? confirmed.ownerPhoneVerified === false ? 'Verificá tu número para habilitar esta preferencia.' : 'No pudimos confirmar si podés habilitar esta preferencia.'
          : 'Aumentá tus posibilidades de coincidir con personas que también verificaron su número. También podrás coincidir con personas sin verificar.'}
          {suspended && confirmed.ownerPhoneVerified === false && confirmed.preferVerifiedPhone && ' Tu preferencia está guardada y volverá a aplicarse cuando verifiques tu número.'}{!confirmed.verifiedPhonePreferenceAvailable && ' Tu preferencia está guardada, pero actualmente no se aplica. Podés desactivarla.'}</span>
      </span>
      <span className="notification-switch-target"><input ref={preferenceSwitch} className="notification-switch" type="checkbox" role="switch" aria-labelledby={id+'-title'} aria-describedby={id+'-detail'} checked={!suspended && confirmed.preferVerifiedPhone} disabled={saving || suspended || (!confirmed.preferVerifiedPhone && !fresh)} onChange={event => { if (!suspended && (!event.target.checked || fresh)) void run(event.target.checked); }}/></span>
    </label>}
    {suspended && confirmed?.ownerPhoneVerified === false && onVerify && <button ref={verifyButton} data-verify-preference type="button" className="phone-link-button" onClick={onVerify}>Verificar mi número</button>}
    {suspended && confirmed?.preferVerifiedPhone && <button type="button" className="phone-link-button" disabled={saving} onClick={() => void run(false)}>Descartar preferencia guardada</button>}
    <div className="preference-status" role="status">{saving ? 'Guardando preferencia…' : error}</div>
    {error && <button className="login-button login-outlined" onClick={() => void run()}>Consultar preferencia</button>}
  </section>;
}
