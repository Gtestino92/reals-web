import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const order: string[] = [];
  const auth = { name: 'secondary-auth', currentUser: null as { uid: string } | null, languageCode: null as string | null };
  return {
    order, auth,
    initializeApp: vi.fn((_options: unknown, name: string) => { order.push(`initializeApp:${name}`); return { name }; }),
    deleteApp: vi.fn(async (app: { name: string }) => { order.push(`deleteApp:${app.name}`); }),
    initializeAuth: vi.fn((_app: unknown, deps: unknown) => { order.push('initializeAuth'); void deps; return auth; }),
    signOut: vi.fn(async (target: unknown) => { order.push(`signOut:${(target as { name: string }).name}`); }),
    signInWithPhoneNumber: vi.fn(),
    verifiers: [] as { clear: ReturnType<typeof vi.fn>; container: HTMLElement; auth: unknown; params: unknown }[],
    getAuth: vi.fn(), linkWithPhoneNumber: vi.fn(), linkWithCredential: vi.fn(), updatePhoneNumber: vi.fn(), setPersistence: vi.fn(),
  };
});
vi.mock('firebase/app', () => ({ initializeApp: sdk.initializeApp, deleteApp: sdk.deleteApp }));
vi.mock('firebase/auth', () => ({
  inMemoryPersistence: 'in-memory', initializeAuth: sdk.initializeAuth, signOut: sdk.signOut, signInWithPhoneNumber: sdk.signInWithPhoneNumber,
  getAuth: sdk.getAuth, linkWithPhoneNumber: sdk.linkWithPhoneNumber, linkWithCredential: sdk.linkWithCredential, updatePhoneNumber: sdk.updatePhoneNumber, setPersistence: sdk.setPersistence,
  RecaptchaVerifier: class {
    clear = vi.fn();
    constructor(auth: unknown, container: HTMLElement, params: unknown) { sdk.verifiers.push({ clear: this.clear, container, auth, params }); }
  },
}));
import { phoneAppName, phoneAuthFactory } from './secondaryAuth';

const options = { apiKey: 'fake-key', authDomain: 'fake.firebaseapp.com', projectId: 'fake', appId: 'fake-app' };
let host: HTMLElement;
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
beforeEach(() => { host = document.createElement('div'); document.body.append(host); sdk.order.length = 0; sdk.verifiers.length = 0; sdk.auth.currentUser = null; });
afterEach(() => host.remove());

function confirmation(uid = 'aux', token = 'secondary-token') {
  const user = { uid, getIdToken: vi.fn(async () => token) };
  return { confirm: vi.fn(async () => { sdk.auth.currentUser = user; return { user }; }), user };
}

it('creates a named secondary app whose Auth is in-memory from its first initialization', async () => {
  const pending = confirmation();
  sdk.signInWithPhoneNumber.mockResolvedValueOnce(pending);
  const session = phoneAuthFactory(options)();
  expect(sdk.initializeApp).not.toHaveBeenCalled();
  await session.sendCode('+5491100000042', host);
  expect(sdk.initializeApp).toHaveBeenCalledExactlyOnceWith(options, phoneAppName);
  expect(phoneAppName).not.toBe('[DEFAULT]');
  expect(sdk.initializeAuth).toHaveBeenCalledExactlyOnceWith({ name: phoneAppName }, { persistence: 'in-memory' });
  expect(sdk.order.slice(0, 2)).toEqual([`initializeApp:${phoneAppName}`, 'initializeAuth']);
  expect(sdk.getAuth).not.toHaveBeenCalled(); expect(sdk.setPersistence).not.toHaveBeenCalled();
  expect(sdk.verifiers).toHaveLength(1);
  expect(sdk.verifiers[0]).toMatchObject({ auth: sdk.auth, params: { size: 'invisible' } });
  expect(sdk.verifiers[0]!.container.parentElement).toBe(host);
  expect(sdk.signInWithPhoneNumber).toHaveBeenCalledExactlyOnceWith(sdk.auth, '+5491100000042', expect.anything());
  await expect(session.confirmCode('470213')).resolves.toBe('secondary-token');
  expect(pending.confirm).toHaveBeenCalledWith('470213');
  expect(pending.user.getIdToken).toHaveBeenCalledWith();
  for (const forbidden of [sdk.linkWithPhoneNumber, sdk.linkWithCredential, sdk.updatePhoneNumber]) expect(forbidden).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0);
  await session.dispose();
});

