import { deleteApp, getApps, initializeApp } from 'firebase/app';
import type { FirebaseApp, FirebaseOptions } from 'firebase/app';
import { inMemoryPersistence, initializeAuth, RecaptchaVerifier, signInWithPhoneNumber, signOut } from 'firebase/auth';
import type { Auth, ConfirmationResult } from 'firebase/auth';

/**
 * Secondary Firebase app used only as phone-possession evidence (PHONE-01-W).
 *
 * Ownership rules:
 * - The app is separately named and its Auth is created with `initializeAuth(..., inMemoryPersistence)`
 *   before anything else can initialize Auth for it, so nothing reaches localStorage, sessionStorage or
 *   IndexedDB and the primary app, Auth instance and observers never see this sign-in.
 * - At most one session is live. A new session first retires the previous one and creates its app only
 *   after the previous app was signed out and deleted, so initialization and deletion never overlap.
 * - The secondary ID token is returned to the caller for the completion body only; it is never installed
 *   into the ordinary API client.
 * - A partially initialized or incompletely retired instance is never reused: a failed Auth initialization
 *   retires the session (deleting the owned app), and a new session refuses to start while an app with the
 *   reserved name is still registered, because Firebase would silently return that existing app and Auth.
 *   Only the reserved secondary name is ever deleted; the primary `[DEFAULT]` app is never touched.
 */
export const phoneAppName = 'reals-phone-verification';

export interface PhoneAuthSession {
  /** Runs reCAPTCHA app verification and asks Firebase to send a code to the backend-normalized number. */
  sendCode(phoneNumber: string, host: HTMLElement): Promise<void>;
  /** Confirms the code and returns the ID token of the confirmed secondary user. */
  confirmCode(code: string): Promise<string>;
  /** Clears the verifier, signs out the secondary Auth and deletes the secondary app. Idempotent. */
  dispose(): Promise<void>;
}
export type PhoneAuthFactory = () => PhoneAuthSession;

const stale = () => new DOMException('Verificación telefónica obsoleta', 'AbortError');
const notRetired = () => Object.assign(new Error('Secondary phone app still registered'), { code: 'phone/secondary-not-retired' });
const registered = () => getApps().find(app => app.name === phoneAppName);
let retiring: Promise<void> = Promise.resolve();
let live: SecondaryPhoneSession | null = null;

class SecondaryPhoneSession implements PhoneAuthSession {
  private ready: Promise<Auth> | undefined;
  private app: FirebaseApp | undefined;
  private verifier: RecaptchaVerifier | undefined;
  private widget: HTMLElement | undefined;
  private confirmation: ConfirmationResult | undefined;
  private disposed = false;
  private done: Promise<void> | undefined;
  constructor(private readonly options: FirebaseOptions) {}
  private check() { if (this.disposed) throw stale(); }
  private open(): Promise<Auth> {
    this.check();
    this.ready ??= (async () => {
      await retiring;
      this.check();
      const leftover = registered();
      if (leftover) {
        // Retirement did not complete (or something else registered the name): discard, never reuse.
        try { await deleteApp(leftover); } catch { /* checked below */ }
        this.check();
        if (registered()) throw notRetired();
      }
      const app = initializeApp(this.options, phoneAppName);
      this.app = app;
      try {
        const auth = initializeAuth(app, { persistence: inMemoryPersistence });
        auth.languageCode = 'es';
        return auth;
      } catch (error) {
        // The app exists without a usable in-memory Auth: retire this session, which deletes the app.
        void this.dispose();
        throw error;
      }
    })();
    return this.ready;
  }
  private clearVerifier() {
    const verifier = this.verifier, widget = this.widget;
    this.verifier = undefined; this.widget = undefined;
    try { verifier?.clear(); } catch { /* already destroyed */ }
    widget?.remove();
  }
  async sendCode(phoneNumber: string, host: HTMLElement) {
    const auth = await this.open();
    this.check();
    this.confirmation = undefined;
    try {
      if (!this.verifier) {
        // A fresh child keeps the caller's container empty and lets a retry render a new widget. A
        // constructor failure removes the child below.
        const widget = document.createElement('div');
        host.appendChild(widget);
        this.widget = widget;
        this.verifier = new RecaptchaVerifier(auth, widget, { size: 'invisible' });
      }
      const confirmation = await signInWithPhoneNumber(auth, phoneNumber, this.verifier);
      this.check();
      this.confirmation = confirmation;
    } catch (error) {
      this.clearVerifier();
      this.check();
      throw error;
    }
  }
  async confirmCode(code: string) {
    this.check();
    const confirmation = this.confirmation;
    if (!confirmation) throw Object.assign(new Error('No verification in progress'), { code: 'auth/missing-verification-id' });
    const credential = await confirmation.confirm(code);
    this.check();
    const auth = await this.open();
    if (auth.currentUser?.uid !== credential.user.uid) throw stale();
    const token = await credential.user.getIdToken();
    this.check();
    return token;
  }
  dispose() {
    if (this.done) return this.done;
    this.disposed = true;
    this.confirmation = undefined;
    if (live === this) live = null;
    const ready = this.ready;
    this.clearVerifier();
    this.done = retiring = retiring.then(async () => {
      if (!ready) return;
      // Settles even when initialization failed part-way: an app created before an Auth failure is still owned.
      const auth = await ready.catch(() => undefined);
      if (auth) { try { await signOut(auth); } catch { /* deletion below still discards the in-memory user */ } }
      // deleteApp unregisters the name before its provider cleanup, so a rejection here cannot leave the app
      // reusable; a later session still verifies the name is free before initializing.
      if (this.app) { try { await deleteApp(this.app); } catch { /* checked by the next session */ } }
    });
    return this.done;
  }
}

export function phoneAuthFactory(options: FirebaseOptions): PhoneAuthFactory {
  return () => {
    void live?.dispose();
    const session = new SecondaryPhoneSession(options);
    live = session;
    return session;
  };
}
