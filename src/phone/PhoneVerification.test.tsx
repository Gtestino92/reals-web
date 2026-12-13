import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { controllerFixture } from '../chat/fixtures';
import { AccountSection } from '../home/AccountSection';
import { PhoneVerificationFlow } from './flow';
import { PhoneVerification } from './PhoneVerification';
import type { PhoneAuthSession } from './secondaryAuth';

// Fictional fixtures: subscriber numbers never start with 0 and no Firebase test code is used.
const attemptId = '00000000-0000-4000-8000-000000000001';
const unverified = { available: true, verified: false, provider: null, verifiedAt: null, countryCode: null, lastDigits: null, supportedCountries: ['AR'], recentAuthenticationRequired: false, recentAuthenticationMaxAgeSeconds: 300, attemptTtlSeconds: 600 };
const verified = { ...unverified, verified: true, provider: 'FIREBASE', verifiedAt: '2026-12-01T12:00:00Z', countryCode: 'AR', lastDigits: '81', recentAuthenticationRequired: true };
const T0 = Date.parse('2026-12-12T10:00:00Z');
const attempt = (phoneNumber = '+5491100000042', at = T0) => ({ attemptId, phoneNumber, countryCode: 'AR', expiresAt: new Date(at + 600_000).toISOString(), serverTime: new Date(at).toISOString() });
const newStatus = (lastDigits = '42') => ({ ...verified, verifiedAt: new Date(T0 + 60_000).toISOString(), lastDigits });
const failure = (status: number, code: string, retryAfter?: number) => new ApiError(status === 401 || status === 403 ? 'authorization' : 'backend', status, code, {}, retryAfter);
const firebaseError = (code: string) => Object.assign(new Error('firebase'), { code });

interface Deferred<T> { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void }
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
type Handler = (body: unknown, signal: AbortSignal) => unknown;
let controller: ReturnType<typeof controllerFixture>;
let routes: Record<string, Handler[]>;
let calls: { key: string; body: unknown }[];
let sessions: (PhoneAuthSession & { sendCode: ReturnType<typeof vi.fn>; confirmCode: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> })[];
let send: () => Promise<void>, confirm: (code: string) => Promise<string>;
let generation: number, now: number;
const completion = `POST /me/phone-verification/attempts/${attemptId}/completion`;
const factory = vi.fn(() => {
  const session = { sendCode: vi.fn(() => send()), confirmCode: vi.fn((code: string) => confirm(code)), dispose: vi.fn(async () => {}) };
  sessions.push(session);
  return session;
});
function route(key: string, ...handlers: Handler[]) { (routes[key] ??= []).push(...handlers); }
const value = (result: unknown): Handler => () => result;
const reject = (error: unknown): Handler => () => { throw error; };
const pending = (gate: Deferred<unknown>): Handler => () => gate.promise;

beforeEach(() => {
  now = T0; generation = 1;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  controller = controllerFixture();
  routes = {}; calls = []; sessions = [];
  send = async () => {}; confirm = async () => 'secondary-token';
  vi.spyOn(controller, 'sessionGeneration', 'get').mockImplementation(() => generation);
  vi.spyOn(controller, 'hasPasswordProvider', 'get').mockReturnValue(true);
  vi.spyOn(controller, 'primaryAuthentication').mockImplementation(async () => ({ provider: 'password', authTime: now - 60_000 }));
  vi.spyOn(controller, 'reauthenticatePrimary').mockResolvedValue(undefined);
  vi.spyOn(controller, 'request').mockImplementation(async (path, signal, method = 'GET', body) => {
    const key = `${method} ${path}`;
    calls.push({ key, body });
    const handler = routes[key]?.shift();
    if (!handler) throw new Error(`Unexpected ${key}`);
    return handler(body, signal);
  });
});
afterEach(() => { vi.restoreAllMocks(); });

const settle = () => act(async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); });
// Lets the component's one-second advisory clock observe the mocked time.
const tick = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
const count = (key: string) => calls.filter(call => call.key === key).length;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
// The phone modal (role dialog) is the only open dialog unless a test opens the password dialog as well.
const phoneDialog = () => screen.getByRole('dialog', { name: /Verificar número|Cambiar número verificado|Desvincular número/ });
const inDialog = (name: string | RegExp) => within(phoneDialog()).getByRole('button', { name });
async function mount(status: unknown = unverified, active = true) {
  route('GET /me/phone-verification', value(status));
  const onBusyChange = vi.fn();
  const view = render(<PhoneVerification controller={controller} factory={factory} active={active} onBusyChange={onBusyChange}/>);
  await settle();
  return { ...view, onBusyChange, rerenderActive: (next: boolean) => view.rerender(<PhoneVerification controller={controller} factory={factory} active={next} onBusyChange={onBusyChange}/>) };
}
async function enterNumber(area = '11', local = '00000042') {
  fireEvent.change(screen.getByLabelText('Área'), { target: { value: area } });
  fireEvent.change(screen.getByLabelText('Número'), { target: { value: local } });
  fireEvent.click(button('Enviar código'));
  await settle();
}
it.each([
  [['TELEGRAM', 'FIREBASE'], 'Continuar con Telegram', true],
  [['TELEGRAM'], 'Continuar con Telegram', false],
  [['FIREBASE'], 'Enviar código', false],
  [[], '', false],
] as const)('shows only the advertised methods %j', async (availableProviders, primary, selector) => {
  vi.stubEnv('VITE_PHONE_VERIFICATION_ENABLED', 'true');
  vi.stubEnv('VITE_PHONE_TELEGRAM_ENABLED', 'true');
  try {
    await mount({ ...verified, availableProviders, provider: 'TELEGRAM' });
    expect(button('Desvincular número')).toBeEnabled();
    if (!primary) {
      expect(screen.queryByRole('button', { name: 'Cambiar número' })).toBeNull();
      return;
    }
    fireEvent.click(button('Cambiar número'));
    expect(button(primary)).toBeEnabled();
    expect(Boolean(screen.queryByRole('combobox', { name: 'Método de verificación' }))).toBe(selector);
    if (selector) {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'FIREBASE' } });
      expect(button('Enviar código')).toBeEnabled();
    }
  } finally { vi.unstubAllEnvs(); }
});

async function reachCode(status: unknown = unverified, phoneNumber?: string) {
  const view = await mount(status);
  route('POST /me/phone-verification/attempts', value(attempt(phoneNumber)));
  fireEvent.click(button(/^(Verificar|Cambiar) número$/));
  await enterNumber();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  return view;
}
async function typeCode(code = '470213') {
  fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: code } });
  fireEvent.click(button('Verificar código'));
  await settle();
}

// Status and presentation
it.each([true, false, undefined])('advertises the ranking benefit only when offered (%s)', async flag => {
  await mount({ ...unverified, verifiedPhoneRankingBenefitAvailable: flag });
  expect(!!screen.queryByText('Posibilidad de priorizar personas con teléfono verificado.')).toBe(flag === true);
  expect(!!screen.queryByRole('button', { name: 'Beneficios de verificar tu número' })).toBe(flag === true);
});

