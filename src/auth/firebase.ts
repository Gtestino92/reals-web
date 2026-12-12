import { appCheckTokens } from './appCheck';
import type { AppCheckTokenProvider } from './appCheck';
import { isLocalVite, missingFirebaseSettings, phoneVerificationEnabled, resolveEnvironment } from '../config/environment';
import { phoneAuthFactory } from '../phone/secondaryAuth';
import type { PhoneAuthFactory } from '../phone/secondaryAuth';
import type { TabOwnershipManager } from '../tabs/TabOwnershipManager';
import { getApps, initializeApp } from 'firebase/app';
import { browserLocalPersistence, browserSessionPersistence, setPersistence, browserPopupRedirectResolver, createUserWithEmailAndPassword, GoogleAuthProvider, initializeAuth, onAuthStateChanged, sendEmailVerification, signInWithEmailAndPassword, signInWithPopup, signOut, EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, getIdTokenResult, updatePassword } from 'firebase/auth';
import type { User } from 'firebase/auth';

export type Identity = Pick<User, 'uid' | 'emailVerified' | 'getIdToken' | 'reload'> & Partial<Pick<User, 'providerData'>>;
export interface GoogleContext { provider: string | null; authTime: number }
/** Primary sign-in method used to reauthenticate. Refreshing an ID token is never reauthentication. */
export type PrimaryReauthentication = { method: 'google' } | { method: 'password'; password: string };
export interface AuthService {
  googleContext?: (identity: Identity) => Promise<GoogleContext>;
  reauthenticateGoogle?: (identity: Identity) => Promise<void>;
  /** Current primary token claims without forcing a refresh. */
  authenticationContext?: (identity: Identity) => Promise<GoogleContext>;
  reauthenticatePassword?: (identity: Identity, password: string) => Promise<void>;
  /** Present only when DEV phone verification is enabled for this build. */
  phoneVerification?: PhoneAuthFactory;
  appCheckToken?: AppCheckTokenProvider;
  observe: (next: (user: Identity | null) => void, error: (error: unknown) => void) => () => void;
  signIn: (email: string, password: string, keepSignedIn: boolean) => Promise<Identity>;
  signUp: (email: string, password: string, keepSignedIn: boolean) => Promise<Identity>;
  google: () => Promise<Identity>;
  verify: (user: Identity) => Promise<void>;
  changePassword?: (identity: Identity, current: string, next: string) => Promise<void>;
  signOut: () => Promise<void>;
}
export type FirebaseSetup = { service: AuthService; localVerification: boolean } | { error: string };
export function localVerificationEnabled(env: ImportMetaEnv, hostname: string) {
  return isLocalVite(env) && env.VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}
