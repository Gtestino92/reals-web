import { recordPhoneBenefits } from './invitationBenefits';
import { ApiError } from '../auth/api';
import { errorCode, safeMessage } from '../auth/errors';
import type { SessionController } from '../auth/session';
import { correlate, hasReturn, invalidateReturn, openTelegramWindow, preparePopup, prepareRedirect, restartMessage, takeReturn, telegramAttempts, telegramOrigin } from './telegram';
import { startableProviders, type PhoneProvider, attemptsPath, completionPath, parseAttempt, parseStatus, removedStatus, statusPath } from './contracts';
import type { PhoneAttempt, PhoneStatus } from './contracts';
import type { PhoneAuthFactory, PhoneAuthSession } from './secondaryAuth';

/**
 * One owner for the phone verification status and the single active operation (PHONE-01-W).
 *
 * - `op` identifies the active operation. Every await re-checks it, the attachment and the session
 *   generation, so late Firebase callbacks and HTTP responses of a cancelled, superseded or retired
 *   operation never install anything.
 * - Status installations carry a sequence number taken when their request starts; an older read cannot
 *   overwrite a newer read or mutation result. Mutations abort the in-flight status read.
 * - The secondary Firebase session, the attempt, the code and the secondary ID token exist only in memory
 *   for the active operation and are discarded on success, terminal failure, cancellation, detachment
 *   (unmount or leaving Account) and identity change. Cancellation never calls the backend.
 * - Countdowns are advisory. Only backend responses change the displayed association.
 * - Primary reauthentication and the attempt, completion and removal writes hold the Account exclusion
 *   (`AccountExclusion`) for exactly as long as they are pending, so they never overlap a password change or
 *   an account deletion. A refused claim leaves a recoverable state with the user's input intact.
 */
export type Stage = 'telegramWaiting' | 'telegramFallback' | 'idle' | 'editing' | 'reauth' | 'starting' | 'send' | 'sending' | 'code' | 'confirming' | 'submitting' | 'retry' | 'checking' | 'unknown' | 'confirmRemove' | 'removing';
export type Purpose = 'restart' | 'start' | 'complete' | 'remove';
export type ReauthMethod = 'google' | 'password';
/** What the user opened: a first verification, a replacement of the current association or its removal. */
export type Operation = 'verify' | 'replace' | 'remove';
export interface PhoneSnapshot {
  provider: PhoneProvider;
  load: 'loading' | 'ready' | 'absent' | 'failed';
  status: PhoneStatus | null;
  stage: Stage;
  purpose: Purpose | null;
  reauthMethod: ReauthMethod | null;
  reauthPending: boolean;
  /** Backend-normalized number of the current attempt and its advisory local deadline. */
  attempt: { phoneNumber: string; deadline: number } | null;
  sendAllowedAt: number;
  sentAt: number | null;
  error: { message: string; field: 'number' | 'code' | 'password' | null } | null;
  notice: string | null;
  waitUntil: number | null;
  proofHeld: boolean;
  replacing: boolean;
  /** The kind of the current (or last finished) operation; presentation only, never decides an outcome. */
  operation: Operation | null;
}
type Controller = Pick<SessionController, 'snapshot' | 'request' | 'primaryAuthentication' | 'reauthenticatePrimary' | 'sessionGeneration' | 'hasPasswordProvider'>;
/** Account-wide mutual exclusion. `acquire` returns an idempotent release, or null while another operation holds it. */
export interface AccountExclusion { acquire(): (() => void) | null }
const unrestricted: AccountExclusion = { acquire: () => () => {} };

const resendCooldownMs = 60_000;
/** Backend proof freshness is 300 s from the provider auth_time; keep a margin for the request. */
export const proofRetentionMs = 270_000;
/** Recent primary authentication is 300 s by default; prompt slightly early. */
const recentMarginMs = 20_000;
const transientRetryMs = 3_000;
const busyStages: ReadonlySet<Stage> = new Set(['starting', 'submitting', 'removing', 'checking']);
/** Stages that write or may reauthenticate the primary account; `checking` is only a status read. */
const exclusiveStages: ReadonlySet<Stage> = new Set(['starting', 'submitting', 'removing']);
const accountBusy = 'Esperá a que termine la otra operación de tu cuenta e intentá de nuevo.';
const initial: PhoneSnapshot = {
  provider: 'FIREBASE', load: 'loading', status: null, stage: 'idle', purpose: null, reauthMethod: null, reauthPending: false, attempt: null,
  sendAllowedAt: 0, sentAt: null, error: null, notice: null, waitUntil: null, proofHeld: false, replacing: false, operation: null,
};