it('shows an unverified optional status with privacy copy and no removal', async () => {
  await mount();
  expect(screen.getByRole('heading', { name: 'Verificación telefónica' })).toBeInTheDocument();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  expect(screen.getByText(/Es opcional\..*Tu número nunca se muestra a otras personas\..*Firebase, un servicio de Google, procesa el número/)).toBeInTheDocument();
  expect(screen.queryByText(/identidad|edad|contactos/i)).toBeNull();
  expect(button('Verificar número')).toBeEnabled();
  expect(button('Verificar número')).toHaveClass('login-primary');
  expect(screen.queryByRole('button', { name: 'Desvincular número' })).toBeNull();
  expect(calls).toEqual([{ key: 'GET /me/phone-verification', body: undefined }]);
});
it.each([false, true])('keeps benefits informational and verification actions distinct (verified=%s)', async isVerified => {
  const { container } = await mount({ ...(isVerified ? verified : unverified), activeMatchBonusMax: 1 });
  const action = button(isVerified ? 'Cambiar número' : 'Verificar número');
  expect(action).toHaveClass(isVerified ? 'login-outlined' : 'login-primary');
  const trigger = button(isVerified ? 'Beneficios de tu verificación' : 'Beneficios de verificar tu número');
  expect(trigger).toHaveClass('phone-link-button');
  expect(trigger).not.toHaveClass('login-outlined');
  const panel = container.querySelector('.phone-benefits')!;
  expect(trigger.getAttribute('popovertarget')).toBe(panel.id);
  expect(panel).toHaveAttribute('popover', 'auto');
  expect(panel).toHaveTextContent('Hasta un match activo adicional.');
  expect(panel.querySelector('[popovertargetaction="hide"]')).toHaveTextContent('Cerrar');
  expect(calls).toEqual([{ key: 'GET /me/phone-verification', body: undefined }]);
});
it('shows only the masked verified status, country and last digits', async () => {
  const { container } = await mount(verified);
  expect(screen.getByText('Número verificado')).toBeInTheDocument();
  expect(screen.getByText(/Argentina · terminado en 81/)).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/\+54|\d{3,}/);
  expect(button('Cambiar número')).toBeEnabled(); expect(button('Desvincular número')).toBeEnabled();
});
it('hides the entry when the feature is unavailable and nothing is associated', async () => {
  const { container } = await mount({ ...unverified, available: false });
  expect(container).toBeEmptyDOMElement();
});
it('keeps an existing association and its removal while new verification is disabled', async () => {
  await mount({ ...verified, available: false });
  expect(screen.getByText('Número verificado')).toBeInTheDocument();
  expect(screen.getByText('Por ahora no se puede verificar un número nuevo.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cambiar número' })).toBeNull();
  expect(button('Desvincular número')).toBeEnabled();
});
it.each([[reject(new ApiError('network'))], [value({ available: true })]])('reports a failed or malformed first read and recovers on retry', async handler => {
  routes['GET /me/phone-verification'] = [handler];
  render(<PhoneVerification controller={controller} factory={factory} active/>);
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos consultar la verificación telefónica.');
  route('GET /me/phone-verification', value(unverified));
  fireEvent.click(button('Reintentar'));
  await settle();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
});

