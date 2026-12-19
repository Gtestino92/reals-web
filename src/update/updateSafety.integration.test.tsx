import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OperationalApp } from '../App';
import { ApiClient } from '../auth/api';
import type { AuthService, Identity } from '../auth/firebase';
import { emptyHome } from '../home/fixtures';
import { withEmptyLegalCatalog } from '../test/emptyLegalCatalog';
import { bootstrapSample, snapshotSample } from '../test/startupSamples';
import { reloadSafe, UpdateCoordinator, UPDATE_ATTEMPT_KEY, UPDATE_SAFETY_TICK_MS } from './updateCoordinator';
import { UpdateNotice, UpdateProvider } from './UpdateProvider';

// The coordinator is inert here (no running identity): these tests exercise only the surface claims
// and the document veto that a pending update consults immediately before reloading.
let coordinator: UpdateCoordinator, home: ReturnType<typeof emptyHome>, current: Identity | null;
const identity: Identity = { uid: 'u', emailVerified: true, getIdToken: vi.fn().mockResolvedValue('synthetic'), reload: vi.fn() };
const profile = { id: 'profile', userId: 'u', displayName: 'Ana', status: 'ACTIVE' };
const json = (value: unknown) => new Response(JSON.stringify(value));
const status = () => ({ version: 1, dirty: false, nextRefreshAt: null, serverTime: new Date().toISOString() });
const firstChat = { id: 'c', matchId: 'm', chatType: 'FIRST_CHAT', status: 'ACTIVE', partner: { userId: 'them', displayName: 'María' }, myDecision: 'PENDING', partnerDecision: 'PENDING',
  timeoutAt: new Date(Date.now() + 600000).toISOString(), inactivityExpiresAt: new Date(Date.now() + 300000).toISOString(), serverTime: new Date().toISOString(), guidance: null, audioPolicy: null };
const api = () => new ApiClient(withEmptyLegalCatalog(async path => {
  switch (String(path).split('?')[0]) {
    case '/api/me/bootstrap': return json(bootstrapSample({ id: 'u', status: 'ACTIVE' }, profile));
    case '/api/me/home/snapshot': return json(snapshotSample(home, profile, status()));
    case '/api/me': return json({ id: 'u', status: 'ACTIVE' });
    case '/api/me/profile': return json(profile);
    case '/api/me/home/status': return json(status());
    case '/api/me/home': return json(home);
    case '/api/reference/affinity-questions': return json({ catalogVersion: 'empty', categories: [], questions: [] });
    case '/api/me/profile/affinity-answers': return json({ answers: [] });
    case '/api/matches/m': return json({ id: 'm', userAId: 'u', userBId: 'them', state: 'CHAT_ACTIVE' });
    case '/api/matches/m/chat': return json(firstChat);
    case '/api/chats/c/messages': return json([]);
    case '/api/chats/c/exit-requests': return json([]);
    default: return new Response('{}', { status: 404 });
  }
}));
function mount() {
  const auth: AuthService = { observe: vi.fn(next => { next(current); return vi.fn(); }), signIn: vi.fn(() => new Promise<Identity>(() => {})), signUp: vi.fn(), google: vi.fn(), verify: vi.fn(), signOut: vi.fn() };
  return render(<UpdateProvider coordinator={coordinator}><OperationalApp firebase={{ service: auth, localVerification: false }} api={api()} /></UpdateProvider>);
}
const safe = () => reloadSafe(coordinator.safety, document);
beforeEach(() => {
  coordinator = new UpdateCoordinator({ running: null }); home = emptyHome(); current = null;
  for (const name of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID']) vi.stubEnv(name, 'synthetic-fixture');
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 1, longitude: 1, accuracy: 10 }, timestamp: Date.now() } as GeolocationPosition) } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'geolocation'); });

describe('login', () => {
  it('only an untouched, idle sign-in form is safe', async () => {
    mount(); const email = await screen.findByLabelText('Email');
    expect(safe()).toBe(true);
    fireEvent.change(email, { target: { value: 'a' } }); expect(safe()).toBe(false);
    fireEvent.change(email, { target: { value: '' } }); expect(safe()).toBe(true);
    fireEvent.click(screen.getByRole('checkbox')); expect(safe()).toBe(false);
    fireEvent.click(screen.getByRole('checkbox')); expect(safe()).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Crear cuenta' })); expect(safe()).toBe(false);
  });
  it('browser-autofilled credentials React has not received yet block the update', async () => {
    mount(); await screen.findByLabelText('Email');
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) { return selector === ':autofill' && this.getAttribute('type') === 'password'; });
    expect(safe()).toBe(false);
  });
  it('an authentication in flight blocks the update', async () => {
    mount();
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'fixture@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'synthetic' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
    await waitFor(() => expect(screen.queryByLabelText('Email')).toBeNull());
    expect(safe()).toBe(false);
  });
  it('startup and session restoration are never safe', () => {
    current = identity; mount();
    expect(safe()).toBe(false);
  });
});

