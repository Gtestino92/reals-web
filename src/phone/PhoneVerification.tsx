import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import type { SessionController } from '../auth/session';
import { countryName, displayNumber, internationalNumber } from './contracts';
import { PhoneVerificationFlow, resendCooldownMs } from './flow';
import type { AccountExclusion, Stage } from './flow';
import type { PhoneAuthFactory } from './secondaryAuth';
import './phone.css';

const ticking: ReadonlySet<Stage> = new Set(['editing', 'send', 'code', 'retry']);
const reauthReason = { start: 'Para cambiar tu número verificado, confirmá que sos vos.', complete: 'Para terminar de cambiar tu número verificado, confirmá que sos vos.', remove: 'Para desvincular tu número, confirmá que sos vos.' } as const;
function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Account section for optional phone verification. `active` is true only while the Account surface is
 * shown: leaving Account ends the local operation and releases its resources; returning revalidates the
 * status silently. `exclusion` serializes its writes and primary reauthentication with other sensitive Account
 * operations; `accountBusy` disables the actions that would need it while such an operation is pending.
 */
export function PhoneVerification({ controller, factory, active, onBusyChange, exclusion, accountBusy = false }: { controller: SessionController; factory: PhoneAuthFactory; active: boolean; onBusyChange?: (busy: boolean) => void; exclusion?: AccountExclusion; accountBusy?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [flow] = useState(() => new PhoneVerificationFlow(controller, factory, () => host.current, undefined, exclusion));
  const s = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const id = useId();
  const [country, setCountry] = useState('AR'), [area, setArea] = useState(''), [local, setLocal] = useState(''), [international, setInternational] = useState('');
  const [code, setCode] = useState(''), [password, setPassword] = useState(''), [inputError, setInputError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const heading = useRef<HTMLHeadingElement>(null), firstField = useRef<HTMLInputElement>(null), codeField = useRef<HTMLInputElement>(null), passwordField = useRef<HTMLInputElement>(null);

  // A session generation change (identity replacement, access revocation, sign-out) ends the operation at once
  // and starts a fresh ownership for the current identity; ordinary tab return does not change it.
  const generation = useSyncExternalStore(controller.subscribe, () => controller.sessionGeneration);
  useEffect(() => active ? flow.attach() : undefined, [flow, active, generation]);
  useEffect(() => {
    if (!active) return;
    const visible = () => { if (document.visibilityState === 'visible') flow.resume(); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [flow, active]);
  const busy = flow.busy;
  useLayoutEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useLayoutEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  const timed = ticking.has(s.stage);
  useEffect(() => {
    if (!timed) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [timed]);
  // Entries belong to one operation. When it ends (success, cancellation, terminal failure, leaving Account or
  // identity change all return to idle) nothing typed survives in the retained Account surface. Recoverable
  // errors, number correction and tab visibility changes do not return to idle and keep the entries.
  useLayoutEffect(() => {
    if (s.stage !== 'idle') return;
    setCountry('AR'); setArea(''); setLocal(''); setInternational(''); setCode(''); setPassword(''); setInputError('');
  }, [s.stage]);
  // Codes belong to one SMS: a new send or a rejected code clears the field; passwords are never kept.
  useEffect(() => { setCode(''); }, [s.sentAt]);
  useEffect(() => { if (s.error?.field === 'code') setCode(''); if (s.stage !== 'reauth') setPassword(''); }, [s.error, s.stage]);
  const supported = s.status?.supportedCountries ?? [];
  useEffect(() => { if (supported.length && !supported.includes(country)) setCountry(supported.includes('AR') ? 'AR' : supported[0]!); }, [supported, country]);
  const previousStage = useRef(s.stage);
  useLayoutEffect(() => {
    const previous = previousStage.current;
    previousStage.current = s.stage;
    if (previous === s.stage) return;
    const target = s.stage === 'editing' ? firstField.current : s.stage === 'code' ? codeField.current : s.stage === 'reauth' ? passwordField.current : s.stage === 'idle' ? heading.current : null;
    target?.focus({ preventScroll: true });
  }, [s.stage]);

  const { status, stage } = s;
  if (status && !status.available && !status.verified) return null;
  const waiting = s.waitUntil !== null && now < s.waitUntil;
  const fieldError = inputError || (s.error?.field ? s.error.message : '');
  const generalError = s.error && !s.error.field ? s.error.message : '';
  const shown = s.attempt ? displayNumber(s.attempt.phoneNumber, country === 'AR' ? area.replace(/\D/g, '') : undefined) : '';
  const submitNumber = (event: FormEvent) => {
    event.preventDefault();
    if (busy || waiting) return;
    const result = internationalNumber(country === 'AR' ? { country: 'AR', area, local } : { country, international });
    if (!result.ok) { setInputError(result.message); return; }
    setInputError('');
    flow.submitNumber(result.phoneNumber);
  };
  const cancel = <button type="button" className="login-button login-outlined" disabled={busy} onClick={() => { setInputError(''); flow.cancel(); }}>Cancelar</button>;
  const errorId = `${id}-error`;
  return <section className="account-phone" aria-labelledby={`${id}-title`} aria-busy={busy || s.load === 'loading'}>
    <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>Verificación telefónica</h3>
    {!status && s.load !== 'failed' && <p role="status" className="account-phone-muted">Consultando la verificación telefónica…</p>}
    {!status && s.load === 'failed' && <>
      <p role="alert">No pudimos consultar la verificación telefónica.</p>
      <button type="button" className="login-button login-outlined" onClick={flow.retryLoad}>Reintentar</button>
    </>}
    {status && <>
      <p className="account-phone-state">
        <strong>{status.verified ? 'Número verificado' : 'Número sin verificar'}</strong>
        {status.verified && status.countryCode && status.lastDigits && <span> · {countryName(status.countryCode)} · terminado en {status.lastDigits}</span>}
      </p>
      {stage === 'idle' && <>
        <p className="account-phone-muted">Es opcional. Verificar tu número ayuda a futuras funciones de privacidad y seguridad. No se muestra a otras personas. Firebase, un servicio de Google, procesa el número para enviarte el código por SMS.</p>
        {!status.available && <p className="account-phone-muted">Por ahora no se puede verificar un número nuevo.</p>}
        <div className="account-phone-actions">
          {status.available && <button type="button" className="login-button login-outlined" onClick={() => { setInputError(''); flow.begin(); }}>{status.verified ? 'Cambiar número' : 'Verificar número'}</button>}
          {status.verified && <button type="button" className="login-button login-outlined" onClick={flow.requestRemoval}>Desvincular número</button>}
        </div>
      </>}
      {stage === 'editing' && <form className="account-phone-form" aria-label="Número de celular" noValidate onSubmit={submitNumber}>
        {supported.length > 1 && <label className="account-phone-country">País<select value={country} onChange={event => { setCountry(event.target.value); setInputError(''); }}>
          {supported.map(code => <option key={code} value={code}>{countryName(code)}</option>)}
        </select></label>}
        {country === 'AR' ? <>
          <p id={`${id}-hint`} className="account-phone-muted">Celular de {countryName('AR')}: código de área sin el 0 y número sin el 15.</p>
          <div className="account-phone-number">
            <span className="account-phone-prefix" aria-hidden="true">+54 9</span>
            <div className="login-field account-phone-area"><input ref={firstField} id={`${id}-area`} inputMode="numeric" autoComplete="tel-area-code" maxLength={4} placeholder=" " value={area}
              aria-invalid={!!fieldError} aria-describedby={`${id}-hint${fieldError ? ` ${errorId}` : ''}`} onChange={event => { setArea(event.target.value); setInputError(''); }}/><label htmlFor={`${id}-area`}>Área</label></div>
            <div className="login-field"><input id={`${id}-local`} inputMode="numeric" autoComplete="tel-local" maxLength={10} placeholder=" " value={local}
              aria-invalid={!!fieldError} aria-describedby={`${id}-hint${fieldError ? ` ${errorId}` : ''}`} onChange={event => { setLocal(event.target.value); setInputError(''); }}/><label htmlFor={`${id}-local`}>Número</label></div>
          </div>
        </> : <div className="login-field"><input ref={firstField} id={`${id}-international`} type="tel" inputMode="tel" autoComplete="tel" placeholder=" " value={international}
          aria-invalid={!!fieldError} aria-describedby={fieldError ? errorId : undefined} onChange={event => { setInternational(event.target.value); setInputError(''); }}/><label htmlFor={`${id}-international`}>Número con código de país</label></div>}
        {fieldError && <p id={errorId} role="alert" className="login-error">{fieldError}</p>}
        <div className="account-phone-actions">{cancel}<button type="submit" className="login-button login-primary" disabled={waiting || accountBusy}>Enviar código</button></div>
      </form>}
      {stage === 'reauth' && s.purpose && <div className="account-phone-form">
        <p>{reauthReason[s.purpose]}</p>
        {s.reauthMethod === 'google' ? <div className="account-phone-actions">{cancel}
          <button type="button" className="login-button login-primary" disabled={s.reauthPending || accountBusy} onClick={() => flow.reauthenticate()}>{s.reauthPending ? 'Esperando a Google…' : 'Continuar con Google'}</button>
        </div> : <form aria-label="Confirmar contraseña" noValidate onSubmit={event => { event.preventDefault(); const value = password; setPassword(''); flow.reauthenticate(value); }}>
          <div className="login-field"><input ref={passwordField} id={`${id}-password`} type="password" autoComplete="current-password" placeholder=" " value={password} disabled={s.reauthPending}
            aria-invalid={!!fieldError} aria-describedby={fieldError ? errorId : undefined} onChange={event => setPassword(event.target.value)}/><label htmlFor={`${id}-password`}>Contraseña de Reals</label></div>
          {fieldError && <p id={errorId} role="alert" className="login-error">{fieldError}</p>}
          <div className="account-phone-actions">{cancel}<button type="submit" className="login-button login-primary" disabled={s.reauthPending || accountBusy}>{s.reauthPending ? 'Confirmando…' : 'Confirmar'}</button></div>
        </form>}
      </div>}
      {(stage === 'starting' || stage === 'sending' || stage === 'confirming' || stage === 'submitting' || stage === 'checking' || stage === 'removing') && <div className="account-phone-form">
        <p role="status">{stage === 'starting' ? 'Preparando la verificación…' : stage === 'sending' ? `Enviando el código${shown ? ` a ${shown}` : ''}…` : stage === 'confirming' ? 'Verificando el código…' : stage === 'submitting' ? 'Confirmando la verificación…' : stage === 'removing' ? 'Desvinculando el número…' : 'Consultando el estado…'}</p>
        {(stage === 'sending' || stage === 'confirming') && <div className="account-phone-actions">{cancel}</div>}
      </div>}
      {stage === 'send' && <div className="account-phone-form">
        <p>Vamos a enviar un código por SMS a <span className="account-phone-number-text">{shown}</span>.</p>
        <div className="account-phone-actions">
          {cancel}
          <button type="button" className="login-button login-outlined" onClick={flow.edit}>Cambiar número</button>
          <button type="button" className="login-button login-primary" onClick={flow.sendCode}>Enviar código</button>
        </div>
      </div>}
      {stage === 'code' && s.attempt && <form className="account-phone-form" aria-label="Código de verificación" noValidate onSubmit={event => { event.preventDefault(); flow.confirmCode(code); }}>
        <p>Enviamos un código por SMS a <span className="account-phone-number-text">{shown}</span>.</p>
        <p className="account-phone-muted" aria-live="off">{now < s.attempt.deadline ? `Tenés ${clock(s.attempt.deadline - now)} para completar la verificación.` : 'Este intento venció. Pedí un código nuevo.'}</p>
        <div className="login-field"><input ref={codeField} id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]*" placeholder=" " value={code}
          aria-invalid={!!fieldError} aria-describedby={fieldError ? errorId : undefined} onChange={event => setCode(event.target.value.replace(/\D/g, ''))}/><label htmlFor={`${id}-code`}>Código de 6 dígitos</label></div>
        {fieldError && <p id={errorId} role="alert" className="login-error">{fieldError}</p>}
        <div className="account-phone-actions">
          <button type="submit" className="login-button login-primary">Verificar código</button>
          <button type="button" className="login-button login-outlined" disabled={s.sentAt !== null && now < s.sentAt + resendCooldownMs} onClick={flow.sendCode}>
            {s.sentAt !== null && now < s.sentAt + resendCooldownMs ? `Reenviar código (${clock(s.sentAt + resendCooldownMs - now)})` : 'Reenviar código'}
          </button>
          <button type="button" className="login-button login-outlined" onClick={flow.edit}>Cambiar número</button>
          {cancel}
        </div>
      </form>}
      {stage === 'retry' && <div className="account-phone-actions">
        {cancel}
        <button type="button" className="login-button login-primary" disabled={waiting || accountBusy} onClick={flow.retrySubmission}>{s.proofHeld ? 'Reintentar' : 'Continuar'}</button>
      </div>}
      {stage === 'unknown' && <div className="account-phone-actions">{cancel}<button type="button" className="login-button login-primary" onClick={flow.checkStatus}>Consultar estado</button></div>}
      {stage === 'confirmRemove' && <div className="account-phone-form">
        <p>¿Desvincular tu número verificado? Vas a poder verificar uno nuevo cuando quieras.</p>
        <div className="account-phone-actions">{cancel}<button type="button" className="login-button login-primary" disabled={accountBusy} onClick={flow.confirmRemoval}>Desvincular número</button></div>
      </div>}
    </>}
    {generalError && <p role="alert" className="login-error">{generalError}</p>}
    {s.notice && stage === 'idle' && <p role="status">{s.notice}</p>}
    <div ref={host} className="account-phone-recaptcha"/>
  </section>;
}