// Verification flow and Firebase isolation
it('starts the attempt before phone sign-in, passes the backend-normalized number and sends the proof only in the body', async () => {
  const order: string[] = [];
  send = async () => { order.push('signInWithPhoneNumber'); };
  await mount();
  route('POST /me/phone-verification/attempts', body => { order.push('attempt'); expect(body).toEqual({ phoneNumber: '+5491100000042' }); return attempt('+5491100000043'); });
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  expect(order).toEqual(['attempt', 'signInWithPhoneNumber']);
  expect(sessions[0]!.sendCode).toHaveBeenCalledExactlyOnceWith('+5491100000043', expect.any(HTMLElement));
  expect(screen.getByText('+54 9 11 0000-0043')).toBeInTheDocument();
  route(completion, value(newStatus('43')));
  await typeCode();
  expect(sessions[0]!.confirmCode).toHaveBeenCalledExactlyOnceWith('470213');
  expect(calls.at(-1)).toEqual({ key: completion, body: { idToken: 'secondary-token' } });
  expect(screen.getByRole('status')).toHaveTextContent('Verificaste tu número.');
  expect(screen.getByText(/terminado en 43/)).toBeInTheDocument();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
  expect(screen.queryByLabelText('Código de 6 dígitos')).toBeNull();
  expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0);
});
it.each([['011', '00000042', 'sin el 0'], ['11', '1500000042', 'sin el 15'], ['11', '000042', '10 dígitos']])('refuses ambiguous input %s %s locally', async (area, local, message) => {
  await mount();
  fireEvent.click(button('Verificar número'));
  await enterNumber(area, local);
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.getByLabelText('Área')).toHaveAttribute('aria-invalid', 'true');
  expect(count('POST /me/phone-verification/attempts')).toBe(0);
});
it.each([['PHONE_NUMBER_INVALID', 400, 'Revisá el número'], ['PHONE_NUMBER_UNSUPPORTED_COUNTRY', 422, 'no se pueden verificar números de ese país']])('keeps the number form on %s', async (code, status, message) => {
  await mount();
  route('POST /me/phone-verification/attempts', reject(failure(status, code)));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.getByLabelText('Área')).toHaveValue('11');
  expect(factory).not.toHaveBeenCalled();
});
it('recovers from a reCAPTCHA failure on the same attempt with a fresh secondary session and no other backend attempt', async () => {
  send = async () => { throw firebaseError('auth/captcha-check-failed'); };
  await mount();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos completar la verificación de seguridad');
  send = async () => {};
  expect(button(/Enviar código \(1:00/)).toBeDisabled();
  now += 60_000; await tick();
  fireEvent.click(button('Enviar código'));
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
  // The failed session is retired and never reused; the explicit retry uses a fresh one on the same attempt.
  expect(sessions).toHaveLength(2); expect(sessions[0]!.dispose).toHaveBeenCalled();
  expect(sessions[0]!.sendCode).toHaveBeenCalledOnce(); expect(sessions[1]!.sendCode).toHaveBeenCalledOnce();
});
it.each([
  ['auth/quota-exceeded', 'Se alcanzó el límite de envíos del servicio'],
  ["auth/quota-exceeded-for-quota-metric-'send-verification-code'-and-limit-'send-verification-code-per-day'", 'Se alcanzó el límite de envíos del servicio'],
  ['auth/too-many-requests', 'demasiados intentos'],
  ['auth/billing-not-enabled', 'no está disponible en este momento'],
  ['auth/network-request-failed', 'Revisá tu conexión'],
])('explains Firebase %s without raw provider text', async (code, message) => {
  send = async () => { throw firebaseError(code); };
  await mount();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('alert').textContent).not.toMatch(/auth\/|firebase|Telegram/i);
});
it('honors the backend attempt quota Retry-After before another start', async () => {
  await mount();
  route('POST /me/phone-verification/attempts', reject(failure(429, 'PHONE_VERIFICATION_RATE_LIMITED', 7200)));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  expect(screen.getByRole('alert')).toHaveTextContent('Llegaste al límite de intentos de verificación. Podés volver a intentar en aproximadamente 2 horas.');
  expect(button(/Enviar código/)).toBeDisabled();
  fireEvent.submit(screen.getByRole('form', { name: 'Número de celular' }));
  await settle();
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
});
it('lets the user correct an incorrect code without a new attempt or SMS', async () => {
  confirm = async () => { throw firebaseError('auth/invalid-verification-code'); };
  await reachCode();
  await typeCode('000001');
  expect(screen.getByRole('alert')).toHaveTextContent('El código no es correcto.');
  expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue('');
  confirm = async () => 'secondary-token';
  route(completion, value(newStatus()));
  await typeCode('470213');
  expect(screen.getByRole('status')).toHaveTextContent('Verificaste tu número.');
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
  expect(sessions[0]!.sendCode).toHaveBeenCalledOnce();
});
it('resends only by explicit action after the cooldown and never dispatches concurrently', async () => {
  await reachCode();
  expect(button(/Reenviar código \(1:00\)/)).toBeDisabled();
  now += 61_000;
  await tick();
  const gate = deferred<void>();
  send = () => gate.promise;
  const resend = button('Reenviar código');
  fireEvent.click(resend); fireEvent.click(resend);
  await settle();
  expect(sessions[0]!.sendCode).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('status')).toHaveTextContent('Enviando el código');
  gate.resolve();
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  expect(button(/Reenviar código \(1:00\)/)).toBeDisabled();
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
});
it('replaces an expired attempt when the user asks for a new code', async () => {
  await reachCode();
  now += 601_000;
  await tick();
  route('POST /me/phone-verification/attempts', value(attempt('+5491100000042', now)));
  fireEvent.click(screen.getByRole('button', { name: /Reenviar código/ }));
  await settle();
  expect(count('POST /me/phone-verification/attempts')).toBe(2);
  expect(calls.filter(call => call.key === 'POST /me/phone-verification/attempts').at(-1)?.body).toEqual({ phoneNumber: '+5491100000042' });
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
});
it('asks for a new provider sign-in on a stale proof while keeping the attempt', async () => {
  await reachCode();
  route(completion, reject(failure(422, 'PHONE_PROOF_STALE')));
  await typeCode();
  expect(screen.getByRole('alert')).toHaveTextContent('Pedí un código nuevo.');
  expect(sessions[0]!.dispose).toHaveBeenCalled();
  now += 60_000; await tick();
  fireEvent.click(button('Enviar código'));
  await settle();
  expect(sessions).toHaveLength(2);
  expect(sessions[1]!.sendCode).toHaveBeenCalledOnce();
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
});
it('retries a provider failure with the same fresh proof only after the wait and only on request', async () => {
  await reachCode();
  route(completion, reject(failure(503, 'PHONE_VERIFICATION_PROVIDER_UNAVAILABLE', 5)));
  await typeCode();
  expect(screen.getByRole('alert')).toHaveTextContent('El servicio de verificación no respondió.');
  expect(button('Reintentar')).toBeDisabled();
  now += 6_000;
  route(completion, value(newStatus()));
  await tick();
  fireEvent.click(button('Reintentar'));
  await settle();
  expect(calls.filter(call => call.key === completion).map(call => call.body)).toEqual([{ idToken: 'secondary-token' }, { idToken: 'secondary-token' }]);
  expect(screen.getByRole('status')).toHaveTextContent('Verificaste tu número.');
  expect(sessions[0]!.confirmCode).toHaveBeenCalledOnce();
});
it('reports a conflicting number generically, keeps no proof and refreshes status', async () => {
  await reachCode();
  route(completion, reject(failure(409, 'PHONE_NUMBER_ALREADY_ASSOCIATED')));
  route('GET /me/phone-verification', value(unverified));
  await typeCode();
  expect(screen.getByRole('alert')).toHaveTextContent('Este número no se puede usar con esta cuenta.');
  expect(screen.getByRole('alert').textContent).not.toMatch(/otra cuenta|usuario/);
  expect(sessions[0]!.dispose).toHaveBeenCalled();
  expect(count('GET /me/phone-verification')).toBe(2);
  expect(button('Verificar número')).toBeEnabled();
});
it('prevents duplicate number and code submissions', async () => {
  const start = deferred<unknown>(), gate = deferred<string>();
  await mount();
  route('POST /me/phone-verification/attempts', pending(start));
  fireEvent.click(button('Verificar número'));
  fireEvent.change(screen.getByLabelText('Área'), { target: { value: '11' } });
  fireEvent.change(screen.getByLabelText('Número'), { target: { value: '00000042' } });
  const form = screen.getByRole('form', { name: 'Número de celular' });
  fireEvent.submit(form); fireEvent.submit(form);
  await settle();
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
  start.resolve(attempt());
  await settle();
  confirm = () => gate.promise;
  fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '470213' } });
  const code = screen.getByRole('form', { name: 'Código de verificación' });
  fireEvent.submit(code); fireEvent.submit(code);
  await settle();
  expect(sessions[0]!.confirmCode).toHaveBeenCalledOnce();
  route(completion, value(newStatus()));
  gate.resolve('secondary-token');
  await settle();
  expect(count(completion)).toBe(1);
});
it('reconciles a lost completion acknowledgement from authoritative status without claiming exact success', async () => {
  await reachCode();
  route(completion, reject(new ApiError('network')));
  await typeCode();
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos confirmar la verificación.');
  now += 4_000;
  await tick();
  route(completion, reject(failure(409, 'PHONE_VERIFICATION_ATTEMPT_STALE')));
  route('GET /me/phone-verification', value(newStatus('42')));
  fireEvent.click(button('Reintentar'));
  await settle();
  const notice = screen.getByRole('status');
  expect(notice).toHaveTextContent('No pudimos confirmar la respuesta. Tu cuenta muestra un número verificado terminado en 42, igual que el que estabas verificando.');
  expect(notice).not.toHaveTextContent('Verificaste');
});
it('reads authoritative status when an uncertain completion is cancelled, without resubmitting', async () => {
  await reachCode();
  route(completion, reject(new ApiError('network')));
  await typeCode();
  route('GET /me/phone-verification', value(newStatus('42')));
  fireEvent.click(button('Cancelar'));
  await settle();
  expect(count(completion)).toBe(1);
  expect(count('GET /me/phone-verification')).toBe(2);
  expect(screen.getByText(/terminado en 42/)).toBeInTheDocument();
  expect(screen.queryByText(/Verificaste/)).toBeNull();
});
it('keeps an attempt-specific proof expiry separate from the attempt expiry', async () => {
  await reachCode();
  route(completion, reject(new ApiError('backend', 503, 'PHONE_VERIFICATION_PROVIDER_UNAVAILABLE')));
  await typeCode();
  now += 280_000; // proof retention passed, attempt still open
  await tick();
  fireEvent.click(screen.getByRole('button', { name: /Reintentar|Continuar/ }));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('Pasó demasiado tiempo desde que confirmaste el código. Pedí uno nuevo.');
  expect(count(completion)).toBe(1);
  expect(button('Enviar código')).toBeEnabled();
});