describe('authenticated Home', () => {
  it('reloads settled Home once after two safe ticks with the external App Check response field', async () => {
    const reload = vi.fn();
    coordinator = new UpdateCoordinator({ running: { build: 'a'.repeat(40) + '-0000000000000001', environment: 'dev' },
      read: async () => ({ kind: 'build', build: 'b'.repeat(40) + '-0000000000000002' }), reload });
    current = identity;
    const { container } = mount();
    container.id = 'root';
    const field = document.createElement('textarea');
    field.id = field.name = 'g-recaptcha-response';
    field.style.display = 'none';
    field.defaultValue = 'fixture';
    document.body.append(field);
    try {
      await screen.findByText('Hola, Ana');
      await waitFor(() => expect(safe()).toBe(true));
      vi.useFakeTimers();
      await act(async () => { coordinator.check(true); });
      expect(coordinator.getSnapshot()).toBe('pending');
      await act(() => vi.advanceTimersByTimeAsync(UPDATE_SAFETY_TICK_MS));
      expect(reload).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(UPDATE_SAFETY_TICK_MS));
      expect(reload).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(UPDATE_SAFETY_TICK_MS * 2));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      coordinator.stop(); vi.useRealTimers(); field.remove(); sessionStorage.removeItem(UPDATE_ATTEMPT_KEY);
    }
  });
  it('a settled overview is safe; an account surface is not, and returning restores it', async () => {
    current = identity; mount(); await screen.findByText('Hola, Ana');
    await waitFor(() => expect(safe()).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Cuenta/ }));
    await waitFor(() => expect(safe()).toBe(false));
    act(() => window.history.back());
    await waitFor(() => expect(safe()).toBe(true));
  });
  it('offers a guarded return to Home only away from it, where the pending update then applies itself', async () => {
    const reload = vi.fn();
    coordinator = new UpdateCoordinator({ running: { build: 'a'.repeat(40) + '-0000000000000001', environment: 'dev' },
      read: async () => ({ kind: 'build', build: 'b'.repeat(40) + '-0000000000000002' }), reload });
    current = identity; mount(); await screen.findByText('Hola, Ana');
    fireEvent.click(screen.getByRole('button', { name: /Cuenta/ }));
    await waitFor(() => expect(safe()).toBe(false));
    try {
      await act(async () => { coordinator.check(true); });
      expect(coordinator.getSnapshot()).toBe('pending');
      const home = await screen.findByRole('button', { name: 'Ir a Inicio para actualizar' });
      expect(home).toBeEnabled();
      fireEvent.click(home);
      // The button only navigates; the reload still waits for two safe ticks on the settled overview.
      expect(reload).not.toHaveBeenCalled();
      await waitFor(() => expect(safe()).toBe(true));
      expect(screen.queryByRole('button', { name: 'Ir a Inicio para actualizar' })).toBeNull();
      expect(screen.getByText('Hay una nueva versión de Reals. Se actualizará cuando termines lo que estás haciendo.')).toBeVisible();
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1), { timeout: 4 * UPDATE_SAFETY_TICK_MS });
    } finally {
      coordinator.stop(); sessionStorage.removeItem(UPDATE_ATTEMPT_KEY);
    }
  }, 15_000);
  it('active matchmaking (search queue) is not safe', async () => {
    home.matchmaking.inQueue = true;
    current = identity; mount(); await waitFor(() => expect(screen.queryByText('Preparando Reals…')).toBeNull());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(safe()).toBe(false);
  });
  it('an open First Chat is not safe', async () => {
    home.pendingActions = [{ type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' }];
    current = identity; mount(); await screen.findByRole('textbox', { name: 'Mensaje' });
    expect(safe()).toBe(false);
  });
});

describe('notice', () => {
  const A = `${'a'.repeat(40)}-0000000000000001`, B = `${'b'.repeat(40)}-0000000000000002`;
  function notice(attempt: boolean, props: Parameters<typeof UpdateNotice>[0] = {}) {
    sessionStorage.clear();
    if (attempt) sessionStorage.setItem('reals:update-attempt:v1', JSON.stringify({ target: B, from: A }));
    const reload = vi.fn<() => void>();
    const value = new UpdateCoordinator({ running: { build: A, environment: 'dev' }, read: async () => ({ kind: 'build', build: B }), reload });
    const view = render(<UpdateProvider coordinator={value}><UpdateNotice {...props}/></UpdateProvider>);
    return { value, reload, view };
  }
  it('shows nothing while no different build is known, then the discreet pending copy', async () => {
    const { value, view } = notice(false);
    expect(view.container).toBeEmptyDOMElement();
    await act(async () => { value.check(true); });
    expect(screen.getByRole('status')).toHaveTextContent('Hay una nueva versión de Reals. Se actualizará cuando termines lo que estás haciendo.');
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('while pending, the optional Home action only navigates and follows the navigation guard', async () => {
    const onHome = vi.fn();
    const { value, reload, view } = notice(false, { onHome });
    await act(async () => { value.check(true); });
    expect(screen.getByRole('status')).toHaveTextContent('Se actualizará cuando termines lo que estás haciendo.');
    fireEvent.click(screen.getByRole('button', { name: 'Ir a Inicio para actualizar' }));
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    view.rerender(<UpdateProvider coordinator={value}><UpdateNotice onHome={onHome} homeDisabled/></UpdateProvider>);
    expect(screen.getByRole('button', { name: 'Ir a Inicio para actualizar' })).toBeDisabled();
  });
  it('a failed attempt keeps only its own explicit update action', async () => {
    const { value } = notice(true, { onHome: vi.fn() });
    await act(async () => { value.check(true); });
    expect(screen.getByRole('button', { name: 'Actualizar ahora' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Ir a Inicio para actualizar' })).toBeNull();
  });
  it('after a failed attempt offers an explicit update that still respects safety', async () => {
    const { value, reload } = notice(true);
    await act(async () => { value.check(true); });
    const button = screen.getByRole('button', { name: 'Actualizar ahora' });
    fireEvent.click(button);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText('Terminá lo que estás haciendo y volvé a intentar.')).toBeVisible();
    const release = value.safety.register(() => true);
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1); release();
  });
});
