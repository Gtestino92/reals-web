import { AttestationDiagnostic } from './auth/attestation';
import { withEmptyLegalCatalog } from './test/emptyLegalCatalog';
import { confirmSignOut } from './test/signOut';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { OperationalApp as App } from './App';
import { ApiClient, ApiError } from './auth/api';
import type { AuthService, Identity } from './auth/firebase';
import { configureFirebase, localVerificationEnabled } from './auth/firebase';
import { SessionController } from './auth/session';
import { useStartupDestination } from './SessionLoading';
// Stage B tests isolate authentication; Stage C exercises the real surface separately.
vi.mock('./onboarding/Onboarding', () => ({ Onboarding: ({ controller }: { controller: SessionController }) => {
  useStartupDestination(true);
  return <p>{controller.snapshot.profile ? `Perfil existente: ${controller.snapshot.profile.status}` : 'Sin perfil: falta completar el registro.'}</p>;
} }));
let observer: (user: Identity | null) => void;
let user: Identity;
let auth: AuthService;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
const json = (body: unknown, status = 200) => new Response(status === 202 || status === 204 ? null : JSON.stringify(body), { status });
const sample = { account: { id: 'u', status: 'ACTIVE' }, profile: null, legalStatus: { requirementsSatisfied: true, documents: [] }, currentDocuments: { documents: [] } };
const ready = () => fetcher.mockResolvedValueOnce(json(sample));
const limited = (retry: string | null, code = 'ACCOUNT_PROVISIONING_LIMIT_EXCEEDED') => new Response(JSON.stringify({ code, error: 'Too Many Requests', message: 'private diagnostic, never display' }), { status: 429, headers: retry === null ? {} : { 'Retry-After': retry } });
function mount(strict = false, local = false) {
  const app = <App firebase={{ service: auth, localVerification: local }} api={new ApiClient(withEmptyLegalCatalog(fetcher))} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
}
function login() { act(() => observer(null)); }
function credentials() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' test@example.com ' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
}
it.each(['password', 'google', 'registration'])('keeps branded progress through %s authentication and a slow backend bootstrap', async provider => {
  let finish!: (response: Response) => void;
  fetcher.mockImplementation(path => path === '/api/me/bootstrap' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(json({ code: 'PROFILE_NOT_FOUND' }, 404)));
  mount(true); login(); credentials();
  if (provider === 'registration') fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: provider === 'google' ? 'Continuar con Google' : provider === 'registration' ? 'Crear cuenta' : 'Ingresar' }));
  await waitFor(() => expect(finish).toBeDefined());
  expect(screen.queryByLabelText('Email')).toBeNull();
  expect(screen.queryByRole('form')).toBeNull(); expect(screen.getByRole('status')).toHaveTextContent('Preparando Reals…');
  expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  expect(screen.queryByText('Sin perfil: falta completar el registro.')).toBeNull();
  await act(async () => finish(json(sample)));
  await screen.findByText('Sin perfil: falta completar el registro.');
});