// Replacement, reauthentication and removal
it('replaces without a prompt when primary authentication is recent', async () => {
  await reachCode(verified);
  expect(controller.reauthenticatePrimary).not.toHaveBeenCalled();
  route(completion, value(newStatus('42')));
  await typeCode();
  expect(screen.getByRole('status')).toHaveTextContent('Cambiaste tu número verificado.');
  expect(screen.getByText(/terminado en 42/)).toBeInTheDocument();
});
it('asks for the Reals password before starting a replacement and never retains it', async () => {
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'password', authTime: now - 600_000 }));
  await mount(verified);
  fireEvent.click(button('Cambiar número'));
  await enterNumber();
  expect(count('POST /me/phone-verification/attempts')).toBe(0);
  const field = screen.getByLabelText('Contraseña de Reals');
  expect(field).toHaveAttribute('autocomplete', 'current-password');
  fireEvent.change(field, { target: { value: 'fixture-secret' } });
  vi.mocked(controller.reauthenticatePrimary).mockRejectedValueOnce(firebaseError('auth/wrong-password'));
  fireEvent.click(button('Confirmar'));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('La contraseña no es correcta.');
  expect(screen.getByLabelText('Contraseña de Reals')).toHaveValue('');
  expect(screen.getByText('Número verificado')).toBeInTheDocument();
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'password', authTime: now }));
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.change(screen.getByLabelText('Contraseña de Reals'), { target: { value: 'fixture-secret' } });
  fireEvent.click(button('Confirmar'));
  await settle();
  expect(controller.reauthenticatePrimary).toHaveBeenLastCalledWith({ method: 'password', password: 'fixture-secret' });
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  expect(document.body.innerHTML).not.toContain('fixture-secret');
});
it('opens Google reauthentication synchronously from the click and keeps the association when cancelled', async () => {
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'google.com', authTime: now - 600_000 }));
  vi.mocked(controller.reauthenticatePrimary).mockRejectedValueOnce(firebaseError('auth/popup-closed-by-user'));
  await mount(verified);
  fireEvent.click(button('Desvincular número'));
  fireEvent.click(inDialog('Desvincular número'));
  await settle();
  fireEvent.click(button('Continuar con Google'));
  expect(controller.reauthenticatePrimary).toHaveBeenCalledExactlyOnceWith({ method: 'google' });
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('Cancelaste la confirmación con Google.');
  fireEvent.click(button('Cancelar'));
  await settle();
  expect(count('DELETE /me/phone-verification')).toBe(0);
  expect(screen.getByText('Número verificado')).toBeInTheDocument();
});
it('removes after Google reauthentication and shows the authoritative unverified status', async () => {
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'google.com', authTime: now - 600_000 }));
  await mount(verified);
  route('DELETE /me/phone-verification', value(undefined));
  route('GET /me/phone-verification', value(unverified));
  fireEvent.click(button('Desvincular número'));
  fireEvent.click(inDialog('Desvincular número'));
  await settle();
  fireEvent.click(button('Continuar con Google'));
  await settle();
  expect(count('DELETE /me/phone-verification')).toBe(1);
  expect(screen.getByRole('status')).toHaveTextContent('Desvinculaste tu número.');
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
});
it('keeps the association when removal fails', async () => {
  await mount(verified);
  route('DELETE /me/phone-verification', reject(failure(409, 'USER_NOT_ACTIVE')));
  fireEvent.click(button('Desvincular número'));
  fireEvent.click(inDialog('Desvincular número'));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos desvincular el número.');
  expect(screen.getByText('Número verificado')).toBeInTheDocument();
});
it('reauthenticates once when completion requires it and retries with the same proof', async () => {
  await reachCode(verified);
  route(completion, reject(failure(403, 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED')), value(newStatus('42')));
  await typeCode();
  expect(screen.getByText('Para terminar de cambiar tu número verificado, confirmá que sos vos.')).toBeInTheDocument();
  expect(screen.getByText('Número verificado')).toBeInTheDocument();
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Contraseña de Reals'), { target: { value: 'fixture-secret' } });
  fireEvent.click(button('Confirmar'));
  await settle();
  expect(calls.filter(call => call.key === completion).map(call => call.body)).toEqual([{ idToken: 'secondary-token' }, { idToken: 'secondary-token' }]);
  expect(screen.getByRole('status')).toHaveTextContent('Cambiaste tu número verificado.');
  expect(sessions[0]!.confirmCode).toHaveBeenCalledOnce();
});
it('does not loop when completion still requires recent authentication after reauthenticating', async () => {
  await reachCode(verified);
  route(completion, reject(failure(403, 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED')), reject(failure(403, 'PHONE_VERIFICATION_RECENT_AUTHENTICATION_REQUIRED')));
  await typeCode();
  fireEvent.change(screen.getByLabelText('Contraseña de Reals'), { target: { value: 'fixture-secret' } });
  fireEvent.click(button('Confirmar'));
  await settle();
  expect(count(completion)).toBe(2);
  expect(screen.getByRole('alert')).toHaveTextContent('Tu número verificado no cambió.');
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
  expect(controller.reauthenticatePrimary).toHaveBeenCalledOnce();
});
it('keeps the previous association visible after a failed replacement', async () => {
  await reachCode(verified);
  route(completion, reject(failure(422, 'PHONE_PROOF_IDENTITY_REJECTED')));
  await typeCode();
  expect(screen.getByRole('alert')).toHaveTextContent('No podemos verificar este número');
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
});

// Lifecycle and ordering
it('cancels locally, disposes the secondary session and ignores a late code result', async () => {
  const gate = deferred<void>();
  send = () => gate.promise;
  await mount();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  fireEvent.click(button('Cancelar'));
  await settle();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
  gate.resolve();
  await settle();
  expect(screen.queryByLabelText('Código de 6 dígitos')).toBeNull();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  expect(calls.map(call => call.key)).toEqual(['GET /me/phone-verification', 'POST /me/phone-verification/attempts']);
});
it('keeps the code entry across background/resume without sending SMS or reading status', async () => {
  await reachCode();
  fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '4702' } });
  const heading = screen.getByRole('heading', { name: 'Verificación telefónica' });
  const before = calls.length;
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(calls.length).toBe(before);
  expect(sessions[0]!.sendCode).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue('4702');
  expect(screen.getByRole('heading', { name: 'Verificación telefónica' })).toBe(heading);
});
it('revalidates silently on resume while idle and ignores an out-of-order older read', async () => {
  const older = deferred<unknown>();
  await mount(verified);
  const heading = screen.getByRole('heading', { name: 'Verificación telefónica' });
  route('GET /me/phone-verification', pending(older), value(unverified));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(screen.queryByText('Consultando la verificación telefónica…')).toBeNull();
  fireEvent.click(button('Desvincular número'));
  route('DELETE /me/phone-verification', value(undefined));
  fireEvent.click(inDialog('Desvincular número'));
  await settle();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  older.resolve(verified); // a read that started before the removal
  await settle();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Verificación telefónica' })).toBe(heading);
});
it('ends the operation on leaving Account and ignores its late completion after a later removal', async () => {
  const late = deferred<unknown>();
  const view = await reachCode(verified);
  route(completion, pending(late));
  await typeCode();
  expect(view.onBusyChange).toHaveBeenLastCalledWith(true);
  view.rerenderActive(false);
  await settle();
  expect(view.onBusyChange).toHaveBeenLastCalledWith(false);
  route('GET /me/phone-verification', value(verified));
  view.rerenderActive(true);
  await settle();
  route('DELETE /me/phone-verification', value(undefined));
  route('GET /me/phone-verification', value(unverified));
  fireEvent.click(button('Desvincular número'));
  fireEvent.click(inDialog('Desvincular número'));
  await settle();
  late.resolve(newStatus('42'));
  await settle();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  expect(screen.queryByText(/terminado en 42/)).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Desvinculaste tu número.');
  expect(screen.queryByText(/Cambiaste|Verificaste/)).toBeNull();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
});
it('invalidates pending work on identity replacement and disposes on unmount', async () => {
  const late = deferred<void>();
  send = () => late.promise;
  const view = await mount();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  generation = 2;
  late.resolve();
  await settle();
  expect(screen.queryByLabelText('Código de 6 dígitos')).toBeNull();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
  view.unmount();
  expect(sessions.every(session => session.dispose.mock.calls.length > 0)).toBe(true);
});
it('disposes an awaiting-code session on unmount without any backend transition', async () => {
  const view = await reachCode();
  const before = calls.length;
  view.unmount();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
  expect(calls.length).toBe(before);
});

// Account integration
it('appears in Account only when the build provides the factory and is read only while Account is shown', async () => {
  const view = render(<AccountSection controller={controller} disabled={false} onBack={() => {}} phoneActive/>);
  expect(screen.queryByRole('heading', { name: 'Verificación telefónica' })).toBeNull();
  view.unmount();
  vi.spyOn(controller, 'phoneVerification', 'get').mockReturnValue(factory);
  const hidden = render(<AccountSection controller={controller} disabled={false} onBack={() => {}}/>);
  await settle();
  expect(calls).toEqual([]);
  hidden.unmount();
  route('GET /me/phone-verification', value(unverified));
  render(<AccountSection controller={controller} disabled={false} onBack={() => {}} phoneActive/>);
  await settle();
  expect(screen.getByRole('heading', { name: 'Verificación telefónica' })).toBeInTheDocument();
  expect(button('Cerrar sesión')).toBeEnabled();
});
it('locks Account navigation while the modal is open and disables Volver a Inicio only during its backend writes', async () => {
  const start = deferred<unknown>(), lock = vi.fn();
  vi.spyOn(controller, 'phoneVerification', 'get').mockReturnValue(factory);
  route('GET /me/phone-verification', value(unverified));
  render(<AccountSection controller={controller} disabled={false} onBack={() => {}} onNavigationBlockedChange={lock} phoneActive/>);
  await settle();
  expect(lock).toHaveBeenLastCalledWith(false);
  route('POST /me/phone-verification/attempts', pending(start));
  fireEvent.click(button('Verificar número'));
  expect(lock).toHaveBeenLastCalledWith(true);
  await enterNumber();
  expect(lock).toHaveBeenLastCalledWith(true);
  expect(button('Volver a Inicio')).toBeDisabled();
  expect(button('Notificaciones')).toBeEnabled();
  start.resolve(attempt());
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  expect(lock).toHaveBeenLastCalledWith(true);
  expect(button('Volver a Inicio')).toBeEnabled();
  fireEvent.click(inDialog('Cancelar'));
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(lock).toHaveBeenLastCalledWith(false);
});

// Transient input (R1)
const entries = () => ({ area: (screen.getByLabelText('Área') as HTMLInputElement).value, local: (screen.getByLabelText('Número') as HTMLInputElement).value });
const typeNumber = (area = '11', local = '00000042') => {
  fireEvent.change(screen.getByLabelText('Área'), { target: { value: area } });
  fireEvent.change(screen.getByLabelText('Número'), { target: { value: local } });
};
it('clears typed entries when Account becomes inactive, while the Account DOM stays mounted', async () => {
  vi.spyOn(controller, 'phoneVerification', 'get').mockReturnValue(factory);
  route('GET /me/phone-verification', value(unverified), value(unverified));
  const account = (active: boolean) => <AccountSection controller={controller} disabled={false} onBack={() => {}} phoneActive={active}/>;
  const view = render(account(true));
  await settle();
  fireEvent.click(button('Verificar número'));
  typeNumber();
  view.rerender(account(false));
  await settle();
  expect(screen.getByRole('heading', { name: 'Verificación telefónica' })).toBeInTheDocument();
  expect(screen.queryByDisplayValue('00000042')).toBeNull();
  view.rerender(account(true));
  await settle();
  fireEvent.click(button('Verificar número'));
  expect(entries()).toEqual({ area: '', local: '' });
});
it('clears entries on cancellation, after code entry and in a password prompt', async () => {
  await mount(verified);
  fireEvent.click(button('Cambiar número'));
  typeNumber();
  fireEvent.click(button('Cancelar'));
  fireEvent.click(button('Cambiar número'));
  expect(entries()).toEqual({ area: '', local: '' });
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'password', authTime: now - 900_000 }));
  typeNumber();
  fireEvent.click(button('Enviar código'));
  await settle();
  fireEvent.change(screen.getByLabelText('Contraseña de Reals'), { target: { value: 'fixture-secret' } });
  fireEvent.click(button('Cancelar'));
  expect(screen.queryByDisplayValue('fixture-secret')).toBeNull();
  fireEvent.click(button('Cambiar número'));
  expect(entries()).toEqual({ area: '', local: '' });
});
it('clears entries after success and a subsequent verification starts empty and completes', async () => {
  await reachCode();
  route(completion, value(newStatus('42')), value(newStatus('43')));
  await typeCode();
  expect(screen.getByRole('status')).toHaveTextContent('Verificaste tu número.');
  fireEvent.click(button('Cambiar número'));
  expect(entries()).toEqual({ area: '', local: '' });
  route('POST /me/phone-verification/attempts', value(attempt('+5491100000043')));
  expect(button(/Enviar código .*1:00/)).toBeDisabled();
  now += 60_000; await tick();
  await enterNumber('11', '00000043');
  expect(calls.filter(call => call.key === 'POST /me/phone-verification/attempts').map(call => call.body)).toEqual([{ phoneNumber: '+5491100000042' }, { phoneNumber: '+5491100000043' }]);
  expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue('');
  await typeCode();
  expect(screen.getByText(/terminado en 43/)).toBeInTheDocument();
  expect(sessions).toHaveLength(2);
});
it('clears entries after a terminal completion failure', async () => {
  await reachCode();
  route(completion, reject(failure(409, 'PHONE_NUMBER_ALREADY_ASSOCIATED')));
  route('GET /me/phone-verification', value(unverified));
  await typeCode();
  expect(screen.getByRole('alert')).toHaveTextContent('Este número no se puede usar con esta cuenta.');
  fireEvent.click(button('Verificar número'));
  expect(entries()).toEqual({ area: '', local: '' });
});
it('keeps entries through a recoverable error, a number correction and a hidden tab', async () => {
  await mount();
  fireEvent.click(button('Verificar número'));
  route('POST /me/phone-verification/attempts', reject(failure(422, 'PHONE_NUMBER_INVALID')), value(attempt()));
  await enterNumber();
  expect(screen.getByRole('alert')).toHaveTextContent('Revisá el número');
  expect(entries()).toEqual({ area: '11', local: '00000042' });
  fireEvent.click(button('Enviar código'));
  await settle();
  fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '4702' } });
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue('4702');
  expect(screen.queryByRole('button', { name: 'Editar número' })).toBeNull();
});
it('clears entries and restarts ownership for the new identity when the session generation changes', async () => {
  await mount();
  fireEvent.click(button('Verificar número'));
  typeNumber();
  route('GET /me/phone-verification', value(unverified));
  generation = 2;
  act(() => controller.installProfile(controller.snapshot.profile));
  await settle();
  expect(screen.queryByLabelText('Área')).toBeNull();
  expect(count('GET /me/phone-verification')).toBe(2);
  fireEvent.click(button('Verificar número'));
  expect(entries()).toEqual({ area: '', local: '' });
});

