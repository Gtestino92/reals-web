import { manualCheckAfter } from './attestation';
import { bootstrap } from './bootstrap';
import { AdminAccess } from '../admin/access';
import { parseAppeal, validStatement, validExpiry } from './suspension';
import type { Appeal } from './suspension';
import type { TabOwnershipManager } from '../tabs/TabOwnershipManager';
import { ApiClient, ApiError, DeletedAccountError, object, parseUser } from './api';
import type { BackendUser, Profile, HistoryAccessListener } from './api';
import { errorCode, isRateLimitResponse, safeMessage, terminalCodes, verificationErrorMessage, verificationRateLimited } from './errors';
import type { AuthService, GoogleContext, Identity, PrimaryReauthentication } from './firebase';
import type { LoginErrorOwner } from './LoginScreen';

type Phase = 'checking' | 'login' | 'authenticating' | 'loading' | 'ready' | 'restricted' | 'recoverable' | 'signingOut' | 'deletionRecovery' | 'temporarySuspension' | 'permanentAppeal';
export interface SessionSnapshot {
  legalSample?: Awaited<ReturnType<typeof bootstrap>>['legalSample'] | undefined;
  adminEligible?: boolean;
  authContextVersion?: number;
  adminWarning?: string | null;
  phase: Phase;
  suspensionExpiry?: string | null;
  suspensionBusy?: boolean;
  appeal?: Appeal | null;
  appealUncertain?: boolean;
  recoveryBusy?: 'reactivate' | 'finalize' | 'refresh' | null;
  recoveryUncertain?: boolean;
  recoveryTerminal?: boolean;
  account: BackendUser | null;
  profile: Profile | null;
  error: { manualCheckAfter?: number | undefined; message: string; owner: LoginErrorOwner } | null;
  operation: 'signIn' | 'signUp' | 'google' | 'reset' | null;
  resetMessage: string | null;
  resetAt: number | null;
  verificationMessage: string | null;
  verificationDeliveryError: { message: string; resendAt: number } | null;
}
const initial: SessionSnapshot = { adminEligible: false, authContextVersion: 0, adminWarning: null, recoveryBusy: null, recoveryUncertain: false, recoveryTerminal: false, phase: 'checking', account: null, profile: null, error: null, operation: null, resetMessage: null, resetAt: null, verificationMessage: null, verificationDeliveryError: null };
export const resendVerificationCooldownMs = 60_000;
export class SessionController {
  private eligibilityAbort: AbortController | undefined;
  private eligibilitySettled = false;
  private eligibilityRetryAt = 0;
  private eligibilityVersion = 0;
  private eligibilityContext: { provider: string | null; authTime: number; eligible: boolean } | undefined;
  private resetEligibility(preserveContext = false) {
    this.eligibilityAbort?.abort(); this.eligibilityAbort = undefined;
    this.eligibilitySettled = false; this.eligibilityRetryAt = 0; this.eligibilityVersion++;
    if (!preserveContext) this.eligibilityContext = undefined;
  }
  private resumeEligibility = () => {
    if (document.visibilityState === 'visible') void this.refreshAdminEligibility();
  };
  refreshAdminEligibility = async () => {
    if (!this.available() || this.snapshot.phase !== 'ready' || this.snapshot.account?.status !== 'ACTIVE' || this.eligibilitySettled || this.eligibilityAbort || Date.now() < this.eligibilityRetryAt) return;
    const owner = new AbortController(); this.eligibilityAbort = owner;
    const version = this.eligibilityVersion;
    try {
      const eligible = await this.checkAdminEligibility(owner.signal);
      if (owner.signal.aborted || version !== this.eligibilityVersion) return;
      this.eligibilitySettled = true; this.install({ adminEligible: eligible });
    } catch (error) {
      if (owner.signal.aborted || version !== this.eligibilityVersion) return;
      const denied = (error instanceof ApiError && [401, 403].includes(error.status)) || (errorCode(error).startsWith('auth/') && errorCode(error) !== 'auth/network-request-failed');
      this.eligibilitySettled = denied;
      this.eligibilityRetryAt = Date.now() + (error instanceof ApiError && error.retryAfterSeconds !== undefined ? error.retryAfterSeconds * 1000 : 5000);
      if (denied) { this.eligibilityContext = undefined; this.install({ adminEligible: false }); }
      // Initial failure stays hidden; a transient recheck never flashes a confirmed control.
    } finally { if (this.eligibilityAbort === owner) this.eligibilityAbort = undefined; }
  };
  private adminView = false;
  private adminViewEpoch = 0;
  setAdminView = (active: boolean, retainChallenge = false) => {
    if (this.adminView === active) return;
    this.adminView = active; this.adminViewEpoch++;
    if (!active && !retainChallenge) this.admin.suspendView();
  };
  checkAdminEligibility = async (signal: AbortSignal) => {
    const generation = this.generation, user = this.user;
    if (!user || !this.auth.googleContext || this.snapshot.phase !== 'ready' || this.snapshot.account?.status !== 'ACTIVE') return false;
    const context = await this.auth.googleContext(user).catch(error => {
      if (this.current(generation) && terminalCodes.has(errorCode(error))) this.admin.fail(error);
      throw error;
    });
    signal.throwIfAborted();
    if (!this.current(generation)) return false;
    if (context.provider !== 'google.com') { this.install({ adminEligible: false }); if (this.admin.token()) this.admin.clear(); return false; }
    const previous = this.eligibilityContext;
    if (previous?.provider === context.provider && previous.authTime === context.authTime) return previous.eligible;
    if (this.snapshot.adminEligible) this.install({ adminEligible: false });
    const grant = this.admin.token();
    const raw = await this.request('/admin-auth/status', signal);
    signal.throwIfAborted();
    if (!this.current(generation)) return false;
    if (!object(raw) || typeof raw.configured !== 'boolean' || typeof raw.grantValid !== 'boolean') throw new ApiError('invalid');
    if (grant && grant === this.admin.token() && (!raw.configured || !raw.grantValid)) this.admin.fail(new ApiError('authorization', 403, raw.configured ? 'ADMIN_MFA_REQUIRED' : 'ADMIN_MFA_NOT_CONFIGURED'));
    this.eligibilityContext = { ...context, eligible: raw.configured };
    return raw.configured;
  };
  private pageHide = () => { void this.leaveAdmin(); };
  revokeAdminAccess = () => {
    this.setAdminView(false);
    return this.leaveAdmin();
  };
  readonly admin = new AdminAccess(
    (path, signal, method, body) => this.request(path, signal, method, body),
    () => { if (!this.user || !this.auth.googleContext) return Promise.reject(new Error('Google no está disponible. Cerrá sesión e ingresá con Google.')); return this.auth.googleContext(this.user); },
    () => { if (!this.available() || this.locked || !this.user || !this.auth.reauthenticateGoogle) return Promise.reject(new Error('Google no está disponible. Cerrá sesión e ingresá con Google.')); return this.auth.reauthenticateGoogle(this.user); },
  );
  // Capture the owned identity/grant before invalidation. Never block logout indefinitely.
  leaveAdmin = () => {
    const grant = this.admin.token(), user = this.user;
    this.admin.clear();
    if (!grant || !user || !this.available()) return Promise.resolve();
    return this.api.request('/admin-auth/revoke', AbortSignal.timeout(5000), user, 'POST', undefined, 204, false, grant).then(() => {}, () => {
      // Local retirement is unconditional; backend absolute expiry remains the safeguard.
      if (this.user === user && this.available()) this.install({ adminWarning: 'No se pudo confirmar la revocación administrativa. El acceso local fue eliminado; contactá al operador si necesitás revocación inmediata.' });
    });
  };
  snapshot: SessionSnapshot = initial;
  private listeners = new Set<() => void>();
  private unsubscribe: (() => void) | undefined;
  private user: Identity | null = null;
  private generation = 0;
  private observerEpoch = 0;
  private controller = new AbortController();
  private locked = false;
  private emailVerificationNeedsRefresh = false;
  private readonly ownershipSignal: AbortSignal | undefined;
  constructor(private readonly auth: AuthService, private readonly api: ApiClient, private readonly localVerification: boolean, private readonly ownership?: TabOwnershipManager) { this.ownershipSignal = ownership?.signal; }
  private available() { return !this.ownership || (!this.ownershipSignal?.aborted && this.ownership.getSnapshot() === 'active'); }
  private suspend = () => {
    this.observerEpoch++; this.unsubscribe?.(); this.unsubscribe = undefined;
    this.invalidate(); this.locked = false; this.user = null;
    this.snapshot = initial;
  };
  private install(patch: Partial<SessionSnapshot>) { this.snapshot = { ...this.snapshot, ...patch }; this.listeners.forEach(listener => listener()); }
  retireLegalSample = () => { if (this.snapshot.legalSample) this.install({ legalSample: undefined }); };
  getSnapshot = () => this.snapshot;
  // Domain requests share the existing identity, cancellation and restriction handling.
  get sessionSignal() {
    return this.ownershipSignal ? AbortSignal.any([this.controller.signal, this.ownershipSignal]) : this.controller.signal;
  }
  readonly legalEvents = new EventTarget();
  request = async (path: string, signal: AbortSignal, method = 'GET', body?: unknown, onHistoryAccess?: HistoryAccessListener, contactRevision?: string) => {
    this.ownership?.assert();
    const generation = this.generation;
    const user = this.user;
    if (!user || this.snapshot.phase !== 'ready') throw new DOMException('Sesión obsoleta', 'AbortError');
    const administrative = path.startsWith('/admin/') || path.startsWith('/admin-auth/');
    const grant = administrative ? this.admin.token() : undefined;
    const viewEpoch = this.adminViewEpoch;
    if (path.startsWith('/admin/') && (!this.adminView || !grant || this.admin.getSnapshot().phase !== 'allowed')) throw new ApiError('authorization', 403, 'ADMIN_MFA_REQUIRED');
    try {
      const result = await this.api.request(path, AbortSignal.any([signal, this.controller.signal]), user, method, body, administrative ? (path === '/admin-auth/revoke' ? 204 : 200) : undefined, !administrative, grant,
        onHistoryAccess && (access => {
          if (!signal.aborted && this.current(generation)) onHistoryAccess(access);
        }), contactRevision);
      if (path.startsWith('/admin/') && (!this.adminView || viewEpoch !== this.adminViewEpoch || this.admin.token() !== grant || this.admin.getSnapshot().phase !== 'allowed')) throw new DOMException('Sesión obsoleta', 'AbortError');
      if (!this.current(generation)) throw new DOMException('Sesión obsoleta', 'AbortError');
      return result;
    } catch (error) {
      if (!signal.aborted && this.current(generation) && !administrative && error instanceof ApiError && error.status === 409 && error.code === 'LEGAL_ACTION_REQUIRED') {
        this.legalEvents.dispatchEvent(new Event('required'));
      }
      if (this.current(generation) && grant === this.admin.token() && administrative && error instanceof ApiError && (error.status === 401 || (error.status === 403 && !['ADMIN_MFA_REQUIRED', 'ADMIN_GRANT_EXPIRED', 'ADMIN_GRANT_REVOKED'].includes(error.code)))) {
        this.eligibilityContext = undefined; this.eligibilitySettled = true; this.install({ adminEligible: false });
      }
      if (administrative && grant !== this.admin.token()) throw new DOMException('Solicitud administrativa obsoleta', 'AbortError');
      if (administrative && this.current(generation) && error instanceof ApiError && (error.status === 401 || error.status === 403)) this.admin.fail(error);
      // Admin writes must never replay or automatically reenter after token denial.
      if (this.current(generation) && administrative && errorCode(error) === 'INVALID_TOKEN') {
        this.invalidate(); this.locked = false;
        this.install({ phase: 'restricted', account: null, profile: null, error: { message: safeMessage(error), owner: 'shared' } });
        throw error;
      }
      if (this.current(generation) && !isRateLimitResponse(error) && (terminalCodes.has(errorCode(error)) || errorCode(error).startsWith('ACCOUNT_'))) {
        if (!this.restrict(error)) { this.invalidate(); this.locked = false; void this.load(); }
      }
      throw error;
    }
  };
  // The caller selects an operation, never an arbitrary restricted URL/method.
  recoverDeletion = async (operation: 'reactivate' | 'finalize' | 'refresh') => {
    if (!this.available() || this.locked || !this.user || this.snapshot.phase !== 'deletionRecovery') return;
    const account = this.snapshot.account;
    if (!account || account.status !== 'DELETED') return;
    if (operation !== 'refresh' && (this.snapshot.recoveryUncertain || this.snapshot.recoveryTerminal || !account.deletedAt || !account.deletionFinalizesAt || Date.parse(account.deletedAt) >= Date.parse(account.deletionFinalizesAt))) return;
    this.locked = true;
    const generation = this.generation, user = this.user, signal = this.controller.signal;
    this.install({ recoveryBusy: operation, error: null });
    try {
      const path = operation === 'refresh' ? '/me' : operation === 'reactivate' ? '/me/reactivation' : '/me/deletion/finalization';
      const raw = await this.api.request(path, signal, user, operation === 'refresh' ? 'GET' : 'POST', undefined, 200, operation === 'refresh');
      const result = parseUser(raw);
      if (!this.current(generation)) return;
      if (result.id !== account.id) throw new ApiError('invalid');
      if (operation === 'finalize') {
        if (result.status !== 'DELETED' || !result.deletedAt || !object(raw) || raw.deletionFinalizesAt !== null) throw new ApiError('invalid');
        this.signOut(); return;
      }
      if (result.status === 'ACTIVE') {
        // Retire recovery before a fresh owned bootstrap; never install a speculative profile.
        this.locked = false; this.invalidate(); await this.load(); return;
      }
      if (operation === 'reactivate') throw new ApiError('invalid');
      this.install({ account: result, profile: null, recoveryUncertain: false });
    } catch (error) {
      if (!this.current(generation)) return;
      const terminal = !isRateLimitResponse(error) && errorCode(error) === 'ACCOUNT_DELETION_FINALIZED';
      // Any failed write requires a read before another deliberate write, including auth failures.
      this.install({ recoveryTerminal: terminal || !!this.snapshot.recoveryTerminal, recoveryUncertain: this.snapshot.recoveryUncertain || operation !== 'refresh', error: { owner: 'shared', message: terminal ? 'La cuenta ya no puede recuperarse. Podés crear una cuenta nueva.' : operation === 'refresh' ? safeMessage(error) : 'No pudimos confirmar el resultado. Consultá el estado de la cuenta antes de volver a intentar.' } });
    } finally {
      if (this.current(generation)) { this.locked = false; this.install({ recoveryBusy: null }); }
    }
  };
  verifyEmail = async (send: boolean, signal: AbortSignal) => {
    this.ownership?.assert();
    const generation = this.generation;
    const user = this.user;
    const checkOwner = () => {
      signal.throwIfAborted();
      if (!this.current(generation)) throw new DOMException('Sesión obsoleta', 'AbortError');
    };
    if (!user || this.snapshot.phase !== 'ready') throw new DOMException('Sesión obsoleta', 'AbortError');
    checkOwner();
    if (this.snapshot.verificationDeliveryError || this.snapshot.verificationMessage) this.install({ verificationDeliveryError: null, verificationMessage: null });
    try {
      if (send) await this.auth.verify(user);
      else {
        await user.reload();
        checkOwner();
        this.emailVerificationNeedsRefresh = true;
        await user.getIdToken(true);
        checkOwner();
        this.emailVerificationNeedsRefresh = false;
      }
    } catch (error) { checkOwner(); throw error; }
    checkOwner();
    return this.emailVerified;
  };
  get emailVerified() { return !this.emailVerificationNeedsRefresh && (this.user?.emailVerified ?? false); }
  get hasPasswordProvider() { return this.user?.providerData?.some(provider => provider.providerId === 'password') ?? null; }
  changePassword = async (current: string, next: string) => {
    if (!this.available() || this.locked || !this.user || !this.hasPasswordProvider || !this.auth.changePassword || this.snapshot.phase !== 'ready') throw new Error('Cambio no disponible.');
    const generation = this.generation, user = this.user;
    this.locked = true;
    try {
      await this.auth.changePassword(user, current, next);
      if (!this.current(generation)) throw new DOMException('Sesión obsoleta', 'AbortError');
    } finally { if (this.current(generation)) this.locked = false; }
  };
  /** DEV phone verification factory; absent when the build does not enable the feature. */
  get phoneVerification() { return this.auth.phoneVerification; }
  /** Current primary sign-in provider and auth_time from the cached primary token (no refresh). */
  primaryAuthentication = async (): Promise<GoogleContext> => {
    const generation = this.generation, user = this.user;
    if (!this.available() || !user || this.snapshot.phase !== 'ready' || !this.auth.authenticationContext) throw new DOMException('Sesión obsoleta', 'AbortError');
    const context = await this.auth.authenticationContext(user);
    if (!this.current(generation) || this.user !== user) throw new DOMException('Sesión obsoleta', 'AbortError');
    return context;
  };
  /**
   * Reauthenticates the current primary identity. Google opens its popup synchronously from the caller's
   * click; nothing is awaited first. The password is used once and never retained.
   */
  reauthenticatePrimary = (credential: PrimaryReauthentication): Promise<void> => {
    const generation = this.generation, user = this.user;
    if (!this.available() || !user || this.snapshot.phase !== 'ready') return Promise.reject(new DOMException('Sesión obsoleta', 'AbortError'));
    // Never overlaps a credential operation owned here (for example a password change).
    if (this.locked) return Promise.reject(new Error('Hay otra operación de la cuenta en curso.'));
    const pending = credential.method === 'google'
      ? this.auth.reauthenticateGoogle?.(user) ?? Promise.reject(new Error('Google no está disponible.'))
      : this.auth.reauthenticatePassword?.(user, credential.password) ?? Promise.reject(new Error('Método de acceso no disponible.'));
    return pending.then(() => { if (!this.current(generation) || this.user !== user) throw new DOMException('Sesión obsoleta', 'AbortError'); });
  };
  installProfile = (profile: Profile | null) => { if (this.available() && this.snapshot.phase === 'ready') this.install({ profile }); };
  subscribe = (listener: () => void) => {
    if (!this.available()) return () => {};
    this.listeners.add(listener);
    const lease = this.ownership?.signal;
    if (this.listeners.size === 1) {
      lease?.addEventListener('abort', this.suspend, { once: true });
      window.addEventListener('pagehide', this.pageHide);
      document.addEventListener('visibilitychange', this.resumeEligibility);
      window.addEventListener('online', this.resumeEligibility);
      const epoch = ++this.observerEpoch;
      this.unsubscribe = this.auth.observe(user => {
        if (epoch !== this.observerEpoch || !this.listeners.size) return;
        if (!this.available() || this.snapshot.phase === 'signingOut') return;
        if (this.snapshot.phase === 'authenticating' && user) { this.user = user; return; }
        if (this.user?.uid === user?.uid && ['loading', 'ready', 'restricted', 'recoverable', 'deletionRecovery', 'temporarySuspension', 'permanentAppeal'].includes(this.snapshot.phase)) {
          if (user && this.snapshot.phase === 'ready') {
            this.user = user;
            this.resetEligibility(true);
            this.install({ authContextVersion: (this.snapshot.authContextVersion ?? 0) + 1 });
            void this.refreshAdminEligibility();
            if (this.adminView) void this.admin.check();
          }
          return;
        }
        this.replace(user);
      }, error => {
        if (epoch !== this.observerEpoch || !this.listeners.size) return;
        this.invalidate(); this.locked = false;
        this.install({ phase: 'recoverable', operation: null, account: null, profile: null, error: { message: safeMessage(error), owner: 'shared' } });
      });
    }
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) {
        lease?.removeEventListener('abort', this.suspend);
        window.removeEventListener('pagehide', this.pageHide);
        document.removeEventListener('visibilitychange', this.resumeEligibility);
        window.removeEventListener('online', this.resumeEligibility);
        this.observerEpoch++;
        this.unsubscribe?.(); this.unsubscribe = undefined;
        this.invalidate(); this.locked = false; this.user = null;
      }
    };
  };
  private invalidate() { this.snapshot = { ...this.snapshot, legalSample: undefined, adminEligible: false }; this.emailVerificationNeedsRefresh = false; this.resetEligibility(); this.adminView = false; this.adminViewEpoch++; this.admin.clear(); this.controller.abort(); this.controller = new AbortController(); return ++this.generation; }
  private current(generation: number) { return this.available() && this.listeners.size > 0 && generation === this.generation; }
  private startupGeneration = 0;
  get sessionGeneration() { return this.generation; }
  get startupAttempt() { return this.startupGeneration; }
  private replace(user: Identity | null) {
    if (user) this.startupGeneration++;
    this.invalidate(); this.locked = false; this.user = user;
    this.install({ ...initial, appeal: null, appealUncertain: false, suspensionExpiry: null, suspensionBusy: false, phase: user ? 'loading' : 'login', operation: null, account: null, profile: null, error: null, verificationMessage: null });
    this.ownership?.assert();
    const generation = this.generation;
    // StrictMode's synchronous cleanup cancels the first scheduled bootstrap.
    if (user) queueMicrotask(() => { if (this.current(generation)) void this.load(); });
  }
  private restrict(error: unknown, fetchAppeal = true) {
    const code = errorCode(error);
    if (!['ACCOUNT_TEMPORARILY_BANNED', 'ACCOUNT_PERMANENTLY_BANNED'].includes(code) || isRateLimitResponse(error)) return false;
    this.invalidate(); this.locked = false;
    this.install({ phase: code === 'ACCOUNT_TEMPORARILY_BANNED' ? 'temporarySuspension' : 'permanentAppeal', account: null, profile: null, error: null, appeal: null, appealUncertain: false, suspensionBusy: false, suspensionExpiry: error instanceof ApiError ? validExpiry(error.detail.expiresAt) : null });
    if (fetchAppeal && code === 'ACCOUNT_PERMANENTLY_BANNED') void this.refreshAppeal();
    return true;
  }
  // Minimal restricted capability: no arbitrary URL or method is exposed.
  refreshAppeal = () => this.runAppeal();
  submitAppeal = (statement: string) => this.runAppeal(statement);
  private async runAppeal(statement?: string) {
    if (!this.available() || this.locked || !this.user || this.snapshot.phase !== 'permanentAppeal') return;
    if (statement !== undefined && (this.snapshot.appeal?.status !== 'AVAILABLE' || this.snapshot.appealUncertain || !validStatement(statement))) return;
    this.locked = true;
    const generation = this.generation, user = this.user, signal = this.controller.signal;
    this.install({ suspensionBusy: true, error: null });
    let submissionError: string | null = null;
    try {
      if (statement !== undefined) {
        this.install({ appealUncertain: true });
        try { await this.api.request('/me/ban/appeal', signal, user, 'POST', { statement: statement.trim() }, 201, false); }
        catch (error) {
          if (!this.current(generation)) return;
          if (this.restrict(error, false)) return;
          submissionError = safeMessage(error);
          // Even an uncertain write or already-submitted conflict reconciles by GET only.
          if (terminalCodes.has(errorCode(error)) && errorCode(error) !== 'INVALID_TOKEN') throw error;
        }
      }
      const appeal = parseAppeal(await this.api.request('/me/ban/appeal', signal, user, 'GET', undefined, 200));
      if (!this.current(generation)) return;
      this.install({ appeal, appealUncertain: false, error: appeal.status === 'AVAILABLE' && submissionError ? { owner: 'shared', message: submissionError } : null });
      if (appeal.status === 'APPROVED') {
        this.locked = false;
        this.invalidate();
        await this.load();
      }
    } catch (error) {
      if (!this.current(generation)) return;
      if (this.restrict(error, false)) return;
      if (terminalCodes.has(errorCode(error))) { this.locked = false; this.invalidate(); await this.load(); return; }
      this.install({ appealUncertain: true, error: { owner: 'shared', message: 'No pudimos confirmar el estado de tu solicitud. Intentá actualizarlo.' } });
    } finally {
      if (this.current(generation)) { this.locked = false; this.install({ suspensionBusy: false }); }
    }
  }
  private async load(sendInitialVerification = false) {
    const user = this.user;
    if (!user || this.locked) return;
    this.locked = true;
    this.ownership?.assert();
    const generation = this.generation;
    const signal = this.controller.signal;
    const preserved = ['temporarySuspension', 'permanentAppeal'].includes(this.snapshot.phase);
    this.install({ phase: preserved ? this.snapshot.phase : 'loading', suspensionBusy: preserved, operation: this.snapshot.phase === 'authenticating' ? this.snapshot.operation : null, error: null, account: null, profile: null, recoveryBusy: null, recoveryUncertain: false, recoveryTerminal: false });
    try {
      if (sendInitialVerification) {
        try {
          await this.auth.verify(user);
          if (!this.current(generation)) return;
          this.install({ verificationMessage: 'Te enviamos un email para verificar tu cuenta.' });
        } catch (error) {
          if (!this.current(generation)) return;
          if (terminalCodes.has(errorCode(error))) throw error;
          this.install({ verificationDeliveryError: {
            message: verificationErrorMessage(error, true),
            resendAt: verificationRateLimited(error) ? Date.now() + resendVerificationCooldownMs : 0,
          } });
        }
      }
      const session = await bootstrap(this.api, user, signal, this.localVerification);
      if (this.current(generation)) {
        this.install({ phase: 'ready', operation: null, ...session, appeal: null, appealUncertain: false, suspensionBusy: false, suspensionExpiry: null });
        void this.refreshAdminEligibility();
      }
    } catch (error) {
      if (!this.current(generation)) return;
      if (this.restrict(error)) return;
      if (error instanceof DeletedAccountError) {
        this.install({ phase: 'deletionRecovery', account: error.account, profile: null, recoveryBusy: null, recoveryUncertain: false, recoveryTerminal: false, error: null });
      } else if (terminalCodes.has(errorCode(error))) {
        // Clear only the identity owned by this generation; auth observer is gated.
        this.install({ phase: 'signingOut' });
        try { await this.auth.signOut(); }
        catch { if (this.current(generation)) this.install({ phase: 'recoverable', error: { message: 'No pudimos cerrar la sesión inválida. Intentá cerrar sesión nuevamente.', owner: 'shared' } }); return; }
        if (this.current(generation)) { this.user = null; this.install({ phase: 'login', error: { message: safeMessage(error), owner: 'shared' } }); }
      } else {
        const restricted = ['ACCOUNT_PENDING_DELETION', 'ACCOUNT_DELETED', 'ACCOUNT_TEMPORARILY_BANNED', 'ACCOUNT_PERMANENTLY_BANNED'].includes(errorCode(error));
        this.install({ phase: preserved && !restricted ? this.snapshot.phase : restricted ? 'restricted' : 'recoverable', error: { manualCheckAfter: manualCheckAfter(error), message: safeMessage(error), owner: 'shared' } });
      }
    } finally { if (this.current(generation)) { this.locked = false; this.install({ suspensionBusy: false, operation: null }); } }
  }
  retry = () => {
    const deadline = this.snapshot.error?.manualCheckAfter;
    if (this.snapshot.phase === 'recoverable' && deadline !== undefined && Date.now() <= deadline) return;
    if (!this.available() || this.locked) return;
    if (this.snapshot.phase === 'permanentAppeal' && this.snapshot.appeal?.status !== 'APPROVED') { void this.refreshAppeal(); return; }
    if (this.snapshot.phase === 'deletionRecovery') { void this.recoverDeletion('refresh'); return; }
    if (this.user) void this.load();
    else this.install({ phase: 'login', error: null });
  };
  authenticate = (operation: 'signIn' | 'signUp' | 'google', email = '', password = '', keepSignedIn = false) => {
    if (!this.available() || this.locked || this.snapshot.phase !== 'login') return;
    const owner = operation === 'google' ? 'shared' : operation;
    if (operation !== 'google' && (!email.trim() || !password.trim())) {
      this.install({ error: { message: 'Ingresá email y contraseña.', owner } }); return;
    }
    this.locked = true;
    const generation = this.invalidate();
    this.startupGeneration++;
    this.install({ phase: 'authenticating', operation, error: null, resetMessage: null });
    // Called synchronously: popup opens in the original user interaction.
    let request: Promise<Identity>;
    try { request = operation === 'google' ? this.auth.google() : operation === 'signIn' ? this.auth.signIn(email.trim(), password, keepSignedIn) : this.auth.signUp(email.trim(), password, keepSignedIn); }
    catch (error) { request = Promise.reject(error); }
    void request.then(user => {
      if (!this.current(generation)) return;
      if (this.user && this.user.uid !== user.uid) { this.replace(this.user); return; }
      this.user = user;
      this.locked = false;
      void this.load(operation === 'signUp' && !this.localVerification && !user.emailVerified);
    }).catch(error => {
      if (!this.current(generation)) return;
      this.locked = false;
      this.install({ phase: 'login', operation: null, error: { message: safeMessage(error), owner } });
    });
  };
  reset = (email: string) => {
    if (!this.available() || this.locked || (this.snapshot.resetAt ?? 0) > Date.now() || (this.snapshot.error?.manualCheckAfter ?? -1) >= Date.now()) return;
    const clean = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
      this.install({ error: { message: 'El email no tiene un formato válido.', owner: 'signIn' }, resetMessage: null }); return;
    }
    this.locked = true;
    this.ownership?.assert();
    const generation = this.generation;
    this.install({ operation: 'reset', error: null, resetMessage: null });
    void this.api.request('/auth/password-reset', this.controller.signal, undefined, 'POST', { email: clean }, 202).then(() => {
      if (this.current(generation)) this.install({ resetMessage: 'Si el email está registrado, te enviamos instrucciones para recuperar el acceso.', resetAt: Date.now() + 60000 });
    }).catch(error => {
      if (this.current(generation)) this.install({ error: { manualCheckAfter: manualCheckAfter(error), message: safeMessage(error, 'password-reset'), owner: 'signIn' } });
    }).finally(() => { if (this.current(generation)) { this.locked = false; this.install({ operation: null }); } });
  };
  signOut = () => {
    if (!this.available() || this.snapshot.phase === 'signingOut') return;
    const revoke = this.leaveAdmin();
    const generation = this.invalidate();
    this.locked = true;
    this.install({ phase: 'signingOut', operation: null, account: null, profile: null, error: null });
    void revoke.then(() => { if (!this.current(generation)) return; return this.auth.signOut(); }).then(() => {
      if (this.current(generation)) { this.user = null; this.install({ ...initial, phase: 'login', adminWarning: this.snapshot.adminWarning ?? null }); }
    }).catch(error => {
      if (this.current(generation)) this.install({ phase: 'recoverable', error: { message: safeMessage(error), owner: 'shared' } });
    }).finally(() => { if (this.current(generation)) this.locked = false; });
  };
}
