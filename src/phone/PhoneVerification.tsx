import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ClipboardEvent, FormEvent, RefObject } from 'react';
import type { SessionController } from '../auth/session';
import { countryName, displayNumber, internationalNumber, startableProviders } from './contracts';
import { PhoneVerificationFlow } from './flow';
import type { AccountExclusion, PhoneSnapshot, Stage } from './flow';
import { PhoneDialog } from './PhoneDialog';
import type { PhoneAuthFactory } from './secondaryAuth';
import './phone.css';

const ticking: ReadonlySet<Stage> = new Set(['telegramWaiting', 'editing', 'send', 'code', 'retry']);
const reauthReason = { restart: 'Para empezar una verificación nueva, confirmá que sos vos.', start: 'Para cambiar tu número verificado, confirmá que sos vos.', complete: 'Para terminar de cambiar tu número verificado, confirmá que sos vos.', remove: 'Para desvincular tu número, confirmá que sos vos.' } as const;
const titles = { verify: 'Verificar número', replace: 'Cambiar número verificado', remove: 'Desvincular número' } as const;
function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
const digitsOnly = (value: string) => value.replace(/\D/g, '').slice(0, 6);

/**
 * The modal body shown for a flow stage. Transient stages keep the body of the step they belong to, so waiting
 * never replaces the layout: only the status line and the primary action change. Presentation only; the flow
 * stage stays the single source of truth.
 */
type View = 'telegramWaiting' | 'telegramFallback' | 'number' | 'send' | 'code' | 'reauth' | 'status' | 'remove' | 'result';
function viewOf(s: PhoneSnapshot): View {
  switch (s.stage) {
    case 'telegramWaiting': case 'telegramFallback': return s.stage;
    case 'editing': return 'number';
    case 'starting': return s.attempt ? (s.sentAt !== null ? 'code' : 'send') : 'number';
    case 'send': return 'send';
    case 'sending': return s.sentAt !== null ? 'code' : 'send';
    case 'submitting': return s.provider === 'TELEGRAM' ? 'status' : 'code';
    case 'code': case 'confirming': case 'retry': return 'code';
    case 'reauth': return 'reauth';
    case 'checking': case 'unknown': return s.operation === 'remove' ? 'remove' : 'status';
    case 'confirmRemove': case 'removing': return 'remove';
    case 'idle': return 'result';
  }
}
function progress(s: PhoneSnapshot, shown: string): string {
  if (s.reauthPending) return s.reauthMethod === 'google' ? 'Esperando la confirmación de Google…' : 'Confirmando tu identidad…';
  switch (s.stage) {
    case 'starting': return 'Preparando la verificación…';
    case 'sending': return `Enviando el código${shown ? ` a ${shown}` : ''}…`;
    case 'confirming': return 'Verificando el código…';
    case 'submitting': return 'Confirmando la verificación…';
    case 'checking': return 'Consultando el estado…';
    case 'removing': return 'Desvinculando el número…';
    default: return '';
  }
}

/** Six visual slots backed by one accessible input (presentation equivalent of the Admin code field). */
function CodeSlots({ id, value, onChange, disabled, invalid, describedBy, inputRef }: { id: string; value: string; onChange: (value: string) => void; disabled: boolean; invalid: boolean; describedBy?: string | undefined; inputRef: RefObject<HTMLInputElement | null> }) {
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '');
    event.preventDefault();
    if (!pasted) return;
    // A complete pasted code replaces the entry; a fragment is appended. Leading zeros are kept as text.
    onChange(digitsOnly(pasted.length >= 6 ? pasted : value + pasted));
  };
  return <div className="phone-otp">
    <label htmlFor={id}>Código de 6 dígitos</label>
    <div className="phone-otp-field" data-invalid={invalid || undefined} data-disabled={disabled || undefined}>
      <div className="phone-otp-slots" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <span key={index} data-active={!disabled && index === Math.min(value.length, 5) ? '' : undefined}>
        {value[index] ?? ''}{!disabled && index === value.length && <i className="phone-otp-caret"/>}
      </span>)}</div>
      <input ref={inputRef} id={id} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]*" value={value} disabled={disabled}
        aria-invalid={invalid} aria-describedby={describedBy} onChange={event => onChange(digitsOnly(event.target.value))} onPaste={paste}/>
    </div>
  </div>;
}