// Account mutual exclusion (R3)
function account(props: Partial<{ onNavigationBlockedChange: (blocked: boolean) => void }> = {}) {
  vi.spyOn(controller, 'phoneVerification', 'get').mockReturnValue(factory);
  return render(<AccountSection controller={controller} disabled={false} onBack={() => {}} phoneActive {...props}/>);
}
const pendingPassword = () => { const gate = deferred<void>(); vi.spyOn(controller, 'changePassword').mockImplementation(() => gate.promise); return gate; };
function changePassword() {
  fireEvent.click(button('Cambiar contraseña de Reals'));
  const dialog = within(screen.getByRole('dialog', { name: 'Cambiar contraseña de Reals' }));
  fireEvent.change(dialog.getByLabelText('Contraseña actual'), { target: { value: 'fixture-current' } });
  fireEvent.change(dialog.getByLabelText('Nueva contraseña'), { target: { value: 'fixture-next' } });
  fireEvent.change(dialog.getByLabelText('Repetir nueva contraseña'), { target: { value: 'fixture-next' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Guardar contraseña' }));
}
it('keeps password change and deletion available during number and code entry, and excludes them only during phone writes', async () => {
  route('GET /me/phone-verification', value(unverified));
  account();
  await settle();
  fireEvent.click(button('Verificar número'));
  expect(button('Cambiar contraseña de Reals')).toBeEnabled(); expect(button('Eliminar cuenta')).toBeEnabled();
  const start = deferred<unknown>();
  route('POST /me/phone-verification/attempts', pending(start));
  await enterNumber();
  expect(button('Cambiar contraseña de Reals')).toBeDisabled(); expect(button('Eliminar cuenta')).toBeDisabled();
  expect(button('Notificaciones')).toBeEnabled(); expect(button('Cerrar sesión')).toBeEnabled();
  start.resolve(attempt());
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  expect(button('Cambiar contraseña de Reals')).toBeEnabled(); expect(button('Eliminar cuenta')).toBeEnabled();
});
it('refuses a password change submitted while a phone completion is pending', async () => {
  route('GET /me/phone-verification', value(unverified));
  account();
  await settle();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  const proof = deferred<string>(), done = deferred<unknown>();
  confirm = () => proof.promise;
  route(completion, pending(done));
  await typeCode();
  const password = pendingPassword();
  fireEvent.click(button('Cambiar contraseña de Reals'));
  proof.resolve('secondary-token');
  await settle();
  changePassword();
  await settle();
  expect(controller.changePassword).not.toHaveBeenCalled();
  expect(within(screen.getByRole('dialog', { name: 'Cambiar contraseña de Reals' })).getByRole('alert')).toHaveTextContent('Esperá a que termine la verificación telefónica');
  done.resolve(newStatus('42'));
  await settle();
  changePassword();
  await settle();
  expect(controller.changePassword).toHaveBeenCalledOnce();
  password.resolve();
  await settle();
});
it('holds a confirmed proof while a password change is pending and completes it on explicit retry', async () => {
  route('GET /me/phone-verification', value(unverified));
  account();
  await settle();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  const proof = deferred<string>();
  confirm = () => proof.promise;
  await typeCode();
  const password = pendingPassword();
  changePassword();
  await settle();
  proof.resolve('secondary-token');
  await settle();
  expect(count(completion)).toBe(0);
  expect(screen.getByText('Esperá a que termine la otra operación de tu cuenta e intentá de nuevo.')).toBeInTheDocument();
  expect(button('Reintentar')).toBeDisabled();
  password.resolve();
  await settle();
  route(completion, value(newStatus('42')));
  fireEvent.click(button('Reintentar'));
  await settle();
  expect(calls.filter(call => call.key === completion).map(call => call.body)).toEqual([{ idToken: 'secondary-token' }]);
  expect(screen.getByText('Verificaste tu número.')).toBeInTheDocument();
  expect(screen.getByText('Contraseña actualizada.')).toBeInTheDocument();
});
it('does not start phone reauthentication or removal while an account deletion is pending or uncertain', async () => {
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'password', authTime: now - 900_000 }));
  route('GET /me/phone-verification', value(verified));
  account();
  await settle();
  fireEvent.click(button('Desvincular número'));
  fireEvent.click(inDialog('Desvincular número'));
  await settle();
  fireEvent.change(screen.getByLabelText('Contraseña de Reals'), { target: { value: 'fixture-secret' } });
  const deletion = deferred<unknown>();
  route('DELETE /me', pending(deletion));
  fireEvent.click(button('Eliminar cuenta'));
  fireEvent.click(button('Programar eliminación'));
  await settle();
  expect(button('Confirmar')).toBeDisabled();
  fireEvent.submit(screen.getByRole('form', { name: 'Confirmar contraseña' }));
  await settle();
  expect(controller.reauthenticatePrimary).not.toHaveBeenCalled();
  deletion.reject(new ApiError('network'));
  await settle();
  expect(button('Consultar estado de la cuenta')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Contraseña de Reals'), { target: { value: 'fixture-secret' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Confirmar contraseña' }));
  await settle();
  expect(controller.reauthenticatePrimary).not.toHaveBeenCalled();
  expect(screen.getByText('Esperá a que termine la otra operación de tu cuenta e intentá de nuevo.')).toBeInTheDocument();
  expect(count('DELETE /me/phone-verification')).toBe(0);
});
it('drops the previous identity status while the new identity status is pending', async () => {
  await mount(verified);
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
  const next = deferred<unknown>();
  route('GET /me/phone-verification', pending(next));
  generation = 2;
  act(() => controller.installProfile(controller.snapshot.profile));
  await settle();
  expect(screen.queryByText(/terminado en 81/)).toBeNull();
  expect(screen.queryByRole('button', { name: /Cambiar número|Desvincular número|Verificar número/ })).toBeNull();
  expect(screen.queryByText('Consultando la verificación telefónica…')).toBeNull();
  next.resolve(unverified);
  await settle();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  expect(button('Verificar número')).toBeEnabled();
});
it('keeps the same identity status visible during silent revalidation after leaving and returning to Account', async () => {
  const { rerenderActive } = await mount(verified);
  rerenderActive(false);
  const next = deferred<unknown>();
  route('GET /me/phone-verification', pending(next));
  rerenderActive(true);
  await settle();
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
  expect(screen.queryByText('Consultando la verificación telefónica…')).toBeNull();
  next.resolve(verified);
  await settle();
});

