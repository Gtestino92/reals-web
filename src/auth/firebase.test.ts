import { TabOwnershipManager } from '../tabs/TabOwnershipManager';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Identity } from './firebase';
const sdk = vi.hoisted(() => ({
  auth: { currentUser: null as Identity | null },
  initializeApp: vi.fn(() => ({})), getApps: vi.fn((): { name: string }[] => []), initializeAuth: vi.fn(), onAuthStateChanged: vi.fn(),
  setPersistence: vi.fn<(_auth: unknown, persistence: string) => Promise<void>>(), signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(), signInWithPopup: vi.fn(), sendEmailVerification: vi.fn(), signOut: vi.fn(),
  reauthenticateWithPopup: vi.fn(), getIdTokenResult: vi.fn(), reauthenticateWithCredential: vi.fn(), updatePassword: vi.fn(), EmailAuthProvider: { credential: vi.fn() },
}));
vi.mock('firebase/app', () => ({ getApps: sdk.getApps, initializeApp: sdk.initializeApp, deleteApp: vi.fn() }));
vi.mock('firebase/auth', () => ({ ...sdk, browserLocalPersistence: 'local', browserSessionPersistence: 'session', browserPopupRedirectResolver: 'popup', GoogleAuthProvider: class {} }));
import { configureFirebase, localVerificationEnabled } from './firebase';
const env = { DEV: true, MODE: 'test', PROD: false, BASE_URL: '/', SSR: false, VITE_FIREBASE_API_KEY: 'fake-key', VITE_FIREBASE_AUTH_DOMAIN: 'fake.firebaseapp.com', VITE_FIREBASE_PROJECT_ID: 'fake', VITE_FIREBASE_APP_ID: 'fake-app' };
const user: Identity = { uid: 'f', emailVerified: false, getIdToken: vi.fn(), reload: vi.fn() };
let observer: (user: Identity | null) => void;
const next = vi.fn();
const failure = vi.fn();
const unsubscribe = vi.fn();
it.each(['dev', 'prod'])('disallows local verification in %s even on a loopback Vite server', VITE_REALS_ENVIRONMENT => {
  const optedIn = {
    ...env, VITE_REALS_ENVIRONMENT, VITE_API_BASE_URL: 'https://reals-web.pages.dev',
    VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION: 'true',
  };
  expect(localVerificationEnabled(optedIn, 'localhost')).toBe(false);
  expect(configureFirebase({ ...optedIn, DEV: false, PROD: true })).toEqual({
    error: expect.stringContaining('VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION'),
  });
  expect(sdk.initializeAuth).not.toHaveBeenCalled();
});
it('fails before Firebase initialization when remote routing is missing or unsafe', () => {
  expect(configureFirebase({ ...env, DEV: false, PROD: true, VITE_REALS_ENVIRONMENT: 'dev' }))
    .toEqual({ error: expect.stringContaining('VITE_API_BASE_URL') });
  expect(sdk.initializeApp).not.toHaveBeenCalled();
});
function service() {
  const setup = configureFirebase(env);
  if (!('service' in setup)) throw new Error('configuration');
  return setup.service;
}
const flush = async () => { await new Promise<void>(resolve => queueMicrotask(resolve)); await Promise.resolve(); };
it('uses correctly encoded Spanish when the password access method is unavailable', async () => {
  await expect(service().changePassword!(user, 'current-secret', 'next-secret')).rejects.toThrow('Método de acceso no disponible.');
  expect(sdk.reauthenticateWithCredential).not.toHaveBeenCalled();
});
it('reauthenticates before updating password and refreshes the token', async () => {
  const identity = { ...user, email: 'fixture@example.com', providerData: [{ providerId: 'password', uid: 'f', displayName: null, email: null, phoneNumber: null, photoURL: null }] };
  sdk.auth.currentUser = identity;
  sdk.EmailAuthProvider.credential.mockReturnValue({ providerId: 'password' });
  await service().changePassword!(identity, 'current-secret', 'next-secret');
  expect(sdk.reauthenticateWithCredential).toHaveBeenCalledExactlyOnceWith(identity, { providerId: 'password' });
  expect(sdk.updatePassword).toHaveBeenCalledExactlyOnceWith(identity, 'next-secret');
  expect(user.getIdToken).toHaveBeenCalledWith(true);
});
it.each(['failure', 'identity-switch'])('never updates password after reauthentication %s', async scenario => {
  const identity = { ...user, email: 'fixture@example.com', providerData: [{ providerId: 'password', uid: 'f', displayName: null, email: null, phoneNumber: null, photoURL: null }] };
  sdk.auth.currentUser = identity;
  if (scenario === 'failure') sdk.reauthenticateWithCredential.mockRejectedValueOnce(new Error('credential rejected'));
  else sdk.reauthenticateWithCredential.mockImplementationOnce(async () => { sdk.auth.currentUser = { ...user, uid: 'different' }; });
  await expect(service().changePassword!(identity, 'current-secret', 'next-secret')).rejects.toThrow();
  expect(sdk.updatePassword).not.toHaveBeenCalled();
});
beforeEach(() => {
  vi.resetAllMocks(); sdk.auth.currentUser = null; sdk.getApps.mockReturnValue([]);
  sdk.initializeAuth.mockReturnValue(sdk.auth);
  sdk.setPersistence.mockResolvedValue(undefined);
  sdk.onAuthStateChanged.mockImplementation((_auth, callback) => { observer = callback; return unsubscribe; });
  for (const method of [sdk.signInWithEmailAndPassword, sdk.createUserWithEmailAndPassword, sdk.signInWithPopup]) method.mockResolvedValue({ user });
});
afterEach(() => vi.restoreAllMocks());
it('initializes with session first and local restoration support, without changing existing persistence', () => {
  service();
  expect(sdk.initializeAuth).toHaveBeenCalledWith(expect.anything(), { persistence: ['session', 'local'], popupRedirectResolver: 'popup' });
  expect(sdk.setPersistence).not.toHaveBeenCalled();
});
it.each([false, true])('awaits selected persistence before email sign-in and signup (keepSignedIn=%s)', async keepSignedIn => {
  const auth = service();
  for (const [operation, sdkOperation] of [[auth.signIn, sdk.signInWithEmailAndPassword], [auth.signUp, sdk.createUserWithEmailAndPassword]] as const) {
    let resolve!: () => void;
    sdk.setPersistence.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
    const pending = operation('fake@example.com', 'fake-password', keepSignedIn);
    expect(sdk.setPersistence).toHaveBeenLastCalledWith(sdk.auth, keepSignedIn ? 'local' : 'session');
    expect(sdkOperation).not.toHaveBeenCalled();
    resolve(); expect(await pending).toBe(user);
    expect(sdkOperation).toHaveBeenCalledExactlyOnceWith(sdk.auth, 'fake@example.com', 'fake-password');
  }
});
it.each(['signIn', 'signUp'] as const)('persistence failure prevents %s with no local fallback', async operation => {
  const auth = service(); sdk.setPersistence.mockRejectedValueOnce(new Error('private diagnostic'));
  await expect(auth[operation]('fake@example.com', 'fake-password', false)).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  expect(sdk.signInWithEmailAndPassword).not.toHaveBeenCalled(); expect(sdk.createUserWithEmailAndPassword).not.toHaveBeenCalled();
  expect(sdk.setPersistence.mock.calls.every(call => call[1] === 'session')).toBe(true);
});
it('prepares anonymous session before publishing login and opens Google synchronously without new awaits', async () => {
  const auth = service(); auth.observe(next, failure);
  let resolve!: () => void;
  sdk.setPersistence.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
  observer(null); expect(next).not.toHaveBeenCalled();
  resolve(); await flush(); expect(next).toHaveBeenCalledExactlyOnceWith(null);
  const calls = sdk.setPersistence.mock.calls.length;
  const pending = auth.google();
  expect(sdk.signInWithPopup).toHaveBeenCalledOnce();
  expect(sdk.setPersistence).toHaveBeenCalledTimes(calls);
  expect(await pending).toBe(user);
});
it('fails closed when anonymous persistence preparation fails, including Google', async () => {
  const auth = service(); auth.observe(next, failure);
  sdk.setPersistence.mockRejectedValueOnce(new Error('private diagnostic'));
  observer(null); await flush();
  expect(next).not.toHaveBeenCalled(); expect(failure).toHaveBeenCalledWith(expect.objectContaining({ code: 'auth/persistence-unavailable' }));
  await expect(auth.google()).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  expect(sdk.signInWithPopup).not.toHaveBeenCalled();
});
it.each(['signIn', 'signUp'] as const)('resets failed %s local persistence before a subsequent session-only Google click', async operation => {
  const auth = service(); auth.observe(next, failure); observer(null); await flush();
  const sdkOperation = operation === 'signIn' ? sdk.signInWithEmailAndPassword : sdk.createUserWithEmailAndPassword;
  sdkOperation.mockRejectedValueOnce({ code: 'auth/invalid-credential' });
  await expect(auth[operation]('fake@example.com', 'fake-password', true)).rejects.toMatchObject({ code: 'auth/invalid-credential' });
  expect(sdk.setPersistence.mock.calls.slice(-2).map(call => call[1])).toEqual(['local', 'session']);
  const pending = auth.google(); expect(sdk.signInWithPopup).toHaveBeenCalledOnce(); await pending;
});
it('blocks Google if restoring session persistence after a failed local login also fails', async () => {
  const auth = service();
  sdk.signInWithEmailAndPassword.mockRejectedValueOnce({ code: 'auth/invalid-credential' });
  sdk.setPersistence.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('storage unavailable'));
  await expect(auth.signIn('fake@example.com', 'fake-password', true)).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  await expect(auth.google()).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  expect(sdk.signInWithPopup).not.toHaveBeenCalled();
});
it('restores authenticated observers without setPersistence or credential authentication', () => {
  const auth = service(); auth.observe(next, failure); sdk.auth.currentUser = user; observer(user);
  expect(next).toHaveBeenCalledExactlyOnceWith(user); expect(sdk.setPersistence).not.toHaveBeenCalled();
  expect(sdk.signInWithEmailAndPassword).not.toHaveBeenCalled(); expect(sdk.signInWithPopup).not.toHaveBeenCalled();
});
it('drops obsolete anonymous preparation on another-tab identity replacement and unsubscription', async () => {
  const auth = service(); const stop = auth.observe(next, failure);
  let resolve!: () => void;
  sdk.setPersistence.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
  observer(null); sdk.auth.currentUser = user; observer(user); resolve(); await flush();
  expect(next).toHaveBeenCalledExactlyOnceWith(user);
  await expect(auth.google()).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  sdk.auth.currentUser = null;
  observer(null); stop(); await flush();
  expect(next).toHaveBeenCalledTimes(1); expect(unsubscribe).toHaveBeenCalledOnce();
});
it('does not start stale credential work after unmount while persistence is pending', async () => {
  const auth = service(); const stop = auth.observe(next, failure);
  let resolve!: () => void;
  sdk.setPersistence.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
  const pending = auth.signIn('fake@example.com', 'fake-password', false); stop(); resolve();
  await expect(pending).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  expect(sdk.signInWithEmailAndPassword).not.toHaveBeenCalled();
});
it('delegates sign-out and prepares anonymous session on SDK signout notification', async () => {
  const auth = service(); auth.observe(next, failure); sdk.auth.currentUser = user; observer(user);
  await auth.signOut(); expect(sdk.signOut).toHaveBeenCalledExactlyOnceWith(sdk.auth);
  sdk.auth.currentUser = null; observer(null); await flush(); expect(next).toHaveBeenLastCalledWith(null);
  expect(sdk.setPersistence).toHaveBeenLastCalledWith(sdk.auth, 'session');
});
it('application auth never writes credentials or tokens to custom browser storage', async () => {
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const auth = service(); auth.observe(next, failure); observer(null); await flush();
  await auth.google();
  await auth.signIn('fake@example.com', 'fake-password', false);
  await auth.signUp('fake@example.com', 'fake-password', true);
  await auth.signOut();
  expect(storage).not.toHaveBeenCalled();
});
it('waits for session preparation on signout before permitting another Google click', async () => {
  const auth = service(); sdk.auth.currentUser = user;
  sdk.signOut.mockImplementationOnce(async () => { sdk.auth.currentUser = null; });
  let resolve!: () => void;
  sdk.setPersistence.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
  const pending = auth.signOut(); await flush();
  await expect(auth.google()).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  expect(sdk.signInWithPopup).not.toHaveBeenCalled();
  resolve(); await pending;
  const popup = auth.google(); expect(sdk.signInWithPopup).toHaveBeenCalledOnce(); await popup;
});
it('reports signout persistence preparation failure and blocks Google', async () => {
  const auth = service(); sdk.setPersistence.mockRejectedValueOnce(new Error('private diagnostic'));
  await expect(auth.signOut()).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  await expect(auth.google()).rejects.toMatchObject({ code: 'auth/persistence-unavailable' });
  expect(sdk.signInWithPopup).not.toHaveBeenCalled();
});
it('initialization failure becomes a safe configuration error', () => {
  sdk.initializeAuth.mockImplementationOnce(() => { throw new Error('private diagnostic'); });
  const setup = configureFirebase(env); expect(setup).toEqual({ error: expect.stringContaining('.env.local') }); expect(JSON.stringify(setup)).not.toContain('private diagnostic');
});