it('restores an existing session without rendering an intermediate login form', async () => {
  let finish!: (response: Response) => void;
  fetcher.mockImplementation(path => path === '/api/me/bootstrap' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(json({ code: 'PROFILE_NOT_FOUND' }, 404)));
  mount(true);
  expect(screen.getByRole('status')).toHaveTextContent('Preparando Reals…');
  expect(screen.queryByRole('form')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Reals' })).toBeVisible();
  act(() => observer(user)); await waitFor(() => expect(finish).toBeDefined());
  expect(screen.queryByLabelText('Email')).toBeNull(); expect(screen.queryByRole('form')).toBeNull();
  await act(async () => finish(json(sample)));
  await screen.findByText('Sin perfil: falta completar el registro.');
  expect(screen.queryByLabelText('Email')).toBeNull();
});

it('shows interactive login immediately when Firebase confirms no existing session', () => {
  mount(true); expect(screen.queryByRole('form')).toBeNull();
  login();
  expect(screen.getByLabelText('Email')).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
  expect(screen.queryByText('Preparando tu sesión de forma segura…')).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it('enters a production session with an empty legal catalog and no publication origin', async () => {
  const api = 'https://api.reals.ar';
  vi.stubEnv('VITE_REALS_ENVIRONMENT', 'prod');
  vi.stubEnv('VITE_API_BASE_URL', api);
  vi.stubEnv('VITE_LEGAL_DOCUMENT_ORIGIN', '');
  vi.stubEnv('VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION', 'false');
  vi.stubEnv('VITE_FIREBASE_APP_CHECK_DEBUG', 'false');
  try {
    ready();
    const legal = withEmptyLegalCatalog(() => { throw Error('Unexpected request'); });
    fetcher.mockImplementation((input, options) => {
      const url = new URL(String(input));
      expect(url.origin).toBe(api);
      return legal(url.pathname, options);
    });
    mount();
    act(() => observer(user));
    expect(await screen.findByText('Sin perfil: falta completar el registro.')).toBeVisible();
  } finally {
    vi.unstubAllEnvs();
  }
});

it('keeps the restored-session shell until bootstrap resolves and shows an actionable failure', async () => {
  let fail!: (reason: Error) => void;
  fetcher.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
  mount(true);
  const loading = screen.getByRole('status');
  expect(loading).toHaveTextContent('Preparando Reals…');
  expect(screen.queryByRole('form')).toBeNull();
  act(() => observer(user)); await waitFor(() => expect(fail).toBeDefined());
  expect(screen.queryByRole('form')).toBeNull();
  expect(screen.getByRole('status')).toBe(loading);
  expect(screen.queryByText('Sin perfil: falta completar el registro.')).toBeNull();
  await act(async () => fail(new TypeError('offline')));
  expect(screen.getByRole('alert')).toBeVisible(); expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled();
});
beforeEach(() => {
  user = { uid: 'f', emailVerified: false, getIdToken: vi.fn().mockResolvedValue('test-token'), reload: vi.fn().mockResolvedValue(undefined) };
  auth = { observe: vi.fn(next => { observer = next; return vi.fn(); }), signIn: vi.fn().mockResolvedValue(user), signUp: vi.fn().mockResolvedValue(user), google: vi.fn().mockResolvedValue(user), verify: vi.fn().mockResolvedValue(undefined), signOut: vi.fn().mockResolvedValue(undefined) };
  fetcher = vi.fn<typeof fetch>();
});
it('missing configuration is actionable and never starts auth', () => {
  const config = configureFirebase({ DEV: true, MODE: 'test', PROD: false, BASE_URL: '/', SSR: false });
  render(<App firebase={config} />);
  expect(screen.getByRole('alert')).toHaveTextContent('.env.local'); expect(auth.observe).not.toHaveBeenCalled();
});
it('local flag requires dev, opt in and loopback', () => {
  const env = { DEV: true, PROD: false, MODE: 'test', BASE_URL: '/', SSR: false };
  const optedIn = { ...env, VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION: 'true' };
  expect(localVerificationEnabled(optedIn, '127.0.0.1')).toBe(true);
  expect(localVerificationEnabled({ ...optedIn, DEV: false, PROD: true }, '127.0.0.1')).toBe(false);
  expect(localVerificationEnabled(optedIn, 'example.com')).toBe(false);
  expect(localVerificationEnabled(env, 'localhost')).toBe(false);
});
it('validates empty credentials without invoking Firebase', () => {
  mount(); login(); fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Ingresá email y contraseña'); expect(auth.signIn).not.toHaveBeenCalled();
});
it('signs in, suppresses duplicate submits and auth-observer bootstrap overlap', async () => {
  ready(); mount(); login(); credentials();
  vi.mocked(auth.signIn).mockImplementation(async () => { observer(user); return user; });
  const form = screen.getByRole('form');
  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  fireEvent.submit(form);
  expect(screen.queryByRole('form')).toBeNull();
  await screen.findByText('Sin perfil: falta completar el registro.');
  expect(auth.signIn).toHaveBeenCalledExactlyOnceWith('test@example.com', 'password', false); expect(fetcher).toHaveBeenCalledTimes(1);
});
it('maps sign-in failure with safe Spanish message', async () => {
  vi.mocked(auth.signIn).mockRejectedValue({ code: 'auth/invalid-credential', message: 'secret' });
  mount(); login(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Revisá el email y la contraseña');
  expect(screen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
});
it('registration sends verification email when local helper disabled', async () => {
  ready(); mount(); login(); credentials(); fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' })); fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  await screen.findByText('Te enviamos un email para verificar tu cuenta.'); expect(auth.verify).toHaveBeenCalledWith(user);
});
it('retries a failed bootstrap without repeating the initial verification send', async () => {
  vi.mocked(auth.verify).mockRejectedValue({ code: 'auth/network-request-failed' });
  fetcher.mockRejectedValueOnce(new TypeError('backend offline'));
  ready(); mount(true); login(); credentials(); fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' })); fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  await screen.findByRole('alert');
  expect(auth.signOut).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })); await screen.findByText('Sin perfil: falta completar el registro.');
  await act(async () => observer(user));
  expect(auth.verify).toHaveBeenCalledOnce();
  expect(screen.queryByText('Te enviamos un email para verificar tu cuenta.')).toBeNull();
});

it('discards a late signup verification result when the identity changes', async () => {
  let finish!: () => void;
  vi.mocked(auth.verify).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  ready(); mount(true); login(); credentials();
  fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  await waitFor(() => expect(finish).toBeDefined());
  await act(async () => observer({ ...user, uid: 'replacement' }));
  await screen.findByText('Sin perfil: falta completar el registro.');
  await act(async () => finish());
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(auth.verify).toHaveBeenCalledOnce();
  expect(screen.queryByText('Te enviamos un email para verificar tu cuenta.')).toBeNull();
});
it('local registration skips standard email and completes helper refresh', async () => {
  ready(); fetcher.mockResolvedValueOnce(json(null, 204));
  vi.mocked(user.reload).mockImplementation(async () => { Object.defineProperty(user, 'emailVerified', { value: true, configurable: true }); });
  mount(false, true); login(); credentials(); fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' })); fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  await screen.findByText('Sin perfil: falta completar el registro.'); expect(auth.verify).not.toHaveBeenCalled(); expect(user.getIdToken).toHaveBeenCalledWith(true);
});
it('opens Google directly on click and completes bootstrap', async () => {
  ready(); mount(); login(); fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  expect(auth.google).toHaveBeenCalledOnce(); await screen.findByText('Sin perfil: falta completar el registro.');
});
it.each(['auth/popup-closed-by-user', 'auth/popup-blocked', 'auth/unauthorized-domain', 'auth/account-exists-with-different-credential', 'auth/operation-not-allowed'])('handles Google %s and releases loading', async code => {
  vi.mocked(auth.google).mockRejectedValue({ code }); mount(); login(); fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeEnabled(); expect(fetcher).not.toHaveBeenCalled();
});
it('restores existing session exactly once under StrictMode', async () => {
  ready(); vi.mocked(auth.observe).mockImplementation(next => { observer = next; next(user); return vi.fn(); });
  mount(true); await screen.findByText('Sin perfil: falta completar el registro.'); expect(fetcher).toHaveBeenCalledTimes(1);
});
it('sign out cancels pending fetch and rejects its late response', async () => {
  let resolve: (value: Response) => void = () => {};
  fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const controller = new SessionController(auth, new ApiClient(fetcher), false), dispose = controller.subscribe(() => {});
  try {
  observer(user); await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  const signal = fetcher.mock.calls[0]?.[1]?.signal;
  controller.signOut(); await waitFor(() => expect(controller.getSnapshot().phase).toBe('login'));
  expect(signal?.aborted).toBe(true); await act(async () => resolve(json({ id: 'u', status: 'ACTIVE' })));
  expect(controller.getSnapshot().phase).toBe('login'); expect(fetcher).toHaveBeenCalledOnce();
  } finally { dispose(); }
});
it('transient backend failure preserves Firebase and retry recovers existing profile', async () => {
  fetcher.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(json({ ...sample, profile: { id: 'p', userId: 'u', status: 'ACTIVE', countryCode: 'AR' } }));
  mount(); act(() => observer(user)); const alert = await screen.findByRole('alert'); expect(auth.signOut).not.toHaveBeenCalled();
  const panel = alert.closest('.session-recovery-panel');
  expect(panel).toContainElement(screen.getByRole('button', { name: 'Reintentar' }));
  expect(panel).toContainElement(screen.getByRole('button', { name: 'Cerrar sesión' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })); await screen.findByRole('heading', { name: 'Inicio' });
});
it('keeps a restored identity on App Check failure and retries bootstrap after attestation recovers', async () => {
  const appCheck = vi.fn().mockRejectedValueOnce(new ApiError('backend', 503, 'APP_CHECK_VERIFICATION_UNAVAILABLE'))
    .mockResolvedValue('synthetic-attestation');
  ready();
  const api = new ApiClient(withEmptyLegalCatalog(fetcher)).withAppCheck(appCheck);
  render(<App firebase={{ service: auth, localVerification: false }} api={api} />);
  act(() => observer(user));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo verificar App Check');
  expect(fetcher).not.toHaveBeenCalled();
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Email')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByText('Sin perfil: falta completar el registro.');
  expect(fetcher.mock.calls[0]?.[1]?.headers).toHaveProperty('X-Firebase-AppCheck', 'synthetic-attestation');
});
it.each([null, '120', 'malformed'])('restores Firebase under StrictMode and keeps provisioning quota recoverable (%s)', async retry => {
  fetcher.mockResolvedValueOnce(json({ code: 'USER_NOT_FOUND' }, 404)).mockResolvedValueOnce(limited(retry));
  vi.mocked(auth.observe).mockImplementation(next => { observer = next; next(user); return vi.fn(); });
  mount(true); const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Los nuevos registros desde esta conexión están temporalmente limitados.');
  if (retry === '120') expect(alert).toHaveTextContent('aproximadamente 2 minutos'); else expect(alert).not.toHaveTextContent('aproximadamente');
  expect(alert).not.toHaveTextContent('private diagnostic'); expect(auth.signOut).not.toHaveBeenCalled();
  expect(screen.queryByText('Sin perfil: falta completar el registro.')).toBeNull(); expect(screen.queryByRole('heading', { name: 'Inicio' })).toBeNull();
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(['/api/me/bootstrap', '/api/me/provision']);
  act(() => { observer(user); observer(user); }); expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled(); expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeEnabled();
  if (retry === null) { confirmSignOut(); await screen.findByRole('button', { name: 'Ingresar' }); expect(auth.signOut).toHaveBeenCalledOnce(); }
});
it('retains a newly registered Firebase identity when backend provisioning is rate limited', async () => {
  fetcher.mockResolvedValueOnce(json({ code: 'USER_NOT_FOUND' }, 404)).mockResolvedValueOnce(limited('3600'));
  mount(); login(); credentials(); fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' })); fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  const alert = await screen.findByRole('alert'); expect(alert).toHaveTextContent('aproximadamente 1 hora');
  expect(auth.signUp).toHaveBeenCalledOnce(); expect(auth.verify).toHaveBeenCalledWith(user); expect(auth.signOut).not.toHaveBeenCalled();
  expect(screen.queryByText('Sin perfil: falta completar el registro.')).toBeNull(); expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled();
});
it('manually retries provisioning with the same identity and never polls the quota', async () => {
  fetcher.mockResolvedValueOnce(json({ code: 'USER_NOT_FOUND' }, 404)).mockResolvedValueOnce(limited('60'));
  mount(); act(() => observer(user)); await screen.findByRole('alert');
  vi.useFakeTimers();
  try { await act(async () => { await vi.advanceTimersByTimeAsync(86400000); }); expect(fetcher).toHaveBeenCalledTimes(2); expect(vi.getTimerCount()).toBe(0); }
  finally { vi.useRealTimers(); }
  fetcher.mockResolvedValueOnce(json({ code: 'USER_NOT_FOUND' }, 404)).mockResolvedValueOnce(json(sample.account, 201)).mockResolvedValueOnce(json(sample));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })); await screen.findByText('Sin perfil: falta completar el registro.');
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(['/api/me/bootstrap', '/api/me/provision', '/api/me/bootstrap', '/api/me/provision', '/api/me/bootstrap']);
  expect(auth.signOut).not.toHaveBeenCalled(); expect(auth.signIn).not.toHaveBeenCalled(); expect(user.getIdToken).not.toHaveBeenCalledWith(true);
});
it('keeps the backend snapshot empty and recoverable on provisioning 429 despite the ACCOUNT_ prefix', async () => {
  fetcher.mockResolvedValueOnce(json({ code: 'USER_NOT_FOUND' }, 404)).mockResolvedValueOnce(limited('604800'));
  const controller = new SessionController(auth, new ApiClient(fetcher), false), dispose = controller.subscribe(() => {});
  try {
    act(() => observer(user)); await waitFor(() => expect(controller.getSnapshot().phase).toBe('recoverable'));
    expect(controller.getSnapshot()).toMatchObject({ account: null, profile: null, operation: null, resetAt: null });
    expect(controller.getSnapshot().error?.message).toContain('aproximadamente 7 días'); expect(auth.signOut).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { dispose(); }
});
it('forwards the captured contact revision on the authenticated additive request and rejects redirects', async () => {
  ready();
  const controller = new SessionController(auth, new ApiClient(fetcher).withAppCheck(async () => 'fixture-check'), false);
  const dispose = controller.subscribe(() => {});
  try {
    observer(user);
    await waitFor(() => expect(controller.getSnapshot().phase).toBe('ready'));
    const revision = crypto.randomUUID(), body = { numbers: ['+12025550100'] };
    fetcher.mockRejectedValueOnce(new TypeError('Redirect rejected'));
    await expect(controller.request('/me/shared-contacts/selection/additions', controller.sessionSignal, 'PUT', body, undefined, revision))
      .rejects.toMatchObject({ kind: 'network' });
    expect(fetcher.mock.calls.at(-1)).toEqual(['/api/me/shared-contacts/selection/additions', expect.objectContaining({
      method: 'PUT', body: JSON.stringify(body), redirect: 'error', cache: 'no-store',
      headers: expect.objectContaining({ 'X-Contact-Revision': revision, 'X-Firebase-AppCheck': 'fixture-check', Authorization: expect.stringMatching(/^Bearer /) }),
    })]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { dispose(); }
});
it.each(['RATE_LIMIT_EXCEEDED', 'ACCOUNT_PROVISIONING_LIMIT_EXCEEDED'])('ready-session 429 %s never invalidates auth or retries bootstrap', async code => {
  ready(); const controller = new SessionController(auth, new ApiClient(fetcher), false), dispose = controller.subscribe(() => {});
  try {
    act(() => observer(user)); await waitFor(() => expect(controller.getSnapshot().phase).toBe('ready'));
    const before = controller.getSnapshot(), retry = vi.spyOn(controller, 'retry');
    fetcher.mockResolvedValueOnce(limited('60', code));
    await expect(controller.request('/me/provision', new AbortController().signal, 'POST')).rejects.toMatchObject({ status: 429, code, retryAfterSeconds: 60 });
    expect(controller.getSnapshot()).toBe(before); expect(retry).not.toHaveBeenCalled(); expect(auth.signOut).not.toHaveBeenCalled(); expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { dispose(); }
});
it.each(['signout', 'replacement'])('rejects a late provisioning quota response after %s', async scenario => {
  let resolve!: (value: Response) => void;
  fetcher.mockResolvedValueOnce(json({ code: 'USER_NOT_FOUND' }, 404)).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const controller = new SessionController(auth, new ApiClient(fetcher), false), dispose = controller.subscribe(() => {});
  try {
  observer(user); await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  const signal = fetcher.mock.calls[1]?.[1]?.signal;
  if (scenario === 'signout') { controller.signOut(); await waitFor(() => expect(controller.getSnapshot().phase).toBe('login')); }
  else { ready(); observer({ ...user, uid: 'replacement' }); await waitFor(() => expect(controller.getSnapshot().phase).toBe('ready')); }
  await act(async () => resolve(limited('120'))); expect(signal?.aborted).toBe(true); expect(controller.getSnapshot().error).toBeNull();
  expect(auth.signOut).toHaveBeenCalledTimes(scenario === 'signout' ? 1 : 0);
  } finally { dispose(); }
});
it('Retry dispatches another backend request using receiver-sensitive default fetch', async () => {
  fetcher.mockRejectedValueOnce(new TypeError('Connection failed'));
  ready();
  const nativeFetch = vi.fn(function (this: unknown, ...args: Parameters<typeof fetch>) {
    if (this !== globalThis) throw new TypeError('Illegal invocation');
    return withEmptyLegalCatalog(fetcher)(...args);
  });
  vi.stubGlobal('fetch', nativeFetch);
  try {
    render(<App firebase={{ service: auth, localVerification: false }} />);
    act(() => observer(user));
    await screen.findByRole('alert');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('Sin perfil: falta completar el registro.');
    expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/me/bootstrap', '/api/me/bootstrap']);
  } finally {
    vi.unstubAllGlobals();
  }
});
it.each(['AUTH_METHOD_NOT_ALLOWED', 'EMAIL_ALREADY_LINKED_TO_DIFFERENT_FIREBASE_USER', 'INVALID_TOKEN'])('terminal %s clears Firebase and returns login', async code => {
  fetcher.mockImplementation(async () => json({ code }, 401)); mount(); act(() => observer(user));
  await screen.findByRole('button', { name: 'Ingresar' }); expect(auth.signOut).toHaveBeenCalledOnce(); expect(screen.getByRole('alert')).toBeVisible();
});
it.each(['ACCOUNT_PENDING_DELETION', 'ACCOUNT_TEMPORARILY_BANNED', 'ACCOUNT_PERMANENTLY_BANNED'])('restricted %s never renders ready', async code => {
  fetcher.mockResolvedValueOnce(json({ code }, 403)); mount(); act(() => observer(user)); if (code === 'ACCOUNT_TEMPORARILY_BANNED') await screen.findByRole('heading', { name: 'Cuenta suspendida temporalmente' }); else await screen.findByRole('alert');
  expect(screen.queryByText('Firebase autenticado. Sesión del backend lista.')).not.toBeInTheDocument(); expect(fetcher).toHaveBeenCalledTimes(code === 'ACCOUNT_PERMANENTLY_BANNED' ? 2 : 1);
});
it('password reset validates, sends unauthenticated trimmed email and applies cooldown only on 202', async () => {
  fetcher.mockResolvedValueOnce(json(null, 202)); mount(); login(); fireEvent.click(screen.getByRole('button', { name: 'Olvidé mi contraseña' }));
  expect(fetcher).not.toHaveBeenCalled(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Olvidé mi contraseña' }));
  await screen.findByText('Si el email está registrado, te enviamos instrucciones para recuperar el acceso.');
  expect(fetcher).toHaveBeenCalledWith('/api/auth/password-reset', expect.objectContaining({ body: JSON.stringify({ email: 'test@example.com' }), headers: { 'Content-Type': 'application/json' } }));
  expect(screen.getByRole('button', { name: /Reenviar en/ })).toBeDisabled();
});
it('failed reset does not claim delivery or start cooldown', async () => {
  fetcher.mockRejectedValueOnce(new Error()); mount(); login(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Olvidé mi contraseña' }));
  await screen.findByRole('alert'); expect(screen.queryByText(/Si el email está registrado/)).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Olvidé mi contraseña' })).toBeEnabled();
});
it.each([null, '90', 'malformed', '9999999999999999999999'])('password-reset 429 stays neutral without starting success cooldown (%s)', async retry => {
  fetcher.mockResolvedValueOnce(limited(retry, 'RATE_LIMIT_EXCEEDED')); mount(); login(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Olvidé mi contraseña' }));
  const alert = await screen.findByRole('alert'); expect(alert).toHaveTextContent('Por ahora no se puede solicitar otra recuperación de acceso.');
  if (retry === '90') expect(alert).toHaveTextContent('aproximadamente 2 minutos'); else expect(alert).not.toHaveTextContent('aproximadamente');
  expect(alert).not.toHaveTextContent('private diagnostic'); expect(screen.queryByText(/Si el email está registrado/)).toBeNull(); expect(screen.queryByRole('button', { name: /Reenviar en/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Olvidé mi contraseña' })).toBeEnabled(); expect(fetcher).toHaveBeenCalledOnce(); expect(auth.signOut).not.toHaveBeenCalled(); expect(user.getIdToken).not.toHaveBeenCalled();
});
it('an explicit recovery request after a 429 still accepts generic 202 and the normal cooldown', async () => {
  fetcher.mockResolvedValueOnce(limited('60', 'RATE_LIMIT_EXCEEDED')).mockResolvedValueOnce(json(null, 202));
  mount(); login(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Olvidé mi contraseña' })); await screen.findByRole('alert'); expect(fetcher).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Olvidé mi contraseña' })); await screen.findByText('Si el email está registrado, te enviamos instrucciones para recuperar el acceso.');
  expect(screen.getByRole('button', { name: /Reenviar en/ })).toBeDisabled(); expect(fetcher).toHaveBeenCalledTimes(2);
});
it('identity replacement aborts previous bootstrap and installs only the new session', async () => {
  let resolve: (value: Response) => void = () => {};
  fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done; })); ready();
  mount(); act(() => observer(user)); await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  const other = { ...user, uid: 'other' }; act(() => observer(other)); await screen.findByText('Sin perfil: falta completar el registro.');
  await act(async () => resolve(json({ id: 'previous', status: 'ACTIVE' })));
  expect(fetcher).toHaveBeenCalledTimes(2); expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
});
it('external signout during sign-in invalidates late completion', async () => {
  let resolve: (value: Identity) => void = () => {};
  vi.mocked(auth.signIn).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  mount(); login(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  act(() => observer(null)); await act(async () => resolve(user));
  expect(screen.getByRole('button', { name: 'Ingresar' })).toBeVisible(); expect(fetcher).not.toHaveBeenCalled();
});
it('registration failure belongs to signup and releases controls', async () => {
  vi.mocked(auth.signUp).mockRejectedValueOnce({ code: 'auth/email-already-in-use' });
  mount(); login(); credentials(); fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' })); fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una cuenta'); expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled();
});
it('signout failure removes ready state and allows another signout attempt', async () => {
  ready(); vi.mocked(auth.signOut).mockRejectedValueOnce(new Error()).mockResolvedValue(undefined);
  mount(); act(() => observer(user)); await screen.findByText('Sin perfil: falta completar el registro.'); confirmSignOut();
  await screen.findByRole('alert'); confirmSignOut(); await screen.findByRole('button', { name: 'Ingresar' }); expect(auth.signOut).toHaveBeenCalledTimes(2);
});
it('StrictMode missing-user restoration provisions once even with repeated observer events', async () => {
  fetcher.mockResolvedValueOnce(json({ code: 'ACCESS_DENIED' }, 403)).mockResolvedValueOnce(json(sample.account)).mockResolvedValueOnce(json(sample));
  vi.mocked(auth.observe).mockImplementation(next => { observer = next; next(user); return vi.fn(); });
  mount(true); act(() => { observer(user); observer(user); });
  await screen.findByText('Sin perfil: falta completar el registro.'); expect(fetcher.mock.calls.filter(call => call[0] === '/api/me/provision')).toHaveLength(1);
});
it('blocks repeated Google attempts while popup is pending', async () => {
  vi.mocked(auth.google).mockImplementation(() => new Promise(() => {})); mount(); login();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  expect(screen.queryByRole('button', { name: 'Continuar con Google' })).toBeNull();
  expect(auth.google).toHaveBeenCalledOnce();
});
it('unmount aborts in-flight HTTP and late completion cannot start another request', async () => {
  let resolve: (value: Response) => void = () => {};
  fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const mounted = render(<App firebase={{ service: auth, localVerification: false }} api={new ApiClient(withEmptyLegalCatalog(fetcher))} />);
  act(() => observer(user)); await waitFor(() => expect(fetcher).toHaveBeenCalledOnce()); mounted.unmount();
  expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => resolve(json({ id: 'u', status: 'ACTIVE' }))); expect(fetcher).toHaveBeenCalledOnce();
});

it.each([false, true])('passes checkbox preference through App/controller to both email operations (%s)', async keepSignedIn => {
  ready(); mount(); login(); credentials();
  expect(screen.getByRole('checkbox', { name: 'Mantener sesión iniciada' })).not.toBeChecked();
  if (keepSignedIn) fireEvent.click(screen.getByRole('checkbox'));
  vi.mocked(auth.signIn).mockRejectedValueOnce({ code: 'auth/invalid-credential' });
  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' })); await screen.findByRole('alert');
  expect(auth.signIn).toHaveBeenCalledExactlyOnceWith('test@example.com', 'password', keepSignedIn);
  fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  await screen.findByText('Sin perfil: falta completar el registro.');
  expect(auth.signUp).toHaveBeenCalledExactlyOnceWith('test@example.com', 'password', keepSignedIn);
});
it('persistence failure uses safe authentication error and allows retry without bootstrap', async () => {
  vi.mocked(auth.signIn).mockRejectedValueOnce({ code: 'auth/persistence-unavailable', message: 'private diagnostic' });
  mount(); login(); credentials(); fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
  const error = await screen.findByRole('alert');
  expect(error).toHaveTextContent('No pudimos configurar la duración de la sesión');
  expect(error).not.toHaveTextContent('private diagnostic'); expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
});

it('restores signup mode and drafts when a pending Google popup is cancelled', async () => {
  let cancel!: (reason: unknown) => void;
  vi.mocked(auth.google).mockImplementationOnce(() => new Promise((_resolve, reject) => { cancel = reject; }));
  mount(); login(); credentials();
  fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }));
  expect(screen.getByRole('status')).toHaveTextContent('Preparando Reals…');
  await act(async () => cancel({ code: 'auth/popup-closed-by-user' }));
  expect(screen.getByRole('radio', { name: 'Crear cuenta' })).toBeChecked();
  expect(screen.getByLabelText('Password')).toHaveValue('password');
  expect(screen.getByRole('alert')).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(['signIn', 'signUp', 'google'] as const)('offers slow-start sign-out only after %s settles', async operation => {
  mount(true); login(); credentials();
  if (operation === 'signUp') fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' }));
  let authenticate!: (identity: Identity) => void;
  vi.mocked(auth[operation]).mockImplementationOnce(() => new Promise(done => { authenticate = done; }));
  let completeRead!: (response: Response) => void;
  fetcher.mockImplementationOnce(() => new Promise(done => { completeRead = done; }));
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole('button', { name: {signIn:'Ingresar', signUp:'Crear cuenta', google:'Continuar con Google'}[operation] }));
    await act(async () => vi.advanceTimersByTimeAsync(31000));
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
    // Firebase can notify before its credential promise settles.
    await act(async () => observer(user));
    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
    await act(async () => authenticate(user));
    expect(completeRead).toBeDefined();
    const slow = screen.getByText('La preparación está tardando más de lo habitual.').closest('.session-slow-recovery');
    expect(slow).toContainElement(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    confirmSignOut();
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeEnabled();
    credentials(); ready();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Ingresar' })));
    expect(screen.getByText('Sin perfil: falta completar el registro.')).toBeVisible();
    await act(async () => completeRead(json({ id: 'obsolete', status: 'ACTIVE' })));
    expect(screen.getByText('Sin perfil: falta completar el registro.')).toBeVisible();
    expect(auth.signOut).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});
it('accepts a cached token during exchange throttle after a bounded manual check', async () => {
  vi.useFakeTimers();
  try {
    const deadline = Date.now() + 30_000;
    const failure = new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, new AttestationDiagnostic('throttled', 'appCheck/throttled', 403, deadline));
    const tokens = vi.fn().mockRejectedValueOnce(failure).mockRejectedValueOnce(failure).mockResolvedValue('synthetic');
    ready();
    render(<App firebase={{ service: auth, localVerification: false }} api={new ApiClient(withEmptyLegalCatalog(fetcher)).withAppCheck(tokens)} />);
    await act(async () => observer(user));
    const retry = screen.getByRole('button', { name: 'Reintentar' });
    expect(retry).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Firebase pausó');
    await act(async () => vi.advanceTimersByTime(1000));
    fireEvent.click(retry);
    expect(retry).toBeDisabled();
    expect(tokens).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTime(1));
    expect(retry).toBeEnabled();
    expect(fetcher).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(retry));
    expect(fetcher).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(1001));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })));
    expect(screen.queryByText(/Firebase pausó/)).toBeNull();
    expect(screen.getByText('Sin perfil: falta completar el registro.')).toBeVisible();
    expect(auth.signOut).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