// PHONE-UX: Account skeleton, single modal, code slots and waiting states
it('shows a localized skeleton only while the first status is pending, without actions', async () => {
  const first = deferred<unknown>();
  route('GET /me/phone-verification', pending(first));
  vi.spyOn(controller, 'phoneVerification', 'get').mockReturnValue(factory);
  const page = (phonePage: boolean) => <AccountSection controller={controller} disabled={false} phoneActive phonePage={phonePage} onPhonePage={() => {}}/>;
  const { rerender } = render(page(false));
  await settle();
  expect(screen.getByRole('status')).toHaveTextContent('Cargando Cuenta…');
  expect(screen.queryByRole('button', { name: 'Eliminar cuenta' })).toBeNull();
  expect(screen.queryByText('Consultando la verificación telefónica…')).toBeNull();
  first.resolve(verified);
  await settle();
  expect(button('Eliminar cuenta')).toBeVisible();
  expect(screen.queryByText(/terminado en 81/)).toBeNull();
  expect(button(/Verificación telefónica.*Verificado/)).toBeVisible();
  rerender(page(true));
  expect(screen.getByText(/terminado en 81/)).toBeVisible();
  rerender(page(false));
  expect(button(/Verificación telefónica.*Verificado/)).toHaveFocus();
  expect(count('GET /me/phone-verification')).toBe(1);
});
it('keeps the summary without a skeleton during silent revalidation on tab return', async () => {
  const { container } = await mount(verified);
  const next = deferred<unknown>();
  route('GET /me/phone-verification', pending(next));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(container.querySelector('.account-phone-skeleton')).toBeNull();
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
  next.resolve(verified);
  await settle();
});
it('ignores the previous identity first read when the identity changes while it is loading', async () => {
  const old = deferred<unknown>(), fresh = deferred<unknown>();
  route('GET /me/phone-verification', pending(old), pending(fresh));
  render(<PhoneVerification controller={controller} factory={factory} active/>);
  await settle();
  generation = 2;
  act(() => controller.installProfile(controller.snapshot.profile));
  await settle();
  old.resolve(verified);
  await settle();
  expect(screen.queryByText(/terminado en 81/)).toBeNull();
  expect(screen.queryByText('Consultando la verificación telefónica…')).toBeNull();
  fresh.resolve(unverified);
  await settle();
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
});
it('opens one labelled modal, makes the application inert and restores focus when Escape cancels', async () => {
  const { container } = await mount();
  const opener = button('Verificar número');
  opener.focus();
  fireEvent.click(opener);
  const dialog = phoneDialog();
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(container.contains(dialog)).toBe(false);
  expect(container).toHaveAttribute('inert');
  expect(screen.getByLabelText('Área')).toHaveFocus();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  // The summary keeps the authoritative association while the modal is open.
  expect(screen.getByText('Número sin verificar')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByLabelText('Área'), { key: 'Escape' });
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(container).not.toHaveAttribute('inert');
  expect(opener).toHaveFocus();
  expect(calls).toHaveLength(1);
});
it('dismisses on browser Back only when cancellation is safe and never pretends a pending write was cancelled', async () => {
  await mount();
  fireEvent.click(button('Verificar número'));
  window.dispatchEvent(new PopStateEvent('popstate'));
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  const start = deferred<unknown>();
  route('POST /me/phone-verification/attempts', pending(start));
  fireEvent.click(button('Verificar número'));
  await enterNumber();
  window.dispatchEvent(new PopStateEvent('popstate'));
  fireEvent.keyDown(phoneDialog(), { key: 'Escape' });
  await settle();
  expect(phoneDialog()).toBeInTheDocument();
  expect(inDialog('Cancelar')).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Preparando la verificación…');
  start.resolve(attempt());
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
});
it('keeps one modal and one reCAPTCHA host from number entry to the acknowledged outcome', async () => {
  await reachCode();
  const dialog = phoneDialog();
  const host = sessions[0]!.sendCode.mock.calls[0]![1] as HTMLElement;
  expect(dialog.contains(host)).toBe(true);
  now += 61_000;
  await tick();
  fireEvent.click(button('Reenviar código'));
  await settle();
  expect(sessions[0]!.sendCode.mock.calls[1]![1]).toBe(host);
  route(completion, value(newStatus('42')));
  await typeCode();
  expect(phoneDialog()).toBe(dialog);
  expect(within(dialog).getByRole('status')).toHaveTextContent('Verificaste tu número.');
  expect(inDialog('Listo')).toHaveFocus();
  expect(screen.getByText(/terminado en 42/)).toBeInTheDocument();
  fireEvent.click(inDialog('Listo'));
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Verificaste tu número.')).toBeNull();
});
it('presents six slots over one code input, keeps leading zeros and pasted codes, and never confirms automatically', async () => {
  await reachCode();
  const input = screen.getByLabelText('Código de 6 dígitos');
  expect(input).toHaveAttribute('autocomplete', 'one-time-code');
  expect(input).toHaveAttribute('inputmode', 'numeric');
  expect(phoneDialog().querySelectorAll('.phone-otp-slots span')).toHaveLength(6);
  fireEvent.change(input, { target: { value: '012345' } });
  await settle();
  expect(input).toHaveValue('012345');
  expect([...phoneDialog().querySelectorAll('.phone-otp-slots span')].map(slot => slot.textContent)).toEqual(['0', '1', '2', '3', '4', '5']);
  fireEvent.paste(input, { clipboardData: { getData: () => '0 9 8-7 6 5' } });
  await settle();
  expect(input).toHaveValue('098765');
  expect(sessions[0]!.confirmCode).not.toHaveBeenCalled();
  route(completion, value(newStatus()));
  fireEvent.click(inDialog('Verificar código'));
  await settle();
  expect(sessions[0]!.confirmCode).toHaveBeenCalledExactlyOnceWith('098765');
});
it('keeps the code step and a stable pending primary action while confirming, and ignores repeated clicks', async () => {
  const gate = deferred<string>();
  await reachCode();
  confirm = () => gate.promise;
  fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '470213' } });
  const primary = inDialog('Verificar código');
  fireEvent.click(primary); fireEvent.click(primary);
  await settle();
  expect(sessions[0]!.confirmCode).toHaveBeenCalledOnce();
  expect(primary).toHaveTextContent('Verificando…');
  expect(primary).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Verificando el código…');
  const submit = deferred<unknown>();
  route(completion, pending(submit));
  gate.resolve('secondary-token');
  await settle();
  expect(inDialog('Confirmando…')).toBe(primary);
  fireEvent.click(primary);
  await settle();
  expect(count(completion)).toBe(1);
  expect(screen.getByRole('status')).toHaveTextContent('Confirmando la verificación…');
  submit.resolve(newStatus());
  await settle();
});
it('shows a terminal failure as the outcome and keeps the previous association in Account', async () => {
  await reachCode(verified);
  route(completion, reject(failure(422, 'PHONE_PROOF_IDENTITY_REJECTED')));
  await typeCode();
  expect(within(phoneDialog()).getByRole('alert')).toHaveTextContent('No podemos verificar este número');
  fireEvent.click(inDialog('Listo'));
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
});
it('never asks a Google-only account for a Reals password', async () => {
  vi.spyOn(controller, 'hasPasswordProvider', 'get').mockReturnValue(false);
  vi.mocked(controller.primaryAuthentication).mockImplementation(async () => ({ provider: 'google.com', authTime: now - 600_000 }));
  await mount(verified);
  fireEvent.click(button('Cambiar número'));
  await enterNumber();
  expect(phoneDialog()).toHaveAccessibleName('Cambiar número verificado');
  expect(screen.queryByLabelText('Contraseña de Reals')).toBeNull();
  route('POST /me/phone-verification/attempts', value(attempt()));
  fireEvent.click(inDialog('Continuar con Google'));
  expect(controller.reauthenticatePrimary).toHaveBeenCalledExactlyOnceWith({ method: 'google' });
  await settle();
  expect(screen.getByLabelText('Código de 6 dígitos')).toBeInTheDocument();
});
it('removes the modal and the inert state when unmounted mid-operation', async () => {
  const view = await reachCode();
  expect(view.container).toHaveAttribute('inert');
  view.unmount();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.querySelector('[inert]')).toBeNull();
  expect(sessions[0]!.dispose).toHaveBeenCalled();
});
it('closes the modal when Account is left and does not reopen an old outcome on return', async () => {
  const view = await reachCode();
  route(completion, value(newStatus('42')));
  await typeCode();
  expect(inDialog('Listo')).toBeInTheDocument();
  view.rerenderActive(false);
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  route('GET /me/phone-verification', value(newStatus('42')));
  view.rerenderActive(true);
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText(/terminado en 42/)).toBeInTheDocument();
});
it('keeps the same modal and entries across a hidden tab during number entry', async () => {
  await mount();
  fireEvent.click(button('Verificar número'));
  const dialog = phoneDialog();
  typeNumber();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  expect(phoneDialog()).toBe(dialog);
  expect(entries()).toEqual({ area: '11', local: '00000042' });
  expect(calls).toHaveLength(1);
});