it.each(['signIn', 'signUp'] as const)('ownership loss while selecting persistence prevents SDK %s and preserves identity', async operation => {
  const ownership = new TabOwnershipManager();
  vi.spyOn(ownership, 'assert').mockImplementation(() => {});
  const setup = configureFirebase(env, ownership);
  if (!('service' in setup)) throw Error('configuration');
  let finish!: () => void;
  sdk.setPersistence.mockImplementationOnce(() => new Promise<void>(done => { finish = done; }));
  const pending = setup.service[operation]('fixture@example.test', 'synthetic', false);
  ownership.stop(); finish();
  await expect(pending).rejects.toHaveProperty('name', 'AbortError');
  expect(sdk.signInWithEmailAndPassword).not.toHaveBeenCalled(); expect(sdk.createUserWithEmailAndPassword).not.toHaveBeenCalled(); expect(sdk.signOut).not.toHaveBeenCalled();
});
it('ownership loss between reauthentication and update prevents password mutation', async () => {
  const ownership = new TabOwnershipManager(); vi.spyOn(ownership, 'assert').mockImplementation(() => {});
  const identity = { ...user, email: 'fixture@example.test', providerData: [{ providerId: 'password', uid: 'f', displayName: null, email: null, phoneNumber: null, photoURL: null }] };
  sdk.auth.currentUser = identity;
  const setup = configureFirebase(env, ownership); if (!('service' in setup)) throw Error('configuration');
  sdk.reauthenticateWithCredential.mockImplementationOnce(async () => { ownership.stop(); });
  await expect(setup.service.changePassword!(identity, 'synthetic', 'synthetic-next')).rejects.toHaveProperty('name', 'AbortError');
  expect(sdk.updatePassword).not.toHaveBeenCalled(); expect(sdk.auth.currentUser).toBe(identity); expect(sdk.signOut).not.toHaveBeenCalled();
});