it('clears the verifier, signs out only the secondary Auth and deletes only the secondary app, once', async () => {
  sdk.signInWithPhoneNumber.mockResolvedValueOnce(confirmation());
  const session = phoneAuthFactory(options)();
  await session.sendCode('+5491100000042', host);
  const verifier = sdk.verifiers[0]!;
  await Promise.all([session.dispose(), session.dispose()]);
  expect(verifier.clear).toHaveBeenCalledOnce();
  expect(verifier.container.isConnected).toBe(false);
  expect(host.childElementCount).toBe(0);
  expect(sdk.signOut).toHaveBeenCalledExactlyOnceWith(sdk.auth);
  expect(sdk.deleteApp).toHaveBeenCalledExactlyOnceWith({ name: phoneAppName });
  await expect(session.confirmCode('470213')).rejects.toMatchObject({ name: 'AbortError' });
});

it('does not initialize a new secondary app until the previous one is deleted', async () => {
  let releaseDelete!: () => void;
  sdk.deleteApp.mockImplementationOnce(async (app: { name: string }) => { await new Promise<void>(resolve => { releaseDelete = resolve; }); sdk.order.push(`deleteApp:${app.name}`); });
  sdk.signInWithPhoneNumber.mockResolvedValue(confirmation());
  const factory = phoneAuthFactory(options);
  const first = factory();
  await first.sendCode('+5491100000042', host);
  const second = factory(); // retires the first
  const sending = second.sendCode('+5491100000042', host);
  await flush();
  expect(sdk.initializeApp).toHaveBeenCalledOnce();
  releaseDelete();
  await sending;
  expect(sdk.order.filter(step => step.startsWith('initializeApp') || step.startsWith('deleteApp'))).toEqual([`initializeApp:${phoneAppName}`, `deleteApp:${phoneAppName}`, `initializeApp:${phoneAppName}`]);
  await second.dispose();
  sdk.signInWithPhoneNumber.mockReset();
});

it('ignores a late send result after disposal and never creates an app for a session disposed before opening', async () => {
  let resolveSend!: (value: unknown) => void;
  sdk.signInWithPhoneNumber.mockImplementationOnce(() => new Promise(resolve => { resolveSend = resolve; }));
  const factory = phoneAuthFactory(options);
  const session = factory();
  const sending = session.sendCode('+5491100000042', host);
  await flush();
  const disposed = session.dispose();
  resolveSend(confirmation());
  await expect(sending).rejects.toMatchObject({ name: 'AbortError' });
  await disposed;
  await expect(session.confirmCode('470213')).rejects.toMatchObject({ name: 'AbortError' });
  expect(sdk.deleteApp).toHaveBeenCalledOnce();
  const unused = factory();
  await unused.dispose();
  await expect(unused.sendCode('+5491100000042', host)).rejects.toMatchObject({ name: 'AbortError' });
  expect(sdk.initializeApp).toHaveBeenCalledOnce();
});

it('replaces the verifier after a failed send so an explicit retry renders a fresh widget', async () => {
  sdk.signInWithPhoneNumber.mockRejectedValueOnce(Object.assign(new Error('captcha'), { code: 'auth/captcha-check-failed' })).mockResolvedValueOnce(confirmation());
  const session = phoneAuthFactory(options)();
  await expect(session.sendCode('+5491100000042', host)).rejects.toMatchObject({ code: 'auth/captcha-check-failed' });
  expect(sdk.verifiers[0]!.clear).toHaveBeenCalledOnce();
  await session.sendCode('+5491100000042', host);
  expect(sdk.verifiers).toHaveLength(2);
  expect(sdk.initializeApp).toHaveBeenCalledOnce();
  await session.dispose();
});