function wait(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isSafeInteger(seconds) || seconds <= 0) return '';
  const [amount, unit] = seconds < 3600 ? [Math.ceil(seconds / 60), 'minuto'] : [Math.ceil(seconds / 3600), 'hora'];
  return ` Podés volver a intentar en aproximadamente ${amount} ${unit}${amount === 1 ? '' : 's'}.`;
}
function telegramRejection(error: ApiError): string {
  if (error.kind === 'attestation') return safeMessage(error);
  if (error.status === 429) return 'Hay demasiados intentos.' + (wait(error.retryAfterSeconds) || ' Intentá más tarde.');
  switch (error.code) {
    case 'PHONE_NUMBER_MISMATCH': return 'Revisá el número asociado a tu cuenta de Telegram y empezá de nuevo.';
    case 'PHONE_PROOF_INVALID': case 'PHONE_PROOF_IDENTITY_REJECTED':
      return 'No pudimos verificar tu número. Empezá de nuevo y autorizá a Telegram a compartir tu número verificado.';
    case 'PHONE_NUMBER_ALREADY_ASSOCIATED': return 'Este número no se puede usar con esta cuenta. Probá con otro número.';
    case 'PHONE_VERIFICATION_ATTEMPT_EXPIRED': case 'PHONE_PROOF_STALE':
      return 'La verificación venció. Empezá un intento nuevo.';
    case 'PHONE_VERIFICATION_ATTEMPT_STALE': case 'PHONE_VERIFICATION_ATTEMPT_NOT_FOUND': case 'PHONE_PROOF_ALREADY_USED':
      return 'Este intento ya no es válido. Empezá uno nuevo.';
    default: return 'No pudimos completar la verificación con Telegram. Empezá de nuevo.';
  }
}
const unavailable = 'La verificación telefónica no está disponible por ahora. Intentá de nuevo más tarde.';
const network = 'No pudimos conectar con Reals. Revisá tu conexión e intentá de nuevo.';
const firebaseNetwork = 'No pudimos conectar con el servicio de verificación. Revisá tu conexión e intentá de nuevo.';
export function sendMessage(error: unknown): string {
  const code = errorCode(error);
  // Identity Toolkit may return a quota description instead of a symbolic error.
  // Firebase Auth converts unknown server error strings into dynamic auth codes.
  const normalizedCode = code.startsWith('auth/quota-exceeded-for-quota-metric-')
    ? 'auth/quota-exceeded'
    : code;
  switch (normalizedCode) {
    case 'auth/quota-exceeded': return 'La verificación por SMS no está disponible temporalmente. Se alcanzó el límite de envíos del servicio. Intentá más tarde.';
    case 'auth/too-many-requests': return 'Hubo demasiados intentos. Esperá un rato antes de pedir otro código.';
    case 'auth/operation-not-allowed': case 'auth/billing-not-enabled': case 'auth/admin-restricted-operation':
      return 'La verificación por SMS no está disponible en este momento. Intentá de nuevo más tarde.';
    case 'auth/captcha-check-failed': case 'auth/invalid-app-credential': case 'auth/missing-app-credential': case 'auth/invalid-recaptcha-token':
    case 'auth/missing-recaptcha-token': case 'auth/recaptcha-not-enabled': case 'auth/invalid-recaptcha-action': case 'auth/invalid-recaptcha-version':
      return 'No pudimos completar la verificación de seguridad. Intentá de nuevo.';
    case 'auth/network-request-failed': case 'auth/timeout': return firebaseNetwork;
    case 'auth/unauthorized-domain': case 'auth/app-not-authorized': return 'Este sitio no está autorizado para verificar números. Contactá al operador.';
    default: return 'No pudimos enviar el código. Intentá de nuevo.';
  }
}
export function reauthMessage(error: unknown): string {
  switch (errorCode(error)) {
    case 'auth/wrong-password': case 'auth/invalid-credential': case 'auth/invalid-login-credentials': return 'La contraseña no es correcta.';
    case 'auth/popup-closed-by-user': case 'auth/cancelled-popup-request': case 'auth/user-cancelled': return 'Cancelaste la confirmación con Google.';
    case 'auth/popup-blocked': return 'El navegador bloqueó la ventana de Google. Permití ventanas emergentes e intentá nuevamente.';
    case 'auth/user-mismatch': return 'Elegí la misma cuenta de Google con la que ingresaste a Reals.';
    case 'auth/too-many-requests': return 'Hubo demasiados intentos. Esperá antes de volver a intentar.';
    case 'auth/network-request-failed': return firebaseNetwork;
    default: return 'No pudimos confirmar tu identidad. Intentá de nuevo.';
  }
}
const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export class PhoneVerificationFlow {
  snapshot: PhoneSnapshot = initial;
  private readonly listeners = new Set<() => void>();
  private op = 0;
  private attached = false;
  private generation: number;
  private session: PhoneAuthSession | null = null;
  private attempt: (PhoneAttempt & { deadline: number }) | null = null;
  private proof: { token: string; deadline: number } | null = null;
  private proofTimer: ReturnType<typeof setTimeout> | undefined;
  private child: Window | null = null;
  private fallbackRedirect: (() => void) | null = null;
  private stopRelay: (() => void) | undefined;
  private pendingNumber: string | null = null;
  private uncertain = false;
  private method: ReauthMethod | null = null;
  private readonly reauthed = new Set<Purpose>();
  private read: AbortController | null = null;
  private writes = new AbortController();
  private issued = 0;
  private installed = 0;
  private release: (() => void) | null = null;

  constructor(private readonly controller: Controller, private readonly factory: PhoneAuthFactory, private readonly host: () => HTMLElement | null, private readonly now: () => number = () => Date.now(), private readonly exclusion: AccountExclusion = unrestricted) {
    this.generation = controller.sessionGeneration;
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  get busy() { return busyStages.has(this.snapshot.stage) || this.snapshot.reauthPending; }
  private install(patch: Partial<PhoneSnapshot>) {
    if (patch.status) recordPhoneBenefits(this.controller, this.generation, patch.status);
    this.snapshot = { ...this.snapshot, ...patch };
    // The exclusion is held exactly while a primary reauthentication or a write is pending.
    if (this.release && !exclusiveStages.has(this.snapshot.stage) && !this.snapshot.reauthPending) { const release = this.release; this.release = null; release(); }
    this.listeners.forEach(listener => listener());
  }
  /** Synchronous claim made immediately before entering an exclusive stage. */
  private claim(): boolean {
    if (this.release) return true;
    this.release = this.exclusion.acquire();
    return this.release !== null;
  }
  private alive(op: number) {
    if (this.attached && this.controller.sessionGeneration !== this.generation) this.detach();
    return this.attached && op === this.op;
  }

  /** Starts ownership (mount or return to Account). Returns the detach cleanup. */
  attach = () => {
    // A new session generation (identity replacement, access revocation) owns nothing from the previous one:
    // its status, notices and errors are dropped and the first read is a visible load, not a silent one.
    const changed = this.controller.sessionGeneration !== this.generation;
    this.attached = true;
    this.generation = this.controller.sessionGeneration;
    this.writes = new AbortController();
    window.addEventListener('pagehide', this.leavePopup);
    if (changed) { this.installed = this.issued; this.install({ ...initial }); }
    void this.refresh(this.snapshot.status !== null);
    return this.detach;
  };
  private leavePopup = () => {
    if (this.child || this.snapshot.stage === 'telegramFallback') {
      this.op++;
      this.finish({ error: { field: null, message: restartMessage } });
    }
  };
  /** Ends every operation and releases owned resources without any backend transition. */
  detach = () => {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('pagehide', this.leavePopup);
    if (hasReturn()) queueMicrotask(() => { if (!this.attached) invalidateReturn(); });
    this.op++;
    this.discard();
    this.read?.abort(); this.read = null;
    this.writes.abort();
    if (this.snapshot.stage !== 'idle') this.install({ stage: 'idle', purpose: null, reauthPending: false, error: null, waitUntil: null });
  };
  /** Ordinary tab return or Account re-entry: silent revalidation only while nothing is in progress. */
  resume = () => {
    if (this.attached && this.snapshot.stage === 'idle' && !this.read) void this.refresh(this.snapshot.status !== null);
  };
  retryLoad = () => { if (this.attached && !this.read) void this.refresh(this.snapshot.status !== null); };

  private async refresh(silent: boolean): Promise<PhoneStatus | null> {
    this.read?.abort();
    const read = new AbortController(), seq = ++this.issued;
    this.read = read;
    recordPhoneBenefits(this.controller, this.generation);
    if (!silent) this.install({ load: 'loading' });
    try {
      const status = parseStatus(await this.controller.request(statusPath, read.signal));
      if (read.signal.aborted || !this.alive(this.op) || seq <= this.installed) return null;
      this.installed = seq;
      this.install({ status, load: 'ready' });
      if (hasReturn() && this.snapshot.stage === 'idle') void this.completeReturn(status);
      return status;
    } catch (error) {
      // A failed background read keeps usable content; only the first load reports failure.
      if (!read.signal.aborted && this.attached && !this.snapshot.status) this.install({ load: error instanceof ApiError && error.status === 404 ? 'absent' : 'failed' });
      return null;
    } finally { if (this.read === read) this.read = null; }
  }
  private claimStatus() { recordPhoneBenefits(this.controller, this.generation); this.read?.abort(); this.read = null; return ++this.issued; }
  private installStatus(status: PhoneStatus, seq: number) {
    if (seq <= this.installed) return;
    this.installed = seq;
    this.install({ status, load: 'ready' });
  }

  private async telegramOwner() {
    const account = this.controller.snapshot.account?.id;
    const context = await this.controller.primaryAuthentication();
    if (!account || !Number.isSafeInteger(context.authTime) || context.authTime <= 0) throw new ApiError('invalid');
    return JSON.stringify([account, context.authTime]);
  }

  private async completeReturn(status: PhoneStatus, returned = takeReturn()) {
    if (!returned) return;
    const op = ++this.op;
    const owner = this.controller.snapshot.account?.id;
    this.install({ operation: status.verified ? 'replace' : 'verify', provider: 'TELEGRAM', replacing: status.verified });
    if (!this.claim()) {
      this.finish({ error: { message: accountBusy, field: null } });
      return;
    }
    const seq = this.claimStatus();
    this.install({ stage: 'submitting', notice: null, error: null });
    let sending = false;
    try {
      if (!startableProviders(status).includes('TELEGRAM')) throw new ApiError('invalid');
      const identity = await this.telegramOwner();
      const exchange = await correlate(returned, identity);
      returned.signal.throwIfAborted();
      if (!this.alive(op)) return;
      if (this.controller.snapshot.phase !== 'ready' || this.controller.snapshot.account?.id !== owner) throw new ApiError('invalid');
      if (!exchange) {
        this.finish({ notice: 'Telegram no compartió tu número. Podés empezar de nuevo.' });
        return;
      }
      sending = true;
      const confirmed = parseStatus(await this.controller.request(exchange.path, AbortSignal.any([returned.signal, this.writes.signal]), 'POST', exchange.body));
      if (!this.alive(op)) return;
      if (!confirmed.verified) throw new ApiError('invalid');
      this.installStatus(confirmed, seq);
      this.finish({ notice: 'Tu número quedó verificado.' });
    } catch (error) {
      if (!this.alive(op)) return;
      if (sending && errorCode(error) === 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED') {
        await this.recent(op);
        this.requireReauth(op, 'restart');
        return;
      }
      if (sending && error instanceof ApiError && (error.kind === 'attestation' || (error.status >= 400 && error.status < 500))) {
        this.finish({ error: { field: null, message: telegramRejection(error) } });
        void this.refresh(true);
      } else if (sending) await this.reconcile(op);
      else this.finish({ error: { field: null, message: restartMessage } });
    }
  }

  private holdProof(token: string) {
    clearTimeout(this.proofTimer);
    const deadline = this.now() + proofRetentionMs;
    this.proof = { token, deadline };
    this.proofTimer = setTimeout(() => { if (this.proof?.token === token) { this.proof = null; this.install({ proofHeld: false }); } }, proofRetentionMs);
    this.install({ proofHeld: true });
  }
  private dropProof() { clearTimeout(this.proofTimer); this.proofTimer = undefined; if (this.proof) { this.proof = null; this.install({ proofHeld: false }); } }
  private retireSession() { const session = this.session; this.session = null; void session?.dispose(); }
  private closePopup() {
    this.stopRelay?.();
    this.stopRelay = undefined;
    this.child?.close();
    this.child = null;
  }
  private discard() {
    this.closePopup();
    this.fallbackRedirect = null;
    this.dropProof();
    this.retireSession();
    this.attempt = null; this.pendingNumber = null; this.uncertain = false;
    if (this.snapshot.attempt || this.snapshot.sentAt) this.install({ attempt: null, sentAt: null });
  }
  private finish(patch: Partial<PhoneSnapshot> = {}) {
    this.discard();
    this.install({ stage: 'idle', purpose: null, reauthPending: false, error: null, waitUntil: null, ...patch });
  }
  private attemptUsable() { return !!this.attempt && this.now() < this.attempt.deadline; }

  /** Opens number entry for an initial verification or a replacement. */
  begin = () => {
    const { stage, status } = this.snapshot;
    if (!this.attached || stage !== 'idle' || !status || !startableProviders(status).length) return;
    this.op++; this.reauthed.clear(); this.method = null;
    this.install({ stage: 'editing', provider: startableProviders(status).includes('TELEGRAM') ? 'TELEGRAM' : 'FIREBASE', replacing: status.verified, operation: status.verified ? 'replace' : 'verify', error: null, notice: null });
  };
  /** Cancels the local operation. There is no backend cancellation; an open attempt simply expires. */
  cancel = () => {
    if (busyStages.has(this.snapshot.stage) || this.snapshot.stage === 'idle') return;
    // A possibly committed completion is never left unreconciled: read (never write) the status.
    const uncertain = this.uncertain || this.snapshot.stage === 'unknown';
    this.op++;
    this.finish();
    if (uncertain) void this.refresh(true);
  };

  /** Correction: back to number entry. The open backend attempt is superseded by the next start or expires. */
  edit = () => {
    const { stage } = this.snapshot;
    if (stage !== 'send' || this.snapshot.sentAt !== null) return;
    this.op++;
    this.discard();
    this.install({ stage: 'editing', error: null, waitUntil: null });
  };
  selectProvider = (provider: PhoneProvider) => {
    if (this.snapshot.stage === 'editing' && this.snapshot.status && startableProviders(this.snapshot.status).includes(provider)) this.install({ provider });
  };
  submitTelegram = (sameTab = false) => {
    const { provider, stage, sendAllowedAt, waitUntil } = this.snapshot;
    if (provider !== 'TELEGRAM' || stage !== (sameTab ? 'telegramFallback' : 'editing') ||
        this.now() < Math.max(sendAllowedAt, waitUntil ?? 0)) return;
    if (window.location.origin !== telegramOrigin) {
      this.install({ error: { field: null, message: 'Para verificar con Telegram, abrí Reals en reals-web.pages.dev y empezá allí.' } });
      return;
    }
    if (sameTab && this.fallbackRedirect) {
      try {
        this.fallbackRedirect();
        this.finish({ notice: 'Si saliste de Telegram, podés empezar de nuevo.' });
      } catch { this.finish({ error: { field: null, message: restartMessage } }); }
      return;
    }
    if (!sameTab) {
      this.child = openTelegramWindow();
      if (!this.child) { this.install({ stage: 'telegramFallback' }); return; }
    }
    void this.start(++this.op);
  };
  submitNumber = (phoneNumber: string) => {
    if (this.snapshot.provider !== 'FIREBASE') return;
    const { stage, waitUntil } = this.snapshot;
    if (stage !== 'editing' || this.now() < this.snapshot.sendAllowedAt || (waitUntil !== null && this.now() < waitUntil)) return;
    const op = ++this.op;
    // Each explicit submission may reauthenticate once; a repeated rejection is reported, never looped.
    this.reauthed.clear();
    this.pendingNumber = phoneNumber;
    void this.start(op);
  };
  private async recent(op: number): Promise<boolean> {
    const status = this.snapshot.status;
    try {
      const context = await this.controller.primaryAuthentication();
      if (!this.alive(op)) return false;
      this.method = context.provider === 'google.com' ? 'google' : context.provider === 'password' ? 'password' : null;
      const age = this.now() - context.authTime;
      return !!status && Number.isFinite(age) && age >= 0 && age < status.recentAuthenticationMaxAgeSeconds * 1000 - recentMarginMs;
    } catch { return false; }
  }
  private requireReauth(op: number, purpose: Purpose) {
    if (!this.alive(op)) return;
    const method = this.method ?? (this.controller.hasPasswordProvider ? 'password' : 'google');
    this.install({ stage: 'reauth', purpose, reauthMethod: method, reauthPending: false, error: null });
  }
  /** Google must be called directly from the click handler: the popup opens before anything is awaited. */
  reauthenticate = (password?: string) => {
    const { stage, purpose, reauthMethod, reauthPending } = this.snapshot;
    if (stage !== 'reauth' || reauthPending || !purpose || !reauthMethod) return;
    if (reauthMethod === 'password' && !password) { this.install({ error: { message: 'Ingresá tu contraseña.', field: 'password' } }); return; }
    if (!this.claim()) { this.install({ error: { message: accountBusy, field: null } }); return; }
    const op = this.op;
    let pending: Promise<void>;
    try { pending = this.controller.reauthenticatePrimary(reauthMethod === 'google' ? { method: 'google' } : { method: 'password', password: password ?? '' }); }
    catch (error) { pending = Promise.reject(error); }
    this.install({ reauthPending: true, error: null });
    pending.then(() => {
      if (!this.alive(op) || this.snapshot.stage !== 'reauth') return;
      this.reauthed.add(purpose);
      this.install({ reauthPending: false });
      if (purpose === 'restart' || (purpose === 'start' && this.snapshot.provider === 'TELEGRAM')) this.install({ stage: 'editing', purpose: null, error: null });
      else if (purpose === 'start') void this.start(op);
      else if (purpose === 'complete') void this.submit(op);
      else void this.remove(op);
    }, error => {
      if (!this.alive(op) || this.snapshot.stage !== 'reauth') return;
      // A failed or cancelled confirmation leaves the existing association untouched.
      this.install({ reauthPending: false, error: { message: reauthMessage(error), field: reauthMethod === 'password' ? 'password' : null } });
    });
  };

  private async start(op: number) {
    const number = this.pendingNumber;
    if (!number && this.snapshot.provider !== 'TELEGRAM') return;
    if (!this.claim()) { this.closePopup(); this.install({ stage: 'editing', error: { message: accountBusy, field: null } }); return; }
    this.install({ stage: 'starting', error: null, notice: null, waitUntil: null });
    if (this.snapshot.replacing && !(await this.recent(op)) && !this.reauthed.has('start')) {
      if (this.alive(op)) { this.closePopup(); this.requireReauth(op, 'start'); }
      return;
    }
    if (!this.alive(op)) return;
    const status = this.snapshot.status;
    if (!status || !startableProviders(status).includes(this.snapshot.provider)) {
      this.finish({ notice: unavailable });
      return;
    }
    this.claimStatus();
    if (this.snapshot.provider === 'TELEGRAM') {
      try {
        const owner = await this.telegramOwner();
        if (!this.alive(op)) return;
        const started = this.now();
        const raw = await this.controller.request(telegramAttempts, this.writes.signal, 'POST', {});
        if (!this.alive(op)) return;
        if (this.child) {
          const popup = await preparePopup(raw, owner, started);
          if (!this.alive(op) || !this.child) return;
          let stop: () => void;
          try { stop = popup.listen(this.child, this.writes.signal, returned => {
            if (!this.alive(op) || this.snapshot.stage !== 'telegramWaiting') return;
            this.child = null; // The callback closes itself after acknowledging delivery.
            this.closePopup();
            void this.completeReturn(status, returned);
          }); } catch {
            this.closePopup();
            this.fallbackRedirect = popup.redirect;
            this.install({ stage: 'telegramFallback' });
            return;
          }
          const timer = setTimeout(() => {
            if (this.alive(op)) this.finish({ error: { field: null, message: restartMessage } });
          }, Math.max(0, popup.deadline - this.now()));
          this.stopRelay = () => { clearTimeout(timer); stop(); };
          this.install({ stage: 'telegramWaiting', waitUntil: popup.deadline });
          return;
        }
        const redirect = await prepareRedirect(raw, owner, started);
        if (!this.alive(op)) return;
        redirect();
        this.finish({ notice: 'Si saliste de Telegram, podés empezar de nuevo.' });
      } catch (error) { if (this.alive(op)) { this.closePopup(); this.startFailed(op, error); } }
      return;
    }
    let attempt: PhoneAttempt;
    try { attempt = parseAttempt(await this.controller.request(attemptsPath, this.writes.signal, 'POST', { phoneNumber: number })); }
    catch (error) { if (this.alive(op)) this.startFailed(op, error); return; }
    if (!this.alive(op)) return;
    this.pendingNumber = null;
    // The previous attempt (if any) is superseded by the backend; local state follows the new one only.
    this.attempt = { ...attempt, deadline: this.now() + (attempt.expiresAt - attempt.serverTime) };
    this.install({ attempt: { phoneNumber: attempt.phoneNumber, deadline: this.attempt.deadline } });
    await this.send(op);
  }
  private startFailed(op: number, error: unknown) {
    if (aborted(error)) return;
    const code = errorCode(error), retryAfter = error instanceof ApiError ? error.retryAfterSeconds : undefined;
    const editing = (message: string, field: 'number' | null = null, waitUntil: number | null = null) => this.install({ stage: 'editing', error: { message, field }, waitUntil, sendAllowedAt: Math.max(this.snapshot.sendAllowedAt, waitUntil ?? 0) });
    switch (code) {
      case 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED':
        if (!this.reauthed.has('start')) { this.closePopup(); this.requireReauth(op, 'start'); return; }
        return editing('No pudimos confirmar que iniciaste sesión recientemente. Intentá de nuevo.');
      case 'PHONE_NUMBER_ALREADY_VERIFIED': return editing('Este número ya está verificado en tu cuenta.', 'number');
      case 'PHONE_NUMBER_INVALID': return editing('Revisá el número. Tiene que ser un celular válido.', 'number');
      case 'PHONE_NUMBER_UNSUPPORTED_COUNTRY': return editing('Por ahora no se pueden verificar números de ese país.', 'number');
      case 'PHONE_VERIFICATION_RATE_LIMITED':
        return editing(`Llegaste al límite de intentos de verificación.${wait(retryAfter)}`, null, retryAfter ? this.now() + retryAfter * 1000 : null);
      case 'RATE_LIMIT_EXCEEDED':
        return editing(`Hay demasiadas solicitudes. Esperá un momento.${wait(retryAfter)}`, null, this.now() + (retryAfter ?? 30) * 1000);
      case 'PHONE_VERIFICATION_DISABLED':
        this.finish({ notice: unavailable }); void this.refresh(true); return;
      case 'PHONE_VERIFICATION_UNAVAILABLE': case 'PHONE_VERIFICATION_PROVIDER_UNAVAILABLE': return editing(unavailable);
      case 'ACTIVE_PENALTY': case 'USER_NOT_ACTIVE': return this.finish({ error: { message: 'Tu cuenta no puede verificar un número en este momento.', field: null } });
      default:
        if (error instanceof ApiError && error.kind === 'network') return editing(network);
        return editing(code ? 'No pudimos iniciar la verificación. Intentá de nuevo.' : safeMessage(error));
    }
  }

  /** Sends (or explicitly resends) the code. An expired attempt is replaced by a new one first. */
  sendCode = () => {
    const { stage, sendAllowedAt } = this.snapshot;
    if ((stage !== 'send' && stage !== 'code') || !this.attempt) return;
    if (this.now() < sendAllowedAt) return;
    const op = ++this.op;
    this.dropProof();
    if (!this.attemptUsable()) {
      this.pendingNumber = this.attempt.phoneNumber;
      this.attempt = null;
      this.reauthed.clear();
      void this.start(op);
      return;
    }
    void this.send(op);
  };
  private async send(op: number) {
    const attempt = this.attempt, host = this.host();
    if (!attempt) return;
    if (!host) { this.install({ stage: 'send', error: { message: 'No pudimos preparar la verificación. Intentá de nuevo.', field: null } }); return; }
    this.install({ stage: 'sending', sendAllowedAt: this.now() + resendCooldownMs, error: null });
    const session = this.session ??= this.factory();
    try { await session.sendCode(attempt.phoneNumber, host); }
    catch (error) {
      if (!this.alive(op) || session !== this.session) return;
      // A failed send holds no confirmation; a possibly partially initialized session is never reused.
      this.retireSession();
      if (errorCode(error) === 'auth/invalid-phone-number' || errorCode(error) === 'auth/missing-phone-number') {
        this.discard();
        this.install({ stage: 'editing', error: { message: 'No pudimos enviar un código a ese número. Revisalo e intentá de nuevo.', field: 'number' } });
        return;
      }
      this.install({ stage: 'send', error: { message: sendMessage(error), field: null } });
      return;
    }
    if (!this.alive(op) || session !== this.session) return;
    this.install({ stage: 'code', sentAt: this.now(), error: null });
  }

  confirmCode = (code: string) => {
    if (this.snapshot.stage !== 'code' || !this.session) return;
    const digits = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(digits)) { this.install({ error: { message: 'Ingresá el código de 6 dígitos que recibiste por SMS.', field: 'code' } }); return; }
    void this.confirm(++this.op, digits);
  };
  private async confirm(op: number, code: string) {
    const session = this.session;
    if (!session) return;
    this.install({ stage: 'confirming', error: null });
    let token: string;
    try { token = await session.confirmCode(code); }
    catch (error) {
      if (!this.alive(op) || session !== this.session) return;
      const failure = errorCode(error);
      if (failure === 'auth/user-disabled') { this.finish({ error: { message: 'No podemos verificar este número.', field: null } }); return; }
      const message = failure === 'auth/invalid-verification-code' ? 'El código no es correcto. Revisalo e intentá de nuevo.'
        : failure === 'auth/code-expired' || failure === 'auth/invalid-verification-id' || failure === 'auth/missing-verification-id' ? 'El código venció. Pedí uno nuevo.'
          : failure === 'auth/too-many-requests' ? 'Hubo demasiados intentos. Esperá un rato y pedí un código nuevo.'
            : failure === 'auth/network-request-failed' || failure === 'auth/timeout' ? firebaseNetwork
              : 'No pudimos confirmar el código. Intentá de nuevo.';
      this.install({ stage: 'code', error: { message, field: failure === 'auth/invalid-verification-code' ? 'code' : null } });
      return;
    }
    if (!this.alive(op) || session !== this.session) return;
    // The token is all that is needed now: the secondary session is retired before submission.
    this.holdProof(token);
    this.retireSession();
    await this.submit(op);
  }

  private async submit(op: number) {
    const attempt = this.attempt, proof = this.proof;
    if (!attempt || !proof || this.now() >= proof.deadline) { this.proofExpired(op); return; }
    // The fresh proof is kept; the user retries explicitly once the other Account operation ends.
    if (!this.claim()) { this.install({ stage: 'retry', error: { message: accountBusy, field: null }, waitUntil: null }); return; }
    this.install({ stage: 'submitting', error: null, waitUntil: null });
    if (this.snapshot.replacing && !(await this.recent(op)) && !this.reauthed.has('complete')) { this.requireReauth(op, 'complete'); return; }
    if (!this.alive(op)) return;
    const seq = this.claimStatus();
    let status: PhoneStatus;
    try { status = parseStatus(await this.controller.request(completionPath(attempt.attemptId), this.writes.signal, 'POST', { idToken: proof.token })); }
    catch (error) { if (this.alive(op)) await this.submitFailed(op, error); return; }
    if (!this.alive(op)) return;
    this.installStatus(status, seq);
    this.finish({ notice: this.snapshot.replacing ? 'Cambiaste tu número verificado.' : 'Verificaste tu número.' });
  }
  private proofExpired(op: number) {
    if (!this.alive(op)) return;
    this.dropProof();
    if (this.uncertain) { void this.reconcile(op); return; }
    if (this.attemptUsable()) this.install({ stage: 'send', error: { message: 'Pasó demasiado tiempo desde que confirmaste el código. Pedí uno nuevo.', field: null } });
    else { this.discard(); this.install({ stage: 'editing', error: { message: 'El intento venció. Volvé a pedir un código.', field: null } }); }
  }
  private async submitFailed(op: number, error: unknown) {
    if (aborted(error)) return;
    const code = errorCode(error), retryAfter = error instanceof ApiError ? error.retryAfterSeconds : undefined;
    const retry = (message: string, seconds?: number) => this.install({ stage: 'retry', error: { message, field: null }, waitUntil: this.now() + (seconds !== undefined ? seconds * 1000 : transientRetryMs) });
    switch (code) {
      case 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED':
        if (!this.reauthed.has('complete')) { this.requireReauth(op, 'complete'); return; }
        this.finish({ error: { message: 'No pudimos confirmar que iniciaste sesión recientemente. Tu número verificado no cambió.', field: null } });
        return;
      case 'PHONE_VERIFICATION_PROVIDER_UNAVAILABLE': case 'PHONE_VERIFICATION_UNAVAILABLE':
        return retry('El servicio de verificación no respondió. Podés reintentar en unos segundos.', retryAfter);
      case 'RATE_LIMIT_EXCEEDED': return retry(`Hay demasiadas solicitudes.${wait(retryAfter) || ' Esperá un momento.'}`, retryAfter ?? 30);
      case 'PHONE_VERIFICATION_ATTEMPT_EXPIRED': case 'PHONE_VERIFICATION_ATTEMPT_STALE': case 'PHONE_VERIFICATION_ATTEMPT_NOT_FOUND':
        if (this.uncertain) { await this.reconcile(op); return; }
        this.discard();
        this.install({ stage: 'editing', error: { message: code === 'PHONE_VERIFICATION_ATTEMPT_EXPIRED' ? 'El intento venció. Volvé a pedir un código.' : 'Este intento ya no es válido. Empezá de nuevo.', field: null } });
        void this.refresh(true);
        return;
      case 'PHONE_PROOF_ALREADY_USED': await this.reconcile(op); return;
      case 'PHONE_PROOF_INVALID': case 'PHONE_PROOF_STALE':
        if (this.uncertain) { await this.reconcile(op); return; }
        this.dropProof();
        if (this.attemptUsable()) this.install({ stage: 'send', error: { message: 'No pudimos validar la verificación. Pedí un código nuevo.', field: null } });
        else { this.discard(); this.install({ stage: 'editing', error: { message: 'El intento venció. Volvé a pedir un código.', field: null } }); }
        return;
      case 'PHONE_NUMBER_MISMATCH':
        this.discard();
        this.install({ stage: 'editing', error: { message: 'El código se confirmó para otro número. Empezá de nuevo.', field: null } });
        return;
      case 'PHONE_PROOF_IDENTITY_REJECTED':
        this.finish({ error: { message: 'No podemos verificar este número porque está vinculado a otro método de inicio de sesión.', field: null } });
        return;
      case 'PHONE_NUMBER_ALREADY_ASSOCIATED':
        this.finish({ error: { message: 'Este número no se puede usar con esta cuenta.', field: null } });
        void this.refresh(true);
        return;
      case 'PHONE_VERIFICATION_DISABLED': this.finish({ notice: unavailable }); void this.refresh(true); return;
      case 'PHONE_NUMBER_UNSUPPORTED_COUNTRY': this.finish({ error: { message: 'Por ahora no se pueden verificar números de ese país.', field: null } }); return;
      case 'ACTIVE_PENALTY': case 'USER_NOT_ACTIVE': this.finish({ error: { message: 'Tu cuenta no puede verificar un número en este momento.', field: null } }); return;
      default:
        if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'invalid' || error.status >= 500)) {
          // The completion may have committed. The same fresh proof is safe to resend; the result is reconciled.
          this.uncertain = true;
          return retry('No pudimos confirmar la verificación. Revisá tu conexión y reintentá.');
        }
        this.finish({ error: { message: code ? 'No pudimos completar la verificación. Intentá de nuevo.' : safeMessage(error), field: null } });
    }
  }
  /** Explicit retry of a transient completion failure with the same fresh proof. */
  retrySubmission = () => {
    const { stage, waitUntil } = this.snapshot;
    if (stage !== 'retry' || (waitUntil !== null && this.now() < waitUntil)) return;
    const op = ++this.op;
    if (!this.proof || this.now() >= this.proof.deadline) { this.proofExpired(op); return; }
    void this.submit(op);
  };
  /** An unknown outcome is presented only from a fresh authoritative status read. */
  private async reconcile(op: number) {
    const attempt = this.attempt;
    this.discard();
    this.install({ stage: 'checking', error: null });
    const status = await this.refresh(true);
    if (!this.alive(op)) return;
    if (!status) { this.install({ stage: 'unknown', error: { message: 'No pudimos confirmar el resultado. Consultá el estado antes de volver a intentar.', field: null } }); return; }
    const expected = attempt?.phoneNumber.slice(-2);
    const sameEnding = status.verified && status.lastDigits === expected && !!attempt && Date.parse(status.verifiedAt ?? '') >= attempt.serverTime - 1000;
    this.finish({
      notice: sameEnding ? `No pudimos confirmar la respuesta. Tu cuenta muestra un número verificado terminado en ${status.lastDigits}, igual que el que estabas verificando.`
        : status.verified ? `No pudimos confirmar el cambio. Tu cuenta muestra el número verificado terminado en ${status.lastDigits}.`
          : 'No pudimos confirmar la verificación y tu cuenta no muestra un número verificado. Podés intentar de nuevo.',
    });
  }
  checkStatus = () => {
    if (this.snapshot.stage !== 'unknown') return;
    void this.reconcile(++this.op);
  };

  requestRemoval = () => {
    if (!this.attached || this.snapshot.stage !== 'idle' || !this.snapshot.status?.verified) return;
    this.op++; this.reauthed.clear(); this.method = null;
    this.install({ stage: 'confirmRemove', operation: 'remove', error: null, notice: null });
  };
  confirmRemoval = () => {
    if (this.snapshot.stage !== 'confirmRemove') return;
    void this.remove(++this.op);
  };
  private async remove(op: number) {
    if (!this.claim()) { this.install({ stage: 'confirmRemove', error: { message: accountBusy, field: null } }); return; }
    this.install({ stage: 'removing', error: null, notice: null });
    if (!(await this.recent(op)) && !this.reauthed.has('remove')) { this.requireReauth(op, 'remove'); return; }
    if (!this.alive(op)) return;
    const seq = this.claimStatus();
    try { await this.controller.request(statusPath, this.writes.signal, 'DELETE'); }
    catch (error) {
      if (!this.alive(op) || aborted(error)) return;
      if (errorCode(error) === 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED' && !this.reauthed.has('remove')) { this.requireReauth(op, 'remove'); return; }
      if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'invalid' || error.status >= 500)) {
        this.install({ stage: 'checking' });
        const status = await this.refresh(true);
        if (!this.alive(op)) return;
        this.finish(status && !status.verified ? { notice: 'Tu cuenta ya no muestra un número verificado.' }
          : { error: { message: 'No pudimos confirmar si se desvinculó el número. Revisá el estado e intentá de nuevo si sigue verificado.', field: null } });
        return;
      }
      this.finish({ error: { message: errorCode(error) === 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED' ? 'No pudimos confirmar que iniciaste sesión recientemente. Tu número sigue verificado.' : 'No pudimos desvincular el número. Intentá de nuevo.', field: null } });
      return;
    }
    if (!this.alive(op)) return;
    const status = this.snapshot.status;
    if (status) this.installStatus(removedStatus(status), seq);
    this.finish({ notice: 'Desvinculaste tu número.' });
    void this.refresh(true);
  }
}