it('opens Google reauthentication synchronously and checks refreshed provider and auth_time', async () => {
  sdk.auth.currentUser = user;
  sdk.reauthenticateWithPopup.mockResolvedValue({ user });
  sdk.getIdTokenResult.mockResolvedValue({ signInProvider: 'google.com', authTime: new Date().toISOString() });
  const pending = service().reauthenticateGoogle!(user);
  expect(sdk.reauthenticateWithPopup).toHaveBeenCalledOnce();
  await pending; expect(sdk.getIdTokenResult).toHaveBeenCalledWith(user, true);
});
it.each(['password', 'stale', 'future', 'malformed'])('rejects unsuitable Google reauthentication token: %s', async scenario => {
  sdk.auth.currentUser = user; sdk.reauthenticateWithPopup.mockResolvedValue({ user });
  sdk.getIdTokenResult.mockResolvedValue({ signInProvider: scenario === 'password' ? 'password' : 'google.com', authTime: scenario === 'malformed' ? 'bad' : new Date(Date.now() + (scenario === 'future' ? 60000 : -300000)).toISOString() });
  await expect(service().reauthenticateGoogle!(user)).rejects.toThrow();
});
it('does not install Google reauthentication after identity replacement', async () => {
  sdk.auth.currentUser = user;
  sdk.reauthenticateWithPopup.mockImplementation(async () => { sdk.auth.currentUser = { ...user, uid: 'other' }; });
  await expect(service().reauthenticateGoogle!(user)).rejects.toThrow();
  expect(sdk.getIdTokenResult).not.toHaveBeenCalled();
});