/**
 * Account section for optional phone verification. `active` is true only while the Account surface is
 * shown: leaving Account ends the local operation and releases its resources; returning revalidates the
 * status silently. `exclusion` serializes its writes and primary reauthentication with other sensitive Account
 * operations; `accountBusy` disables the actions that would need it while such an operation is pending.
 *
 * Cuenta keeps the authoritative summary; every operation runs in one modal (`PhoneDialog`) that is open
 * exactly while the flow is not idle, plus an explicit acknowledgement of a finished operation's outcome.
 * `onOpenChange` lets Account lock navigation while it is shown (Back dismisses it instead).
 */
export function PhoneVerification({ controller, factory, active, onBusyChange, onOpenChange, exclusion, subsection = false, onEnter, onSettled, accountBusy = false }: { controller: SessionController; factory: PhoneAuthFactory; active: boolean; onBusyChange?: (busy: boolean) => void; onOpenChange?: (open: boolean) => void; exclusion?: AccountExclusion; subsection?: boolean; onEnter?: (() => void) | undefined; onSettled?: () => void; accountBusy?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [flow] = useState(() => new PhoneVerificationFlow(controller, factory, () => host.current, undefined, exclusion));
  const s = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const id = useId();
  const [country, setCountry] = useState('AR'), [area, setArea] = useState(''), [local, setLocal] = useState(''), [international, setInternational] = useState('');
  const [code, setCode] = useState(''), [password, setPassword] = useState(''), [inputError, setInputError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const section = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null), firstField = useRef<HTMLInputElement>(null), codeField = useRef<HTMLInputElement>(null), passwordField = useRef<HTMLInputElement>(null), done = useRef<HTMLButtonElement>(null);

  // A session generation change (identity replacement, access revocation, sign-out) ends the operation at once
  // and starts a fresh ownership for the current identity; ordinary tab return does not change it.
  const generation = useSyncExternalStore(controller.subscribe, () => controller.sessionGeneration);
  useLayoutEffect(() => active ? flow.attach() : undefined, [flow, active, generation]);
  useEffect(() => {
    if (!active) return;
    const visible = () => { if (document.visibilityState === 'visible') flow.resume(); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [flow, active]);
  const busy = flow.busy;
  useLayoutEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useLayoutEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  // The outcome of an operation that ended with feedback stays in the modal until acknowledged. It is derived when
  // the stage changes (adjusting state during render, so the modal never unmounts between the last stage and the
  // outcome) and is dropped when Account is left. Cancellation, detachment and identity change carry no feedback.
  const [result, setResult] = useState(false);
  const [seenGeneration, setSeenGeneration] = useState(generation);
  if (seenGeneration !== generation) { setSeenGeneration(generation); setResult(false); }
  const feedback = s.stage === 'idle' ? s.error ?? s.notice : null;
  const [previousFeedback, setPreviousFeedback] = useState(feedback);
  if (previousFeedback !== feedback) {
    setPreviousFeedback(feedback);
    setResult(active && !!feedback);
  }
  if (result && !active) setResult(false);
  const open = active && (s.stage !== 'idle' || result);
  useLayoutEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useLayoutEffect(() => () => onOpenChange?.(false), [onOpenChange]);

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
  }, [s.stage, generation]);
  // Codes belong to one SMS: a new send or a rejected code clears the field; passwords are never kept.
  useEffect(() => { setCode(''); }, [s.sentAt]);
  useEffect(() => { if (s.error?.field === 'code') setCode(''); if (s.stage !== 'reauth') setPassword(''); }, [s.error, s.stage]);
  const supported = s.status?.supportedCountries ?? [];
  useEffect(() => { if (supported.length && !supported.includes(country)) setCountry(supported.includes('AR') ? 'AR' : supported[0]!); }, [supported, country]);
  // Focus follows the step: its entry field, or the outcome's Listo. When the focused control was disabled by a
  // pending step, focus moves to the dialog title. Focus inside a provider challenge (outside the panel and the
  // inert application) is never taken away.
  const previousStage = useRef<Stage | null>(null);
  useLayoutEffect(() => {
    if (!open) { previousStage.current = null; return; }
    const previous = previousStage.current;
    if (previous === s.stage) return;
    previousStage.current = s.stage;
    const target = s.stage === 'editing' ? firstField.current : s.stage === 'code' ? codeField.current
      : s.stage === 'reauth' && s.reauthMethod === 'password' ? passwordField.current : s.stage === 'idle' ? done.current : null;
    if (target) { target.focus(); return; }
    const focused = document.activeElement;
    if (!focused || focused === document.body || (focused instanceof HTMLElement && (focused.closest('[inert]') || focused.matches(':disabled')))) title.current?.focus({ preventScroll: true });
  });

  useLayoutEffect(() => {
    if (active && s.load !== 'loading') onSettled?.();
  }, [active, s.load, onSettled]);
  const { status, stage } = s;
  if (!status && s.load !== 'failed') return null;
  const providers = status ? startableProviders(status) : [];
  if (status && !providers.length && !status.verified && !open) return null;
  const waiting = s.waitUntil !== null && now < s.waitUntil;
  const fieldError = inputError || (s.error?.field ? s.error.message : '');
  const generalError = s.error && !s.error.field ? s.error.message : '';
  const shown = s.attempt ? displayNumber(s.attempt.phoneNumber, country === 'AR' ? area.replace(/\D/g, '') : undefined) : '';
  const view = viewOf(s);
  const working = progress(s, shown);
  const cooling = now < s.sendAllowedAt;
  const sendLabel = cooling ? `Enviar código (${clock(s.sendAllowedAt - now)})` : 'Enviar código';
  const submitNumber = (event: FormEvent) => {
    event.preventDefault();
    if (busy || waiting || stage !== 'editing') return;
    if (s.provider === 'TELEGRAM') { setInputError(''); flow.submitTelegram(); return; }
    const parsed = internationalNumber(country === 'AR' ? { country: 'AR', area, local } : { country, international });
    if (!parsed.ok) { setInputError(parsed.message); return; }
    setInputError('');
    flow.submitNumber(parsed.phoneNumber);
  };
  // Local cancellation only. A pending write or reauthentication cannot be cancelled, so Escape, Back and
  // Cancelar do nothing until it settles; the outcome view is simply acknowledged.
  const dismiss = () => {
    if (stage === 'idle') { setResult(false); return; }
    if (flow.busy) return;
    setInputError('');
    flow.cancel();
  };
  const errorId = `${id}-error`, generalId = `${id}-general`, hintId = `${id}-hint`;
  const describe = (...ids: (string | false)[]) => ids.filter(Boolean).join(' ') || undefined;
  const numberDisabled = stage !== 'editing';
  const masked = status?.verified && status.countryCode && status.lastDigits ? `${countryName(status.countryCode)} · terminado en ${status.lastDigits}` : '';

  // Primary action: one slot with a stable size; while a step is pending it keeps its place and announces the step.
  let primary: { label: string; pending?: boolean; disabled?: boolean; form?: string; onClick?: () => void };
  switch (view) {
    case 'telegramWaiting': primary = { label: 'Esperando a Telegram…', pending: true }; break;
    case 'telegramFallback': primary = { label: 'Continuar en esta pestaña', onClick: () => flow.submitTelegram(true) }; break;
    case 'number': primary = stage === 'starting' ? { label: 'Preparando…', pending: true } : { label: s.provider === 'TELEGRAM' ? 'Continuar con Telegram' : sendLabel, form: `${id}-number`, disabled: cooling || waiting || accountBusy }; break;
    case 'send': primary = stage === 'send' ? { label: sendLabel, disabled: cooling, onClick: flow.sendCode } : { label: stage === 'starting' ? 'Preparando…' : 'Enviando…', pending: true }; break;
    case 'code':
      primary = stage === 'retry' ? { label: s.proofHeld ? 'Reintentar' : 'Continuar', disabled: waiting || accountBusy, onClick: flow.retrySubmission }
        : stage === 'code' ? { label: 'Verificar código', form: `${id}-code` }
          : { label: stage === 'confirming' ? 'Verificando…' : stage === 'submitting' ? 'Confirmando…' : stage === 'starting' ? 'Preparando…' : 'Enviando…', pending: true };
      break;
    case 'reauth':
      primary = s.reauthMethod === 'google'
        ? { label: s.reauthPending ? 'Esperando a Google…' : 'Continuar con Google', pending: s.reauthPending, disabled: accountBusy, onClick: () => flow.reauthenticate() }
        : { label: s.reauthPending ? 'Confirmando…' : 'Confirmar', pending: s.reauthPending, disabled: accountBusy, form: `${id}-password` };
      break;
    case 'status': primary = stage === 'unknown' ? { label: 'Consultar estado', onClick: flow.checkStatus } : { label: stage === 'submitting' ? 'Confirmando…' : 'Consultando…', pending: true }; break;
    case 'remove': primary = stage === 'confirmRemove' ? { label: 'Desvincular número', disabled: accountBusy, onClick: flow.confirmRemoval } : { label: stage === 'removing' ? 'Desvinculando…' : 'Consultando…', pending: true }; break;
    case 'result': primary = { label: 'Listo', onClick: () => setResult(false) }; break;
  }
  const operation = s.operation ?? (status?.verified ? 'replace' : 'verify');
  const privacy = 'Tu número nunca se muestra a otras personas.' +
    (status?.publicBadgeEnabled ? ' Las personas con acceso a tu perfil o primer chat pueden ver que lo verificaste.' : '') +
    (providers.includes('TELEGRAM') ? ' Con Telegram compartís el número verificado de tu cuenta. Los beneficios son los mismos que con SMS.' : '') +
    (providers.includes('FIREBASE') ? ' Firebase, un servicio de Google, procesa el número para enviarte el código por SMS.' : '');
  const dialogTitle = titles[operation];

  if (status && onEnter && !open) return <button type="button" data-phone-entry className="login-button login-outlined account-phone-entry" disabled={accountBusy} onClick={onEnter}>
    <span>Verificación telefónica</span><small data-verified={status.verified}>{status.verified && <span aria-hidden="true">✓ </span>}{status.verified ? 'Verificado' : 'Sin verificar'}</small>
  </button>;
  return <section ref={section} className="account-phone" aria-label={subsection ? 'Estado de verificación' : undefined} aria-labelledby={subsection ? undefined : `${id}-title`} aria-busy={busy || s.load === 'loading'}>
    {!subsection && <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>Verificación telefónica</h3>}
    {!status && s.load === 'failed' && <>
      <p role="alert">No pudimos consultar la verificación telefónica.</p>
      <div className="account-phone-actions"><button type="button" className="login-button login-outlined" onClick={flow.retryLoad}>Reintentar</button></div>
    </>}
    {status && <>
      <p className="account-phone-state">
        <strong>{status.verified ? 'Número verificado' : 'Número sin verificar'}</strong>
        {masked && <span> · {masked}</span>}
      </p>
      <p className="account-phone-muted">Es opcional. {privacy}</p>
      {!providers.length && <p className="account-phone-muted">Por ahora no se puede verificar un número nuevo.</p>}
      <div className="account-phone-actions">
        {providers.length > 0 && <button type="button" className={status.verified ? 'login-button login-outlined' : 'login-button login-primary'} onClick={event => { opener.current = event.currentTarget; setInputError(''); flow.begin(); }}>{status.verified ? 'Cambiar número' : 'Verificar número'}</button>}
        {status.verified && <button type="button" className="login-button login-outlined" onClick={event => { opener.current = event.currentTarget; flow.requestRemoval(); }}>Desvincular número</button>}
      </div>
      {(status.publicBadgeEnabled || status.activeMatchBonusMax > 0 || status.verifiedPhoneRankingBenefitAvailable) && <div className="phone-benefits-info">
        <button className="phone-link-button phone-benefits-trigger" type="button" popoverTarget={id+'-benefits'}><span className="phone-benefits-icon" aria-hidden="true"/><span>{status.verified ? 'Beneficios de tu verificación' : 'Beneficios de verificar tu número'}</span></button>
        <div className="phone-benefits" popover="auto" id={id+'-benefits'} role="region" aria-labelledby={id+'-benefits-title'}>
          <h4 id={id+'-benefits-title'}>Beneficios de la verificación</h4>
          <ul>
            {status.publicBadgeEnabled && <li>Distintivo de teléfono verificado en tu perfil.</li>}
            {status.verifiedPhoneRankingBenefitAvailable && <li>Posibilidad de priorizar personas con teléfono verificado.</li>}
            {status.activeMatchBonusMax > 0 && <li>{status.activeMatchBonusMax === 1 ? 'Hasta un match activo adicional.' : `Hasta ${status.activeMatchBonusMax} matches activos adicionales.`} El límite de confiabilidad de tu cuenta puede reducir este beneficio.</li>}
          </ul>
          <button className="phone-link-button phone-benefits-close" type="button" popoverTarget={id+'-benefits'} popoverTargetAction="hide">Cerrar</button>
        </div>
      </div>}
    </>}
    {open && <PhoneDialog labelledBy={`${id}-dialog-title`} describedBy={`${id}-dialog-description`} appRoot={section} returnFocus={opener} fallbackFocus={heading} onDismiss={dismiss} panel={panel}>
      <div className="phone-dialog-scroll">
      <header className="phone-dialog-header">
        <h2 id={`${id}-dialog-title`} ref={title} tabIndex={-1}>{dialogTitle}</h2>
        <p id={`${id}-dialog-description`}>{operation === 'remove' ? 'Tu número deja de estar asociado a tu cuenta de Reals.' : privacy}</p>
        <div className="brand-divider" aria-hidden="true"><span/></div>
      </header>
      <div className="phone-dialog-body">
        {view === 'number' && <form id={`${id}-number`} className="phone-dialog-form" aria-label="Número de celular" noValidate onSubmit={submitNumber}>
          {providers.length > 1 && <label className="account-phone-country">Método de verificación<select value={s.provider} disabled={numberDisabled}
            onChange={event => flow.selectProvider(event.target.value === 'TELEGRAM' ? 'TELEGRAM' : 'FIREBASE')}>
            <option value="TELEGRAM">Telegram (sin SMS)</option><option value="FIREBASE">SMS</option>
          </select></label>}
          {s.provider === 'FIREBASE' && <>{supported.length > 1 && <label className="account-phone-country">País<select value={country} disabled={numberDisabled} onChange={event => { setCountry(event.target.value); setInputError(''); }}>
            {supported.map(item => <option key={item} value={item}>{countryName(item)}</option>)}
          </select></label>}
          {country === 'AR' ? <>
            <div className="phone-number-row">
              <span className="phone-number-prefix" aria-hidden="true">+54 9</span>
              <div className="login-field"><input ref={firstField} id={`${id}-area`} inputMode="numeric" autoComplete="tel-area-code" maxLength={4} placeholder=" " value={area} disabled={numberDisabled}
                aria-invalid={!!fieldError} aria-describedby={describe(hintId, !!fieldError && errorId)} onChange={event => { setArea(event.target.value); setInputError(''); }}/><label htmlFor={`${id}-area`}>Área</label></div>
              <div className="login-field"><input id={`${id}-local`} inputMode="numeric" autoComplete="tel-local" maxLength={10} placeholder=" " value={local} disabled={numberDisabled}
                aria-invalid={!!fieldError} aria-describedby={describe(hintId, !!fieldError && errorId)} onChange={event => { setLocal(event.target.value); setInputError(''); }}/><label htmlFor={`${id}-local`}>Número</label></div>
            </div>
            <p id={hintId} className="phone-hint">Celular de {countryName('AR')}. Área sin el 0 inicial (por ejemplo, 11 o 351) y número sin el 15.</p>
          </> : <div className="login-field"><input ref={firstField} id={`${id}-international`} type="tel" inputMode="tel" autoComplete="tel" placeholder=" " value={international} disabled={numberDisabled}
            aria-invalid={!!fieldError} aria-describedby={describe(!!fieldError && errorId)} onChange={event => { setInternational(event.target.value); setInputError(''); }}/><label htmlFor={`${id}-international`}>Número con código de país</label></div>}</>}
          {fieldError && <p id={errorId} role="alert" className="phone-field-error">{fieldError}</p>}
        </form>}
        {view === 'telegramWaiting' && <p>Autorizá a Telegram a compartir tu número. Te quedan {clock((s.waitUntil ?? now) - now)}. Si cerraste la ventana, cancelá para empezar de nuevo.</p>}
        {view === 'telegramFallback' && <p>No se pudo abrir otra ventana. Podés continuar en esta pestaña y volver a Reals después de autorizar.</p>}
        {view === 'send' && <div className="phone-dialog-form">
          <p>Vamos a enviar un código por SMS a <span className="account-phone-number-text">{shown}</span>.</p>
          {s.sentAt === null && <div className="phone-dialog-links"><button type="button" className="phone-link-button" disabled={stage !== 'send'} onClick={flow.edit}>Editar número</button></div>}
        </div>}
        {view === 'code' && <form id={`${id}-code`} className="phone-dialog-form" aria-label="Código de verificación" noValidate onSubmit={event => { event.preventDefault(); flow.confirmCode(code); }}>
          <p>Enviamos un código por SMS a <span className="account-phone-number-text">{shown}</span>.</p>
          <CodeSlots id={`${id}-code-input`} inputRef={codeField} value={code} onChange={value => setCode(value)} disabled={stage !== 'code'} invalid={!!fieldError}
            describedBy={describe(`${id}-deadline`, !!fieldError && errorId)}/>
          {fieldError && <p id={errorId} role="alert" className="phone-field-error">{fieldError}</p>}
          <p id={`${id}-deadline`} className="account-phone-muted phone-deadline" aria-live="off">{s.attempt && now < s.attempt.deadline ? `Tenés ${clock(s.attempt.deadline - now)} para completar la verificación.` : 'Este intento venció. Pedí un código nuevo.'}</p>
          <div className="phone-dialog-links">
            <button type="button" className="phone-link-button" disabled={stage !== 'code' || cooling} onClick={flow.sendCode}>
              {stage === 'code' && cooling ? `Reenviar código (${clock(s.sendAllowedAt - now)})` : 'Reenviar código'}
            </button>
          </div>
        </form>}
        {view === 'reauth' && s.purpose && <div className="phone-dialog-form">
          <p>{reauthReason[s.purpose]}</p>
          {s.reauthMethod === 'google' ? <p className="account-phone-muted">Se abre una ventana de Google para confirmar la misma cuenta con la que ingresaste.</p>
            : <form id={`${id}-password`} aria-label="Confirmar contraseña" noValidate onSubmit={event => { event.preventDefault(); if (s.reauthPending) return; const value = password; setPassword(''); flow.reauthenticate(value); }}>
              <div className="login-field"><input ref={passwordField} id={`${id}-password-input`} type="password" autoComplete="current-password" placeholder=" " value={password} disabled={s.reauthPending}
                aria-invalid={!!fieldError} aria-describedby={describe(!!fieldError && errorId)} onChange={event => setPassword(event.target.value)}/><label htmlFor={`${id}-password-input`}>Contraseña de Reals</label></div>
              {fieldError && <p id={errorId} role="alert" className="phone-field-error">{fieldError}</p>}
            </form>}
        </div>}
        {view === 'status' && <div className="phone-dialog-form"><p>{stage === 'submitting' ? 'Confirmamos con Reals la verificación de Telegram.' : 'Consultamos en Reals si tu número quedó verificado. No se envía ningún código nuevo.'}</p></div>}
        {view === 'remove' && <div className="phone-dialog-form">
          <p>¿Desvincular tu número verificado{masked ? ` (${masked})` : ''}? Vas a poder verificar uno nuevo cuando quieras.</p>
        </div>}
        {view === 'result' && <div className="phone-dialog-form">
          {s.notice && <p role="status" className="phone-result">{s.notice}</p>}
          {s.error && <p role="alert" className="phone-result phone-result-error">{s.error.message}</p>}
        </div>}
      </div>
      {/* Present in every step, so the actions keep their place; the outcome's own message is in the body. */}
      <div className="phone-dialog-messages">{view !== 'result' && <>
        <p role="status" className="phone-progress">{working}</p>
        {generalError && <p id={generalId} role="alert" className="phone-general-error">{generalError}</p>}
      </>}</div>
      </div>
      <div className="phone-dialog-actions">
        {view !== 'result' && <button type="button" className="login-button login-outlined" disabled={busy} onClick={dismiss}>Cancelar</button>}
        <button ref={view === 'result' ? done : undefined} type={primary.form ? 'submit' : 'button'} form={primary.form} className="login-button login-primary phone-dialog-primary"
          disabled={primary.disabled} aria-disabled={primary.pending || undefined} data-pending={primary.pending || undefined}
          onClick={primary.pending ? event => event.preventDefault() : primary.onClick}>{primary.pending && <span aria-hidden="true" className="phone-spinner"/>}{primary.label}</button>
      </div>
      {/* The reCAPTCHA host stays mounted for the whole operation: stage changes never remount it. */}
      <div ref={host} className="account-phone-recaptcha"/>
    </PhoneDialog>}
  </section>;
}