export function configureFirebase(env: ImportMetaEnv = import.meta.env, ownership?: TabOwnershipManager): FirebaseSetup {
  try { resolveEnvironment(env); }
  catch (error) { return { error: error instanceof Error ? error.message : 'Configuración de entorno no válida.' }; }
  if (missingFirebaseSettings(env).length) {
    return { error: 'Firebase no está configurado. Completá .env.local con la configuración Web del proyecto local y reiniciá Vite. Consultá docs/local-development.md.' };
  }
  try {
    const options = { apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID };
    // Only the default app is primary; the named phone-verification app is never reused here.
    const app = getApps().find(candidate => candidate.name === '[DEFAULT]') ?? initializeApp(options);
    const auth = initializeAuth(app, { persistence: [browserSessionPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
    let googleSessionReady = false;
    let authRevision = 0;
    const checkpoint = () => { ownership?.assert(); const signal = ownership?.signal; return () => { signal?.throwIfAborted(); ownership?.assert(); }; };
    const persistenceError = () => Object.assign(new Error('Authentication persistence unavailable'), { code: 'auth/persistence-unavailable' });
    const prepareSession = async (revision: number) => {
      const check = checkpoint();
      googleSessionReady = false;
      try { await setPersistence(auth, browserSessionPersistence); }
      catch { throw persistenceError(); }
      check();
      if (revision === authRevision && !auth.currentUser) googleSessionReady = true;
    };
    const emailAuth = async (register: boolean, email: string, password: string, keepSignedIn: boolean) => {
      googleSessionReady = false;
      const check = checkpoint();
      const revision = ++authRevision;
      try {
        try { await setPersistence(auth, keepSignedIn ? browserLocalPersistence : browserSessionPersistence); }
        catch { throw persistenceError(); }
        check();
        if (revision !== authRevision || auth.currentUser) throw persistenceError();
        return (await (register ? createUserWithEmailAndPassword(auth, email, password) : signInWithEmailAndPassword(auth, email, password))).user;
      } catch (error) {
        // A failed local-persistence attempt must not affect the next Google click.
        // Never migrate an identity restored concurrently from another tab.
        if ((!ownership || ownership.getSnapshot() === 'active') && revision === authRevision && !auth.currentUser) await prepareSession(revision);
        throw error;
      }
    };
    return {
      localVerification: localVerificationEnabled(env, window.location.hostname),
      service: {
        appCheckToken: appCheckTokens(app, env),
        ...(phoneVerificationEnabled(env) ? { phoneVerification: phoneAuthFactory(options) } : {}),
        authenticationContext: async identity => {
          const check = checkpoint(), user = auth.currentUser;
          if (!user || user.uid !== identity.uid) throw new DOMException('Sesión obsoleta', 'AbortError');
          const result = await getIdTokenResult(user);
          check();
          if (auth.currentUser !== user) throw new DOMException('Sesión obsoleta', 'AbortError');
          return { provider: result.signInProvider, authTime: Date.parse(result.authTime) };
        },
        reauthenticatePassword: async (identity, password) => {
          const check = checkpoint(), user = auth.currentUser;
          const valid = () => auth.currentUser === user && user?.uid === identity.uid;
          if (!user || !valid() || !user.email || !user.providerData.some(p => p.providerId === 'password')) throw new Error('Método de acceso no disponible.');
          await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
          check();
          if (!valid()) throw new DOMException('Sesión obsoleta', 'AbortError');
          // Install the token carrying the new auth_time before any request uses it.
          await user.getIdToken(true);
          check();
          if (!valid()) throw new DOMException('Sesión obsoleta', 'AbortError');
        },
        googleContext: async identity => {
          const check = checkpoint(), user = auth.currentUser;
          if (!user || user.uid !== identity.uid) throw new DOMException('Sesión obsoleta', 'AbortError');
          const result = await getIdTokenResult(user, true);
          check();
          if (auth.currentUser !== user) throw new DOMException('Sesión obsoleta', 'AbortError');
          return { provider: result.signInProvider, authTime: Date.parse(result.authTime) };
        },
        reauthenticateGoogle: identity => {
          const check = checkpoint(), user = auth.currentUser;
          if (!user || user.uid !== identity.uid) return Promise.reject(new Error('Sesión obsoleta'));
          // Invoked directly by the click handler; no asynchronous work before the popup.
          return reauthenticateWithPopup(user, new GoogleAuthProvider()).then(async () => {
            check();
            if (auth.currentUser !== user) throw new DOMException('Sesión obsoleta', 'AbortError');
            const token = await getIdTokenResult(user, true);
            check();
            const age = Date.now() - Date.parse(token.authTime);
            if (auth.currentUser !== user || token.signInProvider !== 'google.com' || !Number.isFinite(age) || age < 0 || age >= 300000) throw Object.assign(new Error('Google context unsuitable'), { code: 'auth/admin-google-required' });
          });
        },
        changePassword: async (identity, current, next) => {
          const check = checkpoint();
          const user = auth.currentUser;
          const valid = () => auth.currentUser === user && user?.uid === identity.uid;
          if (!user || !valid() || !user.email || !user.providerData.some(p => p.providerId === 'password')) throw new Error('Método de acceso no disponible.');
          await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
          check();
          if (!valid()) throw new DOMException('Sesión obsoleta', 'AbortError');
          await updatePassword(user, next);
          check();
          if (!valid()) throw new DOMException('Sesión obsoleta', 'AbortError');
          await user.getIdToken(true);
        },
        observe: (next, error) => {
          let active = true;
          let revision = 0;
          const unsubscribe = onAuthStateChanged(auth, user => {
            // A queued SDK event can arrive after sign-out or identity replacement.
            const current = auth.currentUser;
            if (!active || current?.uid !== user?.uid) return;
            const event = ++revision;
            const authEvent = ++authRevision;
            googleSessionReady = false;
            if (current) { next(current); return; }
            // Keep the login hidden until Google can open synchronously and safely.
            void prepareSession(authEvent).then(() => {
              if (active && event === revision && authEvent === authRevision) next(null);
            }).catch(failure => { if (active && event === revision && authEvent === authRevision) error(failure); });
          }, failure => { revision++; authRevision++; googleSessionReady = false; if (active) error(failure); });
          return () => { active = false; revision++; authRevision++; googleSessionReady = false; unsubscribe(); };
        },
        signIn: (email, password, keepSignedIn) => emailAuth(false, email, password, keepSignedIn),
        signUp: (email, password, keepSignedIn) => emailAuth(true, email, password, keepSignedIn),
        // No await precedes opening the popup from the click callback.
        google: () => {
          checkpoint();
          if (!googleSessionReady || auth.currentUser) return Promise.reject(persistenceError());
          return signInWithPopup(auth, new GoogleAuthProvider()).then(result => result.user);
        },
        verify: async user => {
          checkpoint();
          const current = auth.currentUser;
          if (!current || current.uid !== user.uid) throw new Error('Session changed');
          await sendEmailVerification(current);
        },
        signOut: async () => {
          const check = checkpoint();
          googleSessionReady = false;
          authRevision++;
          await signOut(auth);
          check();
          if (!auth.currentUser) await prepareSession(authRevision);
        },
      },
    };
  } catch {
    return { error: 'No pudimos inicializar Firebase. Revisá la configuración Web en .env.local y reiniciá Vite.' };
  }
}