it('discards obsolete observer deliveries after sign-out and after a subsequent sign-in', async () => {
  const auth = service(); auth.observe(next, failure);
  sdk.auth.currentUser = user;
  await auth.signOut();
  sdk.auth.currentUser = null; observer(null); await flush();
  observer(user);
  expect(next.mock.calls).toEqual([[null]]);
  const replacement = { ...user, uid: 'replacement' };
  sdk.signInWithPopup.mockResolvedValueOnce({ user: replacement });
  await auth.google();
  sdk.auth.currentUser = replacement; observer(replacement);
  observer(user); observer(null); await flush();
  expect(next.mock.calls).toEqual([[null], [replacement]]);
  expect(sdk.signOut).toHaveBeenCalledOnce();
});

const passwordIdentity = () => ({ ...user, email: 'fixture@example.com', providerData: [{ providerId: 'password', uid: 'f', displayName: null, email: null, phoneNumber: null, photoURL: null }] });
it('creates only the primary app at startup and exposes the phone factory only on explicit opt-in', () => {
  expect(service().phoneVerification).toBeUndefined();
  const setup = configureFirebase({ ...env, VITE_PHONE_VERIFICATION_ENABLED: 'true' });
  if (!('service' in setup)) throw new Error('configuration');
  expect(typeof setup.service.phoneVerification).toBe('function');
  expect(sdk.initializeApp.mock.calls.every(call => (call as unknown[]).length === 1)).toBe(true);
});
it('keeps the default app as primary even when the named phone app exists', () => {
  const primary = { name: '[DEFAULT]' };
  sdk.getApps.mockReturnValue([{ name: 'reals-phone-verification' }, primary]);
  service();
  expect(sdk.initializeApp).not.toHaveBeenCalled();
  expect(sdk.initializeAuth).toHaveBeenCalledWith(primary, expect.anything());
});
it('reads the primary sign-in context from the cached token without forcing a refresh', async () => {
  sdk.auth.currentUser = user;
  sdk.getIdTokenResult.mockResolvedValue({ signInProvider: 'password', authTime: 'Sat, 12 Dec 2026 10:00:00 GMT' });
  await expect(service().authenticationContext!(user)).resolves.toEqual({ provider: 'password', authTime: Date.parse('2026-12-12T10:00:00Z') });
  expect(sdk.getIdTokenResult).toHaveBeenCalledExactlyOnceWith(user);
});
it('reauthenticates the primary password identity, installs a fresh token and never changes the password', async () => {
  const identity = passwordIdentity();
  sdk.auth.currentUser = identity;
  sdk.EmailAuthProvider.credential.mockReturnValue({ providerId: 'password' });
  await service().reauthenticatePassword!(identity, 'fixture-secret');
  expect(sdk.EmailAuthProvider.credential).toHaveBeenCalledExactlyOnceWith('fixture@example.com', 'fixture-secret');
  expect(sdk.reauthenticateWithCredential).toHaveBeenCalledExactlyOnceWith(identity, { providerId: 'password' });
  expect(user.getIdToken).toHaveBeenCalledWith(true);
  expect(sdk.updatePassword).not.toHaveBeenCalled();
  sdk.reauthenticateWithCredential.mockImplementationOnce(async () => { sdk.auth.currentUser = { ...user, uid: 'different' }; });
  await expect(service().reauthenticatePassword!(identity, 'fixture-secret')).rejects.toMatchObject({ name: 'AbortError' });
});