it('keeps the association and skips the provider when start rejects the current number', async () => {
  await mount(verified);
  route('POST /me/phone-verification/attempts', reject(failure(409, 'PHONE_NUMBER_ALREADY_VERIFIED')));
  fireEvent.click(button('Cambiar número'));
  await enterNumber();
  expect(screen.getByRole('alert')).toHaveTextContent('Este número ya está verificado en tu cuenta.');
  expect(screen.getByLabelText('Número')).toHaveAttribute('aria-invalid', 'true');
  expect(sessions).toHaveLength(0);
  fireEvent.click(button('Cancelar'));
  expect(screen.getByText(/terminado en 81/)).toBeInTheDocument();
});

it('retains the dispatch deadline through failure, cancellation and Account navigation until identity changes', async () => {
  const view = await reachCode();
  now += 60_000; await tick();
  send = async () => { throw firebaseError('auth/network-request-failed'); };
  fireEvent.click(button('Reenviar código')); await settle();
  expect(screen.queryByRole('button', { name: 'Editar número' })).toBeNull();
  expect(button(/Enviar código .*1:00/)).toBeDisabled();
  fireEvent.click(button('Cancelar'));
  view.rerenderActive(false);
  route('GET /me/phone-verification', value(unverified));
  view.rerenderActive(true); await settle();
  fireEvent.click(button('Verificar número'));
  fireEvent.submit(screen.getByRole('form', { name: 'Número de celular' }));
  expect(button(/Enviar código .*1:00/)).toBeDisabled();
  expect(count('POST /me/phone-verification/attempts')).toBe(1);
  route('GET /me/phone-verification', value(unverified));
  generation++;
  act(() => controller.installProfile(controller.snapshot.profile)); await settle();
  fireEvent.click(button('Verificar número'));
  expect(button('Enviar código')).toBeEnabled();
});