it('keeps reset manual during and after an App Check rejection', async () => {
  vi.useFakeTimers();
  try {
    const diagnostic = new AttestationDiagnostic('rejected', 'appCheck/initial-throttle', 403, Date.now() + 86_400_000);
    const tokens = vi.fn().mockRejectedValueOnce(new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, diagnostic)).mockResolvedValue('synthetic');
    render(<App firebase={{ service: auth, localVerification: false }} api={new ApiClient(fetcher).withAppCheck(tokens)} />);
    login(); credentials();
    const reset = screen.getByRole('button', { name: 'Olvidé mi contraseña' });
    await act(async () => fireEvent.click(reset));
    expect(reset).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Firebase rechazó');
    expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeEnabled();
    await act(async () => vi.advanceTimersByTime(1001));
    expect(reset).toBeEnabled();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(json(null, 202));
    await act(async () => { fireEvent.click(reset); fireEvent.click(reset); });
    expect(fetcher).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});
it('discards a late attestation recovery failure after the identity signs out', async () => {
  let reject!: (reason: unknown) => void;
  const tokens = vi.fn().mockRejectedValueOnce(new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE'))
    .mockImplementationOnce(() => new Promise<string>((_, fail) => { reject = fail; }));
  render(<App firebase={{ service: auth, localVerification: false }} api={new ApiClient(fetcher).withAppCheck(tokens)} />);
  await act(async () => observer(user));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })));
  await act(async () => observer(null));
  await act(async () => reject(new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined,
    new AttestationDiagnostic('throttled', 'appCheck/throttled', 403, Date.now() + 86_400_000))));
  expect(screen.getByLabelText('Email')).toBeEnabled();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