it('dismisses an unacknowledged idle result when identity changes', async () => {
  const view = await reachCode();
  route(completion, value(newStatus()));
  await typeCode();
  expect(inDialog('Listo')).toHaveFocus();
  route('GET /me/phone-verification', value(unverified));
  generation++;
  act(() => controller.installProfile(controller.snapshot.profile)); await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(view.container).not.toHaveAttribute('inert');
});

it('guards edits and duplicate dispatch directly in the flow, including a rejected resend', async () => {
  route('GET /me/phone-verification', value(unverified));
  route('POST /me/phone-verification/attempts', value(attempt()));
  const flow = new PhoneVerificationFlow(controller, factory, () => document.body);
  const detach = flow.attach();
  await settle();
  flow.begin();
  const gate = deferred<void>();
  send = () => gate.promise;
  flow.submitNumber('+5491100000042');
  await settle();
  flow.edit();
  expect(flow.snapshot.stage).toBe('sending');
  gate.resolve(); await settle();
  flow.edit(); flow.sendCode();
  expect(flow.snapshot.stage).toBe('code');
  expect(sessions[0]!.sendCode).toHaveBeenCalledOnce();
  now += 60_000;
  send = async () => { throw firebaseError('auth/network-request-failed'); };
  flow.sendCode(); await settle();
  flow.edit(); flow.sendCode();
  expect(flow.snapshot.stage).toBe('send');
  expect(sessions[0]!.sendCode).toHaveBeenCalledTimes(2);
  detach();
});

it.each([
  [unverified, true, 0], [unverified, false, 1], [verified, true, 1], [verified, false, 0],
] as const)('shows independently enabled benefits in Cuenta', async (status, publicBadgeEnabled, activeMatchBonusMax) => {
  await mount({ ...status, publicBadgeEnabled, activeMatchBonusMax });
  expect(!!screen.queryByText('Distintivo de teléfono verificado en tu perfil.')).toBe(publicBadgeEnabled);
  expect(!!screen.queryByText(/Hasta un match activo adicional.*límite de confiabilidad/)).toBe(activeMatchBonusMax === 1);
  fireEvent.click(button(status.verified ? 'Cambiar número' : 'Verificar número'));
  expect(within(phoneDialog()).getByText(/Tu número nunca se muestra/).textContent?.includes('pueden ver que lo verificaste')).toBe(publicBadgeEnabled);
});

it('settles Account on status failure and retries locally without hiding Account actions', async () => {
  const retry = deferred<unknown>();
  vi.spyOn(controller, 'phoneVerification', 'get').mockReturnValue(factory);
  route('GET /me/phone-verification', async () => { throw new ApiError('network'); }, pending(retry));
  render(<AccountSection controller={controller} disabled={false} phoneActive onPhonePage={() => {}}/>);
  await settle();
  expect(button('Eliminar cuenta')).toBeEnabled();
  fireEvent.click(button('Reintentar'));
  expect(screen.queryByText('Cargando Cuenta…')).toBeNull();
  retry.resolve({ ...unverified, available:false });
  await settle();
  expect(screen.queryByRole('button', {name:/Verificación telefónica/})).toBeNull();
  expect(button('Eliminar cuenta')).toBeEnabled();
});
