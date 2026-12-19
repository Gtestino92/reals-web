import { StrictMode } from 'react';
import { createHash } from 'node:crypto';
import { captureReturn } from '../phone/telegram';
import { bootstrapSample, snapshotSample } from '../test/startupSamples';
import { withEmptyLegalCatalog } from '../test/emptyLegalCatalog';
import { homeSecondFixture } from './secondHome.fixtures';
import { secondFixture, secondChatResponse } from '../chat/secondFixtures';
import { negotiation, availability, time } from '../scheduling/fixtures';
import { visualProfile } from '../visual/fixtures';
import { confirmSignOut } from '../test/signOut';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OperationalApp as App } from '../App';
import { ApiClient } from '../auth/api';
import type { AuthService, Identity } from '../auth/firebase';
import { emptyHome, homeStatus } from './fixtures';
import { freshPreferences, loadPreferences, savePreferences, setActivityPreference, storageKey } from '../notifications/activityStorage';

let home: ReturnType<typeof emptyHome>, status: ReturnType<typeof homeStatus>;
let profile: { id: string; userId: string; status: string; displayName: string };
let observer: (u: Identity | null) => void, user: Identity, auth: AuthService;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
let geo: ReturnType<typeof vi.fn<Geolocation['getCurrentPosition']>>;
const json = (v: unknown, code = 200) => new Response(JSON.stringify(v), { status: code });
const position = (overrides = {}) => ({ coords: { latitude: 12, longitude: -21, accuracy: 25, altitude: null, altitudeAccuracy: null, heading: null, speed: null, toJSON: () => ({}) }, timestamp: Date.now(), toJSON: () => ({}), ...overrides });
function mount(transport = withEmptyLegalCatalog(fetcher)) { return render(<App firebase={{ service: auth, localVerification: false }} api={new ApiClient(transport)} />); }
const confirmed = async () => { await waitFor(() => { expect(document.querySelector('.search-screen')).toHaveAttribute('aria-busy', 'false'); expect(screen.getByRole('button', { name: 'Cancelar búsqueda' })).toBeEnabled(); expect(screen.queryByRole('alert')).toBeNull(); }); };
const search = () => screen.getByRole('button', { name: 'Buscar chat' });
const ready = async () => { await waitFor(() => { expect(document.querySelector('.home')).toHaveAttribute('aria-busy', 'false'); expect(screen.queryByText('Hola, Lucía') ?? screen.queryByRole('heading', { name: 'Buscando chat' })).toBeTruthy(); }); };
const writes = () => fetcher.mock.calls.filter(([url, o]) => String(url).endsWith('/queue') && o?.method !== 'GET');
const installationNotice = () => screen.queryByRole('region', { name: 'Instalá Reals' });
function emulateIPhoneSafari() {
  vi.stubGlobal('navigator', {
    ...navigator,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    vendor: 'Apple Computer, Inc.',
  });
}

it('preserves the installation notice, DOM and focus during polling and a delayed or failing foreground read', async () => {
  emulateIPhoneSafari();
  mount(); await ready();
  const card = installationNotice();
  const dismiss = screen.getByRole('button', { name: 'Ahora no' });
  dismiss.focus();
  vi.useFakeTimers();
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  const original = fetcher.getMockImplementation()!;
  let finish: ((response: Response) => void) | undefined;
  fetcher.mockImplementation((url, options) => url === '/api/me/home/status' ?
    new Promise(resolve => { finish = resolve; }) : original(url, options));
  const visibility = vi.mocked(Object.getOwnPropertyDescriptor(document, 'visibilityState')!.get!);
  visibility.mockReturnValue('hidden');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  visibility.mockReturnValue('visible');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(finish).toBeDefined();
  expect(installationNotice()).toBe(card);
  await act(async () => finish?.(json({}, 503)));
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos actualizar Inicio');
  expect(installationNotice()).toBe(card);
  expect(dismiss).toHaveFocus();
});

it('shows the notice only after authentication and preserves dismissal across account replacement', async () => {
  emulateIPhoneSafari();
  const key = 'reals:ios-install-guidance:v1';
  try {
    vi.mocked(auth.observe).mockImplementation(next => { observer = next; next(null); return vi.fn(); });
    mount();
    await screen.findByRole('button', { name: 'Ingresar' });
    expect(installationNotice()).toBeNull();
    act(() => observer(user));
    await screen.findByRole('region', { name: 'Instalá Reals' });
    fireEvent.click(screen.getByRole('button', { name: 'Ya la instalé' }));
    expect(screen.getByRole('heading', { name: 'Inicio' })).toHaveFocus();
    act(() => observer(null));
    await screen.findByRole('button', { name: 'Ingresar' });
    act(() => observer({ ...user, uid: 'replacement' }));
    await ready();
    expect(installationNotice()).toBeNull();
    expect(localStorage.getItem(key)).toBe('dismissed');
  } finally {
    localStorage.removeItem(key);
  }
});

it('removes the notice during matchmaking preparation and queue membership', async () => {
  emulateIPhoneSafari();
  let locate: PositionCallback | undefined;
  geo.mockImplementation(ok => { locate = ok; });
  mount(); await ready();
  expect(installationNotice()).toBeVisible();
  fireEvent.click(search());
  await screen.findByRole('heading', { name: 'Buscando chat' });
  expect(installationNotice()).toBeNull();
  await act(async () => locate?.(position()));
  await confirmed();
  expect(installationNotice()).toBeNull();
});

it('removes the installation notice on entering Activity and Visual Review', async () => {
  emulateIPhoneSafari();
  await openVisualReturnFixture(() => expect(installationNotice()).toBeVisible());
  expect(screen.queryByText('Instalá Reals')).toBeNull();
});

it('disables the first chat Activity action after failed reconciliation and restores it on retry', async () => {
  home.nextSteps = [{ type:'FIRST_CHAT', matchId:'m', chatId:'c', connectionId:'connection', requiresAction:true }];
  mount(); await ready(); fireEvent.click(screen.getByRole('button',{ name:'Ver Actividad' }));
  const open = screen.getByRole('button',{ name:'Abrir primer chat' });
  expect(open).toBeEnabled();
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => url === '/api/me/home/status' ? Promise.reject(new TypeError('offline')) : original(url, options));
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await screen.findByRole('alert'); expect(open).toBeDisabled();
  fireEvent.click(open); expect(fetcher.mock.calls.some(([url]) => url === '/api/matches/m/chat')).toBe(false);
  fetcher.mockImplementation(original); fireEvent.click(screen.getByRole('button',{ name:'Reintentar' }));
  await waitFor(() => expect(open).toBeEnabled());
});
async function openVisualReturnFixture(onHome?: () => void) {
 home.pendingActions=[{type:'VISUAL_REVIEW',matchId:'visual'}];home.activeInteractionsSummary.activeInitialCount=1;
 const base=fetcher.getMockImplementation()!;
 fetcher.mockImplementation(async(path,options)=>{
  if(path==='/api/matches/visual')return json({id:'visual',userAId:'u',userBId:'them',state:'VISUAL_PHASE'});
  if(path==='/api/matches/visual/visual-profile')return json(visualProfile());
  if(path==='/api/matches/visual/visual-decision')return json({id:'visual',state:'VISUAL_PHASE'});
  return base(path,options);
 });
 mount();await ready();onHome?.();fireEvent.click(screen.getByRole('button',{name:'Ver Actividad'}));fireEvent.click(screen.getByText('Descubrí el perfil'));await screen.findByRole('heading',{name:'María'});
}
it.each(['Aprobar','Rechazar'])('returns directly Home after %s and suppresses an obsolete completed visual snapshot',async action=>{
 await openVisualReturnFixture();fireEvent.click(screen.getByRole('button',{name:action}));await screen.findByRole('heading',{name:'Inicio'});expect(screen.queryByRole('button',{name:'Ver Actividad'})).toBeNull();expect(screen.queryByText('No tenés pendientes por ahora.')).toBeNull();act(()=>history.back());await screen.findByRole('heading',{name:'Inicio'});act(()=>history.forward());await screen.findByRole('heading',{name:'Inicio'});expect(screen.queryByRole('heading',{name:'María'})).toBeNull();
});
it('does not disclose internal preparation or offer Activity for preparation alone',async()=>{
 home.activeInteractionsSummary.hasPendingSchedulingConnection=true;home.passiveNotices=[{type:'SCHEDULING_PREPARING'}];mount();await ready();expect(screen.queryByRole('button',{name:'Ver Actividad'})).toBeNull();expect(screen.queryByText(/Estamos preparando/)).toBeNull();expect(screen.getByRole('heading',{name:'Inicio'})).toBeVisible();expect(search()).toBeEnabled();
});
it.each(['visual','scheduling','second','notice','preparation','summary'])('chooses the return destination from visible authoritative engagement: %s',async remaining=>{
 await openVisualReturnFixture();
 if(remaining==='visual')home.pendingActions.push({type:'VISUAL_REVIEW',matchId:'other'});
 if(remaining==='scheduling')home.nextSteps=[{type:'SCHEDULING',matchId:'other',connectionId:'c',requiresAction:false}];
 if(remaining==='second')home.nextSteps=[{type:'SECOND_CHAT_EXPIRED',matchId:'other',connectionId:'c',requiresAction:false}];
 if(remaining==='notice')home.passiveNotices=[{type:'OTHER_NOTICE'}];
 if(remaining==='preparation'){home.activeInteractionsSummary.hasPendingSchedulingConnection=true;home.passiveNotices=[{type:'SCHEDULING_PREPARING'}];}
 if(remaining==='summary')home.activeInteractionsSummary.activeConnectionCount=1;
 fireEvent.click(screen.getByRole('button',{name:'Aprobar'}));await screen.findByRole('heading',{name:remaining==='preparation'?'Inicio':'Actividad'});expect(screen.queryByRole('heading',{name:'María'})).toBeNull();expect(screen.queryByText('No tenés pendientes por ahora.')).toBeNull();
});
it('waits for authoritative Home without flashing empty Activity; failure offers retry and safe Home',async()=>{
 await openVisualReturnFixture();const base=fetcher.getMockImplementation()!;let release!:(r:Response)=>void;
 fetcher.mockImplementation((path,options)=>path==='/api/me/home/snapshot'?new Promise(resolve=>{release=resolve;}):base(path,options));
 fireEvent.click(screen.getByRole('button',{name:'Rechazar'}));await screen.findByRole('heading',{name:'Actualizando tus actividades'});expect(screen.queryByRole('heading',{name:'Actividad'})).toBeNull();await waitFor(()=>expect(release).toBeDefined());await act(async()=>release(json({},503)));await screen.findByRole('button',{name:'Reintentar actualización'});expect(screen.queryByText('No tenés pendientes por ahora.')).toBeNull();fetcher.mockImplementation(base);fireEvent.click(screen.getByRole('button',{name:'Reintentar actualización'}));await screen.findByRole('heading',{name:'Inicio'});
});
it('protects draft on browser Back, cancels, then confirms without another history entry',async()=>{
 await openVisualReturnFixture();const length=history.length;fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Borrador'}});act(()=>history.back());await screen.findByRole('dialog',{name:'Mensaje sin guardar'});await waitFor(()=>expect(history.state.matchId).toBe('visual'));fireEvent.click(screen.getByRole('button',{name:'Seguir editando'}));expect(screen.getByLabelText('Mensaje personal')).toHaveValue('Borrador');act(()=>history.back());await screen.findByRole('dialog',{name:'Mensaje sin guardar'});fireEvent.click(screen.getByRole('button',{name:'Salir sin guardar'}));await screen.findByRole('heading',{name:'Actividad'});expect(history.length).toBe(length);act(()=>history.forward());await screen.findByRole('heading',{name:'María'});expect(screen.getByLabelText('Mensaje personal')).toHaveValue('');
});
it('does not show a draft prompt on confirmed expiration',async()=>{
 await openVisualReturnFixture();fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Borrador'}});const base=fetcher.getMockImplementation()!;fetcher.mockImplementation((path,options)=>path==='/api/matches/visual'?Promise.resolve(json({id:'visual',userAId:'u',userBId:'them',state:'EXPIRED'})):base(path,options));act(()=>window.dispatchEvent(new Event('online')));await screen.findByRole('heading',{name:'Inicio'});expect(screen.queryByRole('dialog')).toBeNull();
});
it('keeps sign-out out of the branded loader after session bootstrap', async () => {
  const base = fetcher.getMockImplementation()!;
  let finish!: () => void;
  fetcher.mockImplementation(async (url, options) => {
    if (url === '/api/me/home/snapshot') await new Promise<void>(resolve => { finish = resolve; });
    return base(url, options);
  });
  mount(); await waitFor(() => expect(finish).toBeDefined());
  expect(screen.getByText('Preparando Reals…')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  await act(async () => finish());
  await screen.findByRole('heading', { name: 'Inicio' });
});
it('offers confirmed exceptional sign-out after initial Home failure, while preserving retry', async () => {
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => url === '/api/me/home/snapshot' ? Promise.reject(new TypeError('offline')) : base(url, options));
  mount(); await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Cuenta' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' })); expect(auth.signOut).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })); confirmSignOut();
  await screen.findByRole('button', { name: 'Ingresar' }); expect(auth.signOut).toHaveBeenCalledOnce();
});
it('shows four peer management cards and a standalone Account with one header return', async () => {
  mount(); await ready();
  const account = screen.getByRole('button', { name: 'Cuenta' });
  expect(account.parentElement).toBe(screen.getByRole('button', { name: 'Tu perfil' }).parentElement);
  expect(screen.getByRole('button', { name: 'Tu perfil' })).toHaveTextContent('Datos personales, bio, fotos, preguntas públicas y canción favorita.');
  expect(screen.queryByRole('button', { name: 'Preguntas del perfil' })).toBeNull();
  expect(account).not.toHaveAttribute('aria-expanded'); expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  fireEvent.click(account);
  expect(screen.getByRole('heading', { name: 'Cuenta', level: 2 })).toHaveFocus();
  const back = screen.getByRole('button', { name: 'Volver a Inicio' }); expect(back.parentElement?.tagName).toBe('HEADER');
  fireEvent.click(back); await screen.findByRole('heading', { name: 'Inicio' });
  expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  act(() => history.forward()); await screen.findByRole('heading', { name: 'Cuenta', level: 2 });
});
it('does not show a transient loading row while reconciling a loaded Home on return', async () => {
  mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Afinidades' }));
  let finish!: (value: Response) => void;
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => url === '/api/me/home/status' ? new Promise(resolve => { finish = resolve; }) : base(url, options));
  fireEvent.click(screen.getByRole('button', { name: 'Volver a Inicio' })); await screen.findByRole('heading', { name: 'Inicio' });
  await waitFor(() => expect(finish).toBeDefined()); expect(search()).toBeDisabled();
  expect(screen.queryByText('Actualizando Inicio…')).toBeNull();
  await act(async () => finish(json(status))); await ready();
});
it('restores the Notifications entry focus for explicit and browser Back to Account', async () => {
  mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Notificaciones' })); await screen.findByRole('switch', { name: 'Primer chat disponible' });
  fireEvent.click(screen.getByRole('button', { name: 'Volver a Cuenta' })); await screen.findByRole('heading', { name: 'Cuenta' });
  expect(screen.getByRole('button', { name: 'Notificaciones' })).toHaveFocus();
  act(() => history.forward()); await screen.findByRole('heading', { name: 'Notificaciones' });
  act(() => history.back()); await screen.findByRole('heading', { name: 'Cuenta' }); expect(screen.getByRole('button', { name: 'Notificaciones' })).toHaveFocus();
});
it('preserves uncertain deletion across Account → Home → Account', async () => {
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => url === '/api/me' && options?.method === 'DELETE' ? Promise.reject(new TypeError('offline')) : base(url, options));
  mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar cuenta' })); fireEvent.click(screen.getByRole('button', { name: 'Programar eliminación' })); await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Volver a Inicio' })); await screen.findByRole('heading', { name: 'Inicio' }); await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Cuenta' }));
  expect(screen.getByRole('button', { name: 'Eliminar cuenta' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar cuenta' }));
  expect(fetcher.mock.calls.filter(([url, options]) => url === '/api/me' && options?.method === 'DELETE')).toHaveLength(1);
});
beforeEach(() => {
  localStorage.removeItem(storageKey('u'));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  home = emptyHome(); status = homeStatus(); profile = { id: 'p', userId: 'u', status: 'ACTIVE', displayName: 'Lucía' };
  user = { uid: 'f', emailVerified: true, getIdToken: vi.fn().mockResolvedValue('test'), reload: vi.fn() };
  auth = { observe: vi.fn(next => { observer = next; next(user); return vi.fn(); }), signIn: vi.fn(), signUp: vi.fn(), google: vi.fn(), verify: vi.fn(), signOut: vi.fn().mockResolvedValue(undefined) };
  geo = vi.fn<Geolocation['getCurrentPosition']>().mockImplementation(success => success(position()));
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { onLine: true, userAgent: navigator.userAgent, platform: navigator.platform, vendor: navigator.vendor, geolocation: { getCurrentPosition: geo } });
  fetcher = vi.fn<typeof fetch>().mockImplementation(async (url, o) => {
    switch (String(url)) {
      case '/api/reference/affinity-questions': return json({ catalogVersion: 'empty', categories: [], questions: [] });
      case '/api/me/profile/affinity-answers': return json({ answers: [] });
      case '/api/me/bootstrap': return json(bootstrapSample({ id: 'u', status: 'ACTIVE' }, profile));
      case '/api/me/home/snapshot': return json(snapshotSample(home, profile, status));
      case '/api/me': return json({ id: 'u', status: 'ACTIVE' });
      case '/api/me/profile': return json(profile);
      case '/api/me/home/status': return json(status);
      case '/api/me/home': return json(home);
      case '/api/matchmaking/queue':
        if (o?.method === 'POST') home.matchmaking.inQueue = true;
        if (o?.method === 'DELETE') home.matchmaking.inQueue = false;
        return json({ userId: 'u', inQueue: home.matchmaking.inQueue });
      default: throw new Error('Unexpected endpoint');
    }
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('ACTIVE reaches accessible empty Home without asking for location', async () => {
  mount(); await ready(); expect(search()).toBeEnabled(); expect(geo).not.toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Inicio', level: 2 })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Ver Actividad' })).toBeNull(); expect(document.body.textContent).not.toMatch(/0 conversaciones|No tenés primeros|Cuando haya próximos/);
});
it('renders all known summaries, notices and unknown types as text without navigation', async () => {
  home.pendingActions = [{ type: 'VISUAL_REVIEW', matchId: 'm', chatId: null, partner: { displayName: '<img src=x>' } }, { type: 'VISUAL_REVIEW', matchId: 'v', chatId: null }];
  home.nextSteps = ['SCHEDULING','SECOND_CHAT_SCHEDULED','SECOND_CHAT_AVAILABLE','SECOND_CHAT_EXPIRED','SECOND_CHAT_READ_ONLY','FUTURE'].map(type => ({ type, connectionId: type, matchId: 'm', requiresAction: true }));
  home.passiveNotices = [{ type: 'SCHEDULING_PREPARING' }, { type: 'UNKNOWN' }];
  mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Ver Actividad' })); expect(screen.getByText('Descubrí el perfil de <img src=x>')).toBeVisible(); expect(screen.getByText('Actividad pendiente')).toBeVisible();
  expect(screen.queryByText(/Podés continuar tu primer chat/)).toBeNull(); expect(screen.queryByRole('link')).toBeNull(); expect(document.body.textContent).not.toContain('SECOND_CHAT_');
});
it('blocks ineligible search and offers cancellation while queued', async () => {
  home.matchmaking = { canSearch: false, inQueue: true, blockedReason: null };
  mount(); await ready(); expect(screen.queryByRole('button', { name: 'Buscar chat' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' })); await waitFor(() => expect(writes()).toHaveLength(1));
  await waitFor(() => expect(search()).toBeDisabled()); expect(geo).not.toHaveBeenCalled();
});
it.each(['new','restored'])('system Back cancels a %s search and Forward never rejoins', async kind => {
  home.matchmaking.inQueue = kind === 'restored';
  mount(); await ready();
  if (kind === 'new') fireEvent.click(search());
  await confirmed();
  expect(history.state.search).toBe(true);
  act(() => history.back());
  await screen.findByRole('heading', { name: 'Inicio' });
  await waitFor(() => expect(history.state.search).toBeUndefined());
  expect(writes().filter(([,options]) => options?.method === 'DELETE')).toHaveLength(1);
  const traversed = new Promise<void>(resolve => window.addEventListener('popstate', () => resolve(), {once:true}));
  await act(async () => { history.forward(); await traversed; });
  expect(history.state.search).toBeUndefined();
  expect(search()).toBeVisible();
  expect(writes()).toHaveLength(kind === 'new' ? 2 : 1);
});
it('system Back before admission cancels the location request and ignores its late result', async () => {
  let located: PositionCallback | undefined;
  geo.mockImplementation(ok => { located = ok; });
  mount(); await ready(); fireEvent.click(search());
  expect(history.state.search).toBe(true);
  act(() => history.back());
  await waitFor(() => expect(search()).toBeEnabled());
  await act(async () => located?.(position()));
  expect(writes()).toHaveLength(0);
});
it('enqueues with supported location payload, reconciles and cancels', async () => {
  mount(); await ready(); const start = search(); fireEvent.click(start); fireEvent.click(start);
  await screen.findByRole('button', { name: 'Cancelar búsqueda' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar búsqueda' })).toBeEnabled());
  expect(writes()).toHaveLength(1); expect(JSON.parse(String(writes()[0]?.[1]?.body))).toEqual({ latitude: 12, longitude: -21, accuracyMeters: 25 });
  expect(fetcher.mock.calls.some(([url, o]) => String(url).endsWith('/queue') && o?.method === 'GET')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' })); await waitFor(() => expect(search()).toBeEnabled()); expect(writes()).toHaveLength(2);
});
it('accepts a single Search click during an unrelated status poll and retires the obsolete read', async () => {
  mount(); await ready();
  const base = fetcher.getMockImplementation()!;
  let finish: ((response: Response) => void) | undefined;
  let oldSignal: AbortSignal | null | undefined;
  fetcher.mockImplementation((path, options) => {
    if (path === '/api/me/home/status' && !finish) {
      oldSignal = options?.signal;
      return new Promise(resolve => { finish = resolve; });
    }
    return base(path, options);
  });
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(finish).toBeDefined());
  expect(search()).toBeEnabled();
  fireEvent.click(search());
  await confirmed();
  expect(oldSignal?.aborted).toBe(true);
  expect(writes()).toHaveLength(1);
  await act(async () => finish?.(json(status)));
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible();
  expect(writes()).toHaveLength(1);
});
it.each([1,2,3])('location error %s is actionable and never submits', async code => {
  geo.mockImplementation((_ok, fail) => fail?.({ code, message: 'sensitive', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
  mount(); await ready(); fireEvent.click(search()); expect(await screen.findByRole('alert')).not.toHaveTextContent('sensitive'); expect(writes()).toHaveLength(0); fireEvent.click(screen.getByRole('button', { name: 'Volver a Inicio' })); expect(search()).toBeEnabled();
});
it.each([NaN,91,Infinity])('rejects invalid latitude %s', async latitude => {
  geo.mockImplementation(ok => ok(position({ coords: { ...position().coords, latitude } })));
  mount(); await ready(); fireEvent.click(search()); await screen.findByRole('alert'); expect(writes()).toHaveLength(0);
});
it.each(['network','http','malformed'])('reconciles uncertain enqueue %s without retrying', async kind => {
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url, o) => {
    if (o?.method === 'POST') { home.matchmaking.inQueue = true; if (kind === 'network') throw new TypeError(); return kind === 'http' ? json({ code: 'ACTIVE_PENALTY' }, 409) : json({}); }
    return original(url, o);
  });
  mount(); await ready(); fireEvent.click(search()); const cancel = await screen.findByRole('button', { name: 'Cancelar búsqueda' });
  await screen.findByRole('alert'); expect(cancel).toBeDisabled(); expect(writes()).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Reintentar ubicación' })).toBeNull();
  refreshView(); await waitFor(() => expect(cancel).toBeEnabled()); expect(writes()).toHaveLength(1);
});
it('cancel failure reconciles queue and requires an explicit refresh', async () => {
  home.matchmaking.inQueue = true;
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url, o) => { if (o?.method === 'DELETE') throw new TypeError(); return original(url, o); });
  mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
  await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Cancelar búsqueda' })).toBeDisabled(); expect(writes()).toHaveLength(1);
});
it('polls status only until version/dirty/due marker changes and stops on unmount', async () => {
  vi.useFakeTimers(); let view: ReturnType<typeof mount>;
  await act(async () => { view = mount(); await vi.advanceTimersByTimeAsync(0); });
  expect(search()).toBeEnabled(); fetcher.mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); }); expect(fetcher.mock.calls.map(c => c[0])).toEqual(['/api/me/home/status']);
  status.dirty = true;
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); }); expect(fetcher.mock.calls.filter(c => c[0] === '/api/me/home/snapshot')).toHaveLength(1);
  view!.unmount(); fetcher.mockClear(); await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); expect(fetcher).not.toHaveBeenCalled();
});
it('rejects an obsolete refresh after tab restoration supersedes it', async () => {
  mount(); await ready(); let finish: ((r: Response) => void) | undefined;
  fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  refreshView();
  await waitFor(() => expect(finish).toBeDefined());
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');act(() => document.dispatchEvent(new Event('visibilitychange')));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');act(() => document.dispatchEvent(new Event('visibilitychange')));
  await ready(); await act(async () => finish?.(json({ ...homeStatus(), version: 99 })));
  expect(screen.getByText('Hola, Lucía')).toBeVisible(); expect(screen.queryByRole('alert')).toBeNull();
});
it('clears Home and ignores late requests after an external sign-out', async () => {
  mount(); await ready(); let finish: (r: Response) => void = () => {};
  fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  refreshView();
  act(() => observer(null));
  await screen.findByRole('button', { name: 'Ingresar' }); await act(async () => finish(json(homeStatus())));
  expect(screen.queryByText('Hola, Lucía')).toBeNull(); expect(writes()).toHaveLength(0);
});
it('hands an authoritative DRAFT refresh to the setup surface and keeps its interactions there', async () => {
  mount(); await ready();
  const base = fetcher.getMockImplementation()!;
  const full = () => ({ ...profile, birthDate: '1995-01-01', gender: 'FEMALE', lookingForGenders: ['MALE'], intention: 'DATE', city: 'Córdoba', countryCode: 'AR', bio: '', preferredMinAge: 18, preferredMaxAge: 45, maxDistanceKm: 50, authenticityVerificationStatus: 'STALE' });
  fetcher.mockImplementation(async (url, options) => {
    if (url === '/api/me/profile') return json(full());
    if (url === '/api/me/profile/photos') return json([]);
    if (url === '/api/reference/countries') return json([{ code: 'AR', displayName: 'Argentina' }]);
    return base(url, options);
  });
  profile.status = 'DRAFT'; home.profileStatus = 'DRAFT'; home.pendingActions = [{ type: 'VISUAL_REVIEW', matchId: 'm', chatId: null }];
  refreshView();
  expect(await screen.findByRole('heading', { name: 'Completá tu perfil' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Inicio: interacciones vigentes' })).toBeVisible();
  expect(await screen.findByRole('button', { name: 'Ver Actividad' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Completar perfil' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Buscar chat' })).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => url === '/api/me/bootstrap')).toHaveLength(1);
  expect(history.state.trail).toEqual(['home']);
});
it('keeps an open First Chat through an ACTIVE→DRAFT change and reaches setup once it ends (W7-R)', async () => {
  installFirstChatBackend(); home.pendingActions = [{ type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' }];
  mount();
  const draft = await screen.findByRole('textbox', { name: 'Mensaje' });
  await waitFor(() => expect(draft).toBeEnabled());
  fireEvent.change(draft, { target: { value: 'Borrador abierto' } });
  const base = fetcher.getMockImplementation()!;
  const full = () => ({ ...profile, birthDate: '1995-01-01', gender: 'FEMALE', lookingForGenders: ['MALE'], intention: 'DATE', city: 'Córdoba', countryCode: 'AR', bio: '', preferredMinAge: 18, preferredMaxAge: 45, maxDistanceKm: 50, authenticityVerificationStatus: 'STALE' });
  let ended = false;
  fetcher.mockImplementation(async (url, options) => {
    if (url === '/api/me/profile') return json(full());
    if (url === '/api/me/profile/photos') return json([]);
    if (url === '/api/reference/countries') return json([{ code: 'AR', displayName: 'Argentina' }]);
    const response = await base(url, options);
    if (ended && url === '/api/matches/m/chat') return json({ ...await response.json(), status: 'EXPIRED' });
    return response;
  });
  // The backend now reports DRAFT while the chat is open. The open chat owns the screen: Home does not
  // revalidate behind it, so no setup hand-off can unmount it; the transition is deferred until it ends.
  profile.status = 'DRAFT'; home.profileStatus = 'DRAFT';
  const homeReads = () => fetcher.mock.calls.filter(([url]) => url === '/api/me/home' || url === '/api/me/home/snapshot').length;
  const before = homeReads();
  refreshView();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(homeReads()).toBe(before);
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(draft);
  expect(draft).toHaveValue('Borrador abierto');
  expect(draft).toBeEnabled();
  expect(screen.queryByRole('heading', { name: 'Completá tu perfil' })).toBeNull();
  // The chat ends authoritatively; leaving it lands once on the main DRAFT setup surface, without a bootstrap or save.
  home.pendingActions = []; ended = true;
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(await screen.findByRole('heading', { name: 'Completá tu perfil' })).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'Mensaje' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Datos y preferencias' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Completar perfil' })).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => url === '/api/me/bootstrap')).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([, options]) => ['PATCH', 'PUT'].includes(options?.method ?? ''))).toHaveLength(0);
  expect(history.state.trail).toEqual(['home']);
});

it.each(['version','due'])('refreshes full Home for a status %s change', async mode => {
  vi.useFakeTimers();
  await act(async () => { mount(); await vi.advanceTimersByTimeAsync(0); }); fetcher.mockClear();
  if (mode === 'version') status.version++;
  else Object.assign(status, { nextRefreshAt: '2026-11-05T11:59:59Z' });
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(fetcher.mock.calls.filter(c => c[0] === '/api/me/home/snapshot')).toHaveLength(1);
});
it('pauses polling while hidden and refreshes on visible restoration', async () => {
  vi.useFakeTimers();
  await act(async () => { mount(); await vi.advanceTimersByTimeAsync(0); }); fetcher.mockClear();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(10000); }); expect(fetcher).not.toHaveBeenCalled();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); });
  expect(fetcher.mock.calls.map(c => c[0])).toEqual(['/api/me/home/status', '/api/reference/affinity-questions', '/api/me/profile/affinity-answers']);
});
it('sign-out during location acquisition prevents enqueue', async () => {
  let done: PositionCallback | undefined; geo.mockImplementation(ok => { done = ok; });
  mount(); await ready(); fireEvent.click(search()); act(() => observer(null));
  await screen.findByRole('button', { name: 'Ingresar' }); await act(async () => done?.(position())); expect(writes()).toHaveLength(0);
});
it('malformed Home fails closed and retry recovers', async () => {
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, o) => String(url) === '/api/me/home/snapshot' ? Promise.resolve(json({})) : original(url, o));
  mount(); await screen.findByRole('alert'); expect(screen.queryByRole('button', { name: 'Buscar chat' })).toBeNull();
  fetcher.mockImplementation(original); refreshView(); await ready(); expect(search()).toBeEnabled();
});
it('terminal authentication loss during Home refresh returns to login', async () => {
  mount(); await ready(); fetcher.mockImplementation(async () => json({ code: 'INVALID_TOKEN' }, 401));
  refreshView();
  await screen.findByRole('button', { name: 'Ingresar' }); expect(auth.signOut).toHaveBeenCalledOnce(); expect(screen.queryByText('Hola, Lucía')).toBeNull();
});
it('failed reconciliation blocks further queue writes', async () => {
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url, o) => {
    if (String(url).endsWith('/queue') && o?.method === 'GET') throw new TypeError();
    return original(url, o);
  });
  mount(); await ready(); fireEvent.click(search()); await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Buscar chat' })).toBeNull(); expect(screen.getByRole('button', { name: 'Consultar estado' })).toBeEnabled(); expect(writes()).toHaveLength(1);
});
it('opens Activity and restores Home heading focus with only the affinity summary reads', async () => {
  home.pendingActions = [{ type: 'VISUAL_REVIEW', matchId: 'v', chatId: null }];
  home.nextSteps = ['SCHEDULING','SECOND_CHAT_AVAILABLE','SECOND_CHAT_SCHEDULED','SECOND_CHAT_EXPIRED','FUTURE'].map(type => ({ type, connectionId: type, matchId: 'm', requiresAction: true }));
  mount(); await ready(); fetcher.mockClear();
  expect(screen.queryByText('Perfil por descubrir')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Ver Actividad' }));
  expect(screen.getByRole('heading', { name: 'Actividad', level: 2 })).toHaveFocus();
  for (const name of ['Requiere tu acción','En curso','Próximamente','Recientes','Otros']) expect(screen.getByRole('region', { name })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Volver a Inicio' }));
  expect(await screen.findByRole('heading', { name: 'Inicio' })).toHaveFocus(); expect(fetcher.mock.calls.map(([url])=>url)).toEqual(affinityPaths);
});
it('can cancel location acquisition, reconcile and ignore a late position', async () => {
  let done: PositionCallback | undefined; geo.mockImplementation(ok => { done = ok; });
  mount(); await ready(); fireEvent.click(search());
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Inicio' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
  await waitFor(() => expect(search()).toBeEnabled());
  await act(async () => done?.(position())); expect(writes()).toHaveLength(0);
  expect(fetcher.mock.calls.some(([url]) => url === '/api/matchmaking/queue')).toBe(true);
});
it('serializes cancellation after an in-flight admission and suppresses duplicates', async () => {
  const original = fetcher.getMockImplementation()!; let admit: ((response: Response) => void) | undefined;
  fetcher.mockImplementation((url, options) => options?.method === 'POST' ? new Promise(resolve => { admit = resolve; }) : original(url, options));
  mount(); await ready(); fireEvent.click(search());
  await screen.findByRole('heading', { name: 'Buscando chat' }); await waitFor(() => expect(admit).toBeDefined());
  const cancel = screen.getByRole('button', { name: 'Cancelar búsqueda' }); fireEvent.click(cancel); fireEvent.click(cancel);
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible();
  expect(writes().map(([, o]) => o?.method)).toEqual(['POST']);
  home.matchmaking.inQueue = true;
  await act(async () => admit?.(json({ userId: 'u', inQueue: true })));
  await waitFor(() => expect(search()).toBeEnabled());
  expect(writes().map(([, o]) => o?.method)).toEqual(['POST','DELETE']); expect(home.matchmaking.inQueue).toBe(false);
});
it('keeps the same search DOM, copy, focus and scroll through admission and pending cancellation', async () => {
  let located: PositionCallback | undefined, admit: ((response: Response) => void) | undefined, queueRead: ((response: Response) => void) | undefined, leave: ((response: Response) => void) | undefined;
  let holdQueue = true;
  geo.mockImplementation(ok => { located = ok; });
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => {
    if (options?.method === 'POST') return new Promise(resolve => { admit = resolve; });
    if (options?.method === 'DELETE') return new Promise(resolve => { leave = resolve; });
    if (url === '/api/matchmaking/queue' && holdQueue) { holdQueue = false; return new Promise(resolve => { queueRead = resolve; }); }
    return original(url, options);
  });
  mount(); await ready(); fireEvent.click(search());
  const heading = screen.getByRole('heading', { name: 'Buscando chat' }), status = screen.getByRole('status');
  const body = status.textContent, container = heading.parentElement, seal = screen.getByRole('img', { name: 'Reals' }), dots = document.querySelector('.search-dots');
  const pulses = Array.from(dots?.children ?? []), cancel = screen.getByRole('button', { name: 'Cancelar b\u00fasqueda' });
  act(() => cancel.focus()); document.documentElement.scrollTop = 41;
  const stable = () => {
    expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBe(heading);
    expect(heading.parentElement).toBe(container); expect(screen.getByRole('status')).toBe(status); expect(status.textContent).toBe(body);
    expect(status).not.toHaveAttribute('aria-label'); expect(screen.getByRole('img', { name: 'Reals' })).toBe(seal);
    expect(document.querySelector('.search-dots')).toBe(dots); expect(dots).toHaveClass('search-dots', { exact: true });
    pulses.forEach((pulse, index) => expect(dots?.children[index]).toBe(pulse));
    expect(document.documentElement.scrollTop).toBe(41); expect(screen.queryByRole('heading', { name: 'Inicio' })).toBeNull();
  };
  stable();
  await act(async () => located?.(position())); await waitFor(() => expect(admit).toBeDefined()); stable(); expect(cancel).toHaveFocus();
  home.matchmaking.inQueue = true; await act(async () => admit?.(json({ userId: 'u', inQueue: true })));
  await waitFor(() => expect(queueRead).toBeDefined()); stable(); expect(cancel).toBeEnabled();
  await act(async () => queueRead?.(json({ userId: 'u', inQueue: true }))); await confirmed(); stable(); expect(cancel).toHaveFocus();
  fireEvent.click(cancel); fireEvent.click(cancel); await waitFor(() => expect(leave).toBeDefined());
  stable(); expect(cancel).toBeDisabled(); expect(writes().map(([, options]) => options?.method)).toEqual(['POST', 'DELETE']);
  home.matchmaking.inQueue = false; await act(async () => leave?.(json({ userId: 'u', inQueue: false })));
  await waitFor(() => expect(search()).toBeEnabled()); expect(container).not.toBeInTheDocument();
  expect(writes()).toHaveLength(2); expect(screen.queryByRole('alert')).toBeNull();
});
it('accepts cancellation during admission reconciliation and keeps searching copy until it finishes', async () => {
  let queueRead: ((response: Response) => void) | undefined; let held = false;
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => {
    if (url === '/api/matchmaking/queue' && options?.method === 'GET' && !held) {
      held = true; return new Promise(resolve => { queueRead = resolve; });
    }
    return original(url, options);
  });
  mount(); await ready(); fireEvent.click(search()); await waitFor(() => expect(queueRead).toBeDefined());
  const cancel = screen.getByRole('button', { name: 'Cancelar búsqueda' });
  expect(cancel).toBeEnabled(); fireEvent.click(cancel); fireEvent.click(cancel);
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible(); expect(cancel).toBeDisabled();
  await act(async () => queueRead?.(json({ userId: 'u', inQueue: true })));
  await waitFor(() => expect(search()).toBeEnabled());
  expect(writes().map(([, options]) => options?.method)).toEqual(['POST','DELETE']); expect(home.matchmaking.inQueue).toBe(false);
});
it('keeps uncertain canceled admission visible even if a later DELETE succeeds', async () => {
  const original = fetcher.getMockImplementation()!; let rejectAdmission: (() => void) | undefined;
  fetcher.mockImplementation((url, options) => options?.method === 'POST' ? new Promise((_resolve, reject) => { rejectAdmission = () => reject(new TypeError()); }) : original(url, options));
  mount(); await ready(); fireEvent.click(search()); await waitFor(() => expect(rejectAdmission).toBeDefined());
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
  await act(async () => rejectAdmission?.()); await screen.findByRole('alert');
  expect(screen.getByRole('heading', { name: 'Revisá tu búsqueda' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Volver a Inicio' })).toBeNull();
  expect(writes().map(([, o]) => o?.method)).toEqual(['POST','DELETE']);
  refreshView(); await waitFor(() => expect(search()).toBeEnabled());
});
it('shows restored queue membership on the dedicated surface', async () => {
  home.matchmaking.inQueue = true; mount(); await ready();
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Ver Actividad' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Buscar chat' })).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Estamos buscando a alguien compatible. Te avisaremos cuando encontremos una persona para conversar.');
});
it('waits for first permission grant and slow acquisition before sending exactly one admission', async () => {
  let granted: PositionCallback | undefined; geo.mockImplementation(ok => { granted = ok; });
  vi.useFakeTimers(); mount(); await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(screen.queryByText('Usamos tu ubicación actual para buscar personas cerca. Puede ser aproximada. El navegador te pedirá permiso al iniciar.')).toBeNull();
  expect(screen.getByText('Una conversación es el comienzo de algo real.')).toBeVisible();
  expect(search()).toBeEnabled();
  fireEvent.click(search());
  await act(async () => { await vi.advanceTimersByTimeAsync(12000); });
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible(); expect(writes()).toHaveLength(0);
  await act(async () => { granted?.(position()); await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible(); expect(writes()).toHaveLength(1); expect(geo).toHaveBeenCalledOnce();
});
it('retries a pre-POST timeout on the same screen with no full Home refresh or duplicate admission', async () => {
  let oldCallback: PositionCallback | undefined;
  const timeout: Geolocation['getCurrentPosition'] = (ok, fail) => { oldCallback = ok; fail?.({ code: 3, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); };
  geo.mockImplementationOnce(timeout).mockImplementationOnce(timeout);
  mount(); await ready(); fetcher.mockClear(); fireEvent.click(search());
  const retry = await screen.findByRole('button', { name: 'Reintentar ubicación' });
  expect(screen.getByRole('alert')).toHaveTextContent('Se agotó el tiempo'); expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  fireEvent.click(retry); fireEvent.click(retry);
  await confirmed(); await act(async () => oldCallback?.(position()));
  expect(geo).toHaveBeenCalledTimes(3); expect(writes()).toHaveLength(1);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/matchmaking/queue','/api/me/home/status','/api/me/profile','/api/matchmaking/queue','/api/me/home']);
});
it.each(['stale','inaccurate','invalid'])('explicit retry after %s asks for a fresh position', async kind => {
  const rejected: Geolocation['getCurrentPosition'] = ok => ok(kind === 'stale' ? position({ timestamp: Date.now() - 900001 }) : position({ coords: { ...position().coords, accuracy: kind === 'inaccurate' ? 5001 : NaN } }));
  geo.mockImplementationOnce(rejected); if (kind === 'inaccurate') geo.mockImplementationOnce(rejected);
  mount(); await ready(); fireEvent.click(search()); const retry = await screen.findByRole('button', { name: 'Reintentar ubicación' });
  expect(writes()).toHaveLength(0); fireEvent.click(retry);
  await confirmed(); expect(geo.mock.calls.at(-1)?.[2]).toMatchObject({ maximumAge: 0, enableHighAccuracy: false }); expect(writes()).toHaveLength(1);
});
it('permission denied has an explicit retry and never retries automatically', async () => {
  geo.mockImplementation((_ok, fail) => fail?.({ code: 1, message: 'sensitive', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
  vi.useFakeTimers(); mount(); await act(async () => { await vi.advanceTimersByTimeAsync(0); }); fireEvent.click(search());
  await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
  expect(screen.getByRole('alert')).toHaveTextContent('Permití el acceso'); expect(geo).toHaveBeenCalledOnce(); expect(writes()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar ubicación' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); }); expect(geo).toHaveBeenCalledTimes(2); expect(writes()).toHaveLength(0);
});
it('canceling a location retry ignores its callback and never enqueues', async () => {
  let done: PositionCallback | undefined;
  const timeout: Geolocation['getCurrentPosition'] = (_ok, fail) => fail?.({ code: 3, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
  geo.mockImplementationOnce(timeout).mockImplementationOnce(timeout).mockImplementation(ok => { done = ok; });
  mount(); await ready(); fireEvent.click(search()); fireEvent.click(await screen.findByRole('button', { name: 'Reintentar ubicación' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
  await waitFor(() => expect(search()).toBeEnabled()); await act(async () => done?.(position())); expect(writes()).toHaveLength(0);
});
it('fallback admits once with actual accuracy and retains the screen while updating confirmation copy', async () => {
  let coarse: PositionCallback | undefined;
  geo.mockImplementationOnce((_ok, fail) => fail?.({ code: 3, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })).mockImplementation(ok => { coarse = ok; });
  mount(); await ready(); fireEvent.click(search()); await waitFor(() => expect(geo).toHaveBeenCalledTimes(2));
  const heading = screen.getByRole('heading', { name: 'Buscando chat' }), status = screen.getByRole('status');
  const waitingSurface = heading.parentElement;
  expect(status).not.toHaveAttribute('aria-label'); expect(writes()).toHaveLength(0);
  await act(async () => coarse?.(position({ coords: { ...position().coords, accuracy: 4200 } }))); await confirmed();
  expect(heading).toHaveTextContent('Buscando chat'); expect(heading.parentElement).toBe(waitingSurface); expect(status).not.toHaveAttribute('aria-label');
  expect(writes()).toHaveLength(1); expect(JSON.parse(String(writes()[0]?.[1]?.body)).accuracyMeters).toBe(4200);
  expect(geo.mock.calls[1]?.[2]?.enableHighAccuracy).toBe(true);
});
it('cancels during the precise fallback and ignores late results from both requests', async () => {
  const callbacks: PositionCallback[] = [];
  geo.mockImplementation((ok, fail, options) => {
    callbacks.push(ok);
    if (!options?.enableHighAccuracy) fail?.({ code: 3, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
  });
  mount(); await ready(); fireEvent.click(search()); await waitFor(() => expect(geo).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' })); await waitFor(() => expect(search()).toBeEnabled());
  await act(async () => callbacks.forEach(ok => ok(position()))); expect(writes()).toHaveLength(0);
});
it('polling keeps location failure guidance but authoritative queue membership supersedes retry', async () => {
  geo.mockImplementation((_ok, fail) => fail?.({ code: 3, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
  vi.useFakeTimers(); mount(); await act(async () => { await vi.advanceTimersByTimeAsync(0); }); fireEvent.click(search());
  await act(async () => { await vi.advanceTimersByTimeAsync(0); }); status.version++;
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByRole('button', { name: 'Reintentar ubicación' })).toBeEnabled(); expect(screen.getByRole('alert')).toHaveTextContent('Se agotó el tiempo');
  home.matchmaking.inQueue = true; status.version++;
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible(); expect(screen.queryByRole('button', { name: 'Reintentar ubicación' })).toBeNull(); expect(writes()).toHaveLength(0);
});
it.each(['poll', 'cancel'])('prepares authoritative new activity after %s', async trigger => {
  installFirstChatBackend();
  const original = fetcher.getMockImplementation()!;
  let historyReady!: () => void;
  fetcher.mockImplementation(async (path, options) => {
    if (String(path).includes('/messages?')) await new Promise<void>(resolve => { historyReady = resolve; });
    return original(path, options);
  });
  home.matchmaking.inQueue = true; vi.useFakeTimers();
  const view = mount(); await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByRole('heading', { name: 'Buscando chat' })).toBeVisible(); fetcher.mockClear();
  home.matchmaking.inQueue = false; home.pendingActions = [{ type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' }]; status.version++;
  if (trigger === 'cancel') {
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
    await act(async () => vi.advanceTimersByTimeAsync(0));
  } else await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByRole('heading', { name: 'Encontramos a alguien' })).toBeVisible();
  expect(document.querySelector('.search-screen')).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('button', { name: 'Cancelar búsqueda' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Primer chat' })).toBeNull();
  act(() => window.dispatchEvent(new PopStateEvent('popstate')));
  expect(screen.getByText('Preparando la conversación…')).toBeVisible();
  await act(async () => historyReady());
  expect(screen.getByRole('region', { name: 'Primer chat' })).toBeVisible();
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes('/messages?'))).toHaveLength(1);
  expect(document.querySelector('.search-screen')).toBeNull(); expect(screen.queryByRole('heading', { name: 'Inicio' })).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => url === (trigger === 'poll' ? '/api/me/home/snapshot' : '/api/me/home'))).toHaveLength(1);
  fetcher.mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(fetcher.mock.calls.some(([url]) => String(url).startsWith('/api/me/home'))).toBe(false);
  view.unmount(); fetcher.mockClear(); await act(async () => { await vi.advanceTimersByTimeAsync(10000); }); expect(fetcher).not.toHaveBeenCalled();
});
it('resets Activity and aborts pending location when authenticated account changes', async () => {
  home.pendingActions = [{ type: 'VISUAL_REVIEW', matchId: 'old', chatId: null }]; mount(); await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Ver Actividad' }));
  home = emptyHome(); profile.displayName = 'Cuenta nueva';
  act(() => observer({ ...user, uid: 'new' }));
  await screen.findByText('Hola, Cuenta nueva'); expect(screen.queryByRole('button', { name: 'Ver Actividad' })).toBeNull();
  let done: PositionCallback | undefined; geo.mockImplementation(ok => { done = ok; }); fireEvent.click(search());
  act(() => observer(null)); await screen.findByRole('button', { name: 'Ingresar' });
  await act(async () => done?.(position())); expect(writes()).toHaveLength(0);
});

function installFirstChatBackend() {
  const original = fetcher.getMockImplementation()!;
  const chat = { id:'c',matchId:'m',chatType:'FIRST_CHAT',status:'ACTIVE',partner:{userId:'them',displayName:'María'},myDecision:'PENDING',partnerDecision:'PENDING',timeoutAt:new Date(Date.now()+600000).toISOString(),inactivityExpiresAt:new Date(Date.now()+300000).toISOString(),serverTime:new Date().toISOString(),guidance:null,audioPolicy:null };
  fetcher.mockImplementation(async(url,options)=>{
    if(url==='/api/matches/m')return json({id:'m',userAId:'u',userBId:'them',state:'CHAT_ACTIVE'});
    if(url==='/api/matches/m/chat')return json(chat);
    if(String(url).startsWith('/api/chats/c/messages'))return json([]);
    if(url==='/api/chats/c/exit-requests')return json([]);
    return original(url,options);
  });
}
it('keeps startup visible until automatic First Chat is ready, then keeps chat on Back',async()=>{
  installFirstChatBackend();home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];
  const original = fetcher.getMockImplementation()!;
  let release!: () => void;
  fetcher.mockImplementation(async (path, options) => {
    if (String(path).includes('/messages?')) await new Promise<void>(resolve => { release = resolve; });
    return original(path, options);
  });
  mount();
  const startup = screen.getByRole('status');
  await waitFor(() => expect(release).toBeDefined());
  expect(startup).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Inicio' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Primer chat' })).toBeNull();
  await act(async () => release());
  await screen.findByRole('region',{name:'Primer chat'});
  expect(startup).not.toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Reals'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Cerrar sesión'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Volver a Inicio'})).toBeNull();
  act(()=>window.dispatchEvent(new PopStateEvent('popstate')));
  expect(screen.getByRole('region',{name:'Primer chat'})).toBeVisible();
});
it('reports a match from hidden polling without navigation, then acknowledges only after visible successful chat load', async () => {
  installFirstChatBackend();
  const ordinary = fetcher.getMockImplementation()!;
  const first = { type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' };
  const existing = { type: 'SCHEDULING', matchId: 'other', connectionId: 'other', requiresAction: false };
  home.nextSteps = [existing];
  let releaseHome: (() => void) | undefined, holdHome = false, failChat = true;
  fetcher.mockImplementation(async (url, options) => {
    if (url === '/api/me/home/pending') return json({ version: status.version, serverTime: status.serverTime, pendingActions: [first], nextSteps: [existing], passiveNotices: [] });
    if (url === '/api/me/home/snapshot' && holdHome) await new Promise<void>(done => { releaseHome = done; });
    if (url === '/api/matches/m/chat' && failChat) return json({}, 503);
    return ordinary(url, options);
  });
  mount(); await ready();
  const heading = screen.getByRole('heading', { name: 'Inicio' });
  heading.focus();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  status.version++;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(30_000); });
  expect(document.title).toBe('(1) Reals');
  expect(screen.queryByRole('region', { name: 'Primer chat' })).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url === '/api/matches/m')).toBe(false);
  holdHome = true; home.pendingActions = [first];
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByRole('heading', { name: 'Inicio' })).toBe(heading);
  expect(heading).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Ver Actividad' })).toHaveAccessibleDescription('1 novedad');
  expect(releaseHome).toBeDefined();
  await act(async () => releaseHome?.());
  expect(screen.queryByRole('region', { name: 'Primer chat' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Encontramos a alguien' })).toBeVisible();
  expect(document.title).toBe('(1) Reals');
  expect(screen.getByRole('alert')).toHaveTextContent(/actualizar el chat/);
  expect(document.querySelector('.search-screen')).toHaveAttribute('aria-busy', 'false');
  failChat = false;
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })));
  expect(screen.getByRole('heading', { name: 'María' })).toBeVisible();
  expect(document.title).toBe('Reals');
});

it('does not automatically open an operational first chat loaded while hidden', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  installFirstChatBackend(); home.pendingActions = [{ type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' }];
  mount(); await ready();
  expect(fetcher.mock.calls.some(([url]) => url === '/api/matches/m')).toBe(false);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(await screen.findByRole('heading', { name: 'María' })).toBeVisible();
});

it('holds automatic first-chat entry while the foreground verifies a match loaded hidden and now invalidated', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  installFirstChatBackend();
  home.pendingActions = [{ type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' }];
  mount(); await ready();
  const ordinary = fetcher.getMockImplementation()!;
  let release: (() => void) | undefined;
  fetcher.mockImplementation(async (url, options) => {
    if (url === '/api/me/home/snapshot') await new Promise<void>(resolve => { release = resolve; });
    return ordinary(url, options);
  });
  home.pendingActions = []; status.version++;
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(release).toBeDefined());
  expect(fetcher.mock.calls.some(([url]) => url === '/api/matches/m')).toBe(false);
  await act(async () => release?.());
  expect(screen.getByRole('heading', { name: 'Inicio' })).toBeVisible();
  expect(fetcher.mock.calls.some(([url]) => url === '/api/matches/m')).toBe(false);
});

it('uses the same category filter for Activity cards, the Home count and the tab title', async () => {
  const preferences = { ...freshPreferences(), records: [] };
  savePreferences('u', setActivityPreference(preferences, 'VISUAL_REVIEW', false));
  home.pendingActions = [{ type: 'VISUAL_REVIEW', matchId: 'visual', partner: { displayName: 'Ana' } }];
  home.nextSteps = [{ type: 'SCHEDULING', matchId: 'schedule', connectionId: 'connection', requiresAction: true }];
  mount(); await ready();
  const activity = screen.getByRole('button', { name: 'Ver Actividad' });
  expect(activity).toHaveAccessibleDescription('1 novedad');
  expect(document.title).toBe('(1) Reals');
  fireEvent.click(activity);
  expect(screen.getByRole('button', { name: /Descubrí el perfil/ })).not.toHaveTextContent('Nuevo');
  expect(screen.getAllByText('Nuevo')).toHaveLength(1);
});

it('keeps Web preferences through sign-out and relogin without requesting Android preferences', async () => {
  mount(); await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
  const toggle = await screen.findByRole('switch', { name: 'Revisión visual disponible' });
  expect(toggle).toBeChecked(); fireEvent.click(toggle);
  expect(loadPreferences('u').categories).toMatchObject({ FIRST_CHAT: true, VISUAL_REVIEW: false });
  act(() => observer(null)); await screen.findByRole('button', { name: 'Ingresar' });
  act(() => observer(user)); await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Notificaciones' }));
  expect(await screen.findByRole('switch', { name: 'Revisión visual disponible' })).not.toBeChecked();
  expect(screen.getByRole('switch', { name: 'Primer chat disponible' })).toBeChecked();
  expect(fetcher.mock.calls.filter(([url]) => url === '/api/me/notification-preferences')).toEqual([]);
});
it('sign-out removes pending chat and aborts its resources',async()=>{
  installFirstChatBackend();home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];mount();await screen.findByRole('heading',{name:'María'});
  act(()=>observer(null));await screen.findByRole('button',{name:'Ingresar'});expect(screen.queryByRole('region',{name:'Primer chat'})).toBeNull();
});
it('authenticated identity replacement reloads chat ownership before rendering messages',async()=>{
  installFirstChatBackend();home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];mount();await screen.findByRole('heading',{name:'María'});
  home=emptyHome();profile.displayName='Cuenta nueva';act(()=>observer({...user,uid:'new'}));await screen.findByText('Hola, Cuenta nueva');expect(screen.queryByRole('region',{name:'Primer chat'})).toBeNull();
});

it.each(['CHAT_ABANDONED','CHAT_EXPIRED'])('hides terminal %s from every Home surface and prevents reopening after polling',async code=>{
  installFirstChatBackend();
  const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url,options)=>url==='/api/matches/m/chat'?Promise.resolve(json({code},409)):original(url,options));
  home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'},{type:'VISUAL_REVIEW',matchId:'other',chatId:null,partner:{displayName:'Otra persona'}}];
  home.activeInteractionsSummary.activeInitialCount=2;
  vi.useFakeTimers();mount();await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  expect(screen.getByRole('heading',{name:'Inicio'})).toBeVisible();
  expect(screen.getAllByText(code==='CHAT_ABANDONED'?'El chat se cerró por inactividad.':'El chat venció.')).toHaveLength(1);
  expect(screen.queryByRole('region',{name:'Prioridad ahora'})).toBeNull();
  const before=fetcher.mock.calls.filter(([url])=>url==='/api/matches/m/chat').length;
  status.version++;await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
  fireEvent.click(screen.getByRole('button',{name:'Ver Actividad'}));
  expect(screen.queryByRole('button',{name:'Abrir primer chat'})).toBeNull();
  expect(screen.getByText('Descubrí el perfil de Otra persona')).toBeVisible();
  expect(document.body.textContent).not.toContain('Tenés una conversación inicial');
  expect(fetcher.mock.calls.filter(([url])=>url==='/api/matches/m/chat')).toHaveLength(before);
});
it.each(['CHAT_ABANDONED','CHAT_EXPIRED'])('retires terminal %s copy on Search without losing backend notices or stale-chat suppression',async code=>{
  installFirstChatBackend();const base=fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url,options)=>url==='/api/matches/m/chat'?Promise.resolve(json({code},409)):base(url,options));
  home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];home.passiveNotices=[{type:'OTHER_NOTICE'}];mount();
  const message=code==='CHAT_ABANDONED'?'El chat se cerró por inactividad.':'El chat venció.';await screen.findByText(message);await ready();
  const chatReads=fetcher.mock.calls.filter(([url])=>url==='/api/matches/m/chat').length;
  fireEvent.click(search());await confirmed();expect(screen.queryByText(message)).toBeNull();status.version++;
  await act(async()=>document.dispatchEvent(new Event('visibilitychange')));expect(screen.queryByText(message)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Cancelar búsqueda'}));await waitFor(()=>expect(search()).toBeEnabled());
  expect(screen.queryByText(message)).toBeNull();expect(screen.getByText('Hay novedades sobre tus interacciones. Revisá las opciones disponibles en Actividad.')).toBeVisible();
  expect(fetcher.mock.calls.filter(([url])=>url==='/api/matches/m/chat')).toHaveLength(chatReads);
});
it.each(['dismiss','management','activity'])('retires completion copy on %s navigation',async action=>{
  installFirstChatBackend();const base=fetcher.getMockImplementation()!;fetcher.mockImplementation((url,options)=>url==='/api/matches/m/chat'?Promise.resolve(json({code:'CHAT_EXPIRED'},409)):base(url,options));
  home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'},{type:'VISUAL_REVIEW',matchId:'other',chatId:null}];mount();await screen.findByText('El chat venció.');await ready();
  const dismiss=screen.getByRole('button',{name:'Ocultar aviso del chat'});expect(dismiss.querySelector('svg')).not.toBeNull();expect(dismiss.textContent).toBe('');
  fireEvent.click(screen.getByRole('button',{name:action==='dismiss'?'Ocultar aviso del chat':action==='management'?'Afinidades':'Ver Actividad'}));expect(screen.queryByText('El chat venció.')).toBeNull();
  if(action!=='dismiss'){act(()=>window.dispatchEvent(new PopStateEvent('popstate')));await ready();expect(screen.queryByText('El chat venció.')).toBeNull();}
});
it.each(['home','search'])('keeps %s controls, DOM and focus unchanged during an unchanged foreground status check',async surface=>{
  if(surface==='search')home.matchmaking.inQueue=true;mount();await ready();await act(async()=>{});
  const button=surface==='home'?search():screen.getByRole('button',{name:'Cancelar búsqueda'}),root=button.closest('.home');act(()=>button.focus());
  expect(button).toHaveFocus();const base=fetcher.getMockImplementation()!;let done:((response:Response)=>void)|undefined;fetcher.mockClear();
  fetcher.mockImplementation((url,options)=>url==='/api/me/home/status'?new Promise(r=>{done=r;}):base(url,options));
  fireEvent(document,new Event('visibilitychange'));await waitFor(()=>expect(done).toBeDefined());
  expect(root).toHaveAttribute('aria-busy','false');expect(button).toBeEnabled();expect(button).toHaveFocus();expect(button.closest('.home')).toBe(root);expect(screen.queryByText('Actualizando Inicio…')).toBeNull();
  await act(async()=>done?.(json(status)));expect(button).toHaveFocus();expect(button).toBeEnabled();expect(fetcher.mock.calls.map(c=>c[0])).toEqual(surface==='search'?['/api/me/home/status']:['/api/me/home/status', ...affinityPaths]);
});
it('reconciles a changed foreground Home version and routes Search to the authoritative First Chat',async()=>{
  installFirstChatBackend();home.matchmaking.inQueue=true;mount();await ready();
  home.matchmaking.inQueue=false;home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];status.version++;
  fireEvent(document,new Event('visibilitychange'));await screen.findByRole('heading',{name:'María'});expect(screen.queryByRole('heading',{name:'Buscando chat'})).toBeNull();expect(screen.queryByRole('button',{name:'Cerrar sesión'})).toBeNull();
});
it('recovers a failed foreground read with the same version without hiding existing Home',async()=>{
  mount();await ready();const base=fetcher.getMockImplementation()!;fetcher.mockImplementationOnce(()=>Promise.reject(new TypeError('Synthetic offline')));
  fireEvent(document,new Event('visibilitychange'));await screen.findByRole('alert');expect(screen.getByText('Hola, Lucía')).toBeVisible();expect(search()).toBeDisabled();
  fetcher.mockImplementation(base);fireEvent(document,new Event('visibilitychange'));await waitFor(()=>expect(search()).toBeEnabled());expect(screen.queryByRole('alert')).toBeNull();
});
it('foreground restoration does not clear an uncertain search mutation or replay admission',async()=>{
  const base=fetcher.getMockImplementation()!;fetcher.mockImplementation((url,options)=>{if(options?.method==='POST'){home.matchmaking.inQueue=true;return Promise.reject(new TypeError('Synthetic uncertain admission'));}return base(url,options);});
  mount();await ready();fireEvent.click(search());await screen.findByRole('alert');const cancel=screen.getByRole('button',{name:'Cancelar búsqueda'});expect(cancel).toBeDisabled();
  await act(async()=>document.dispatchEvent(new Event('visibilitychange')));expect(cancel).toBeDisabled();expect(writes()).toHaveLength(1);expect(screen.getByRole('alert')).toBeVisible();
});
it.each(['network','http'])('transient %s failure preserves a valid First Chat and Activity opening',async failure=>{
  installFirstChatBackend();const original=fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url,options)=>url==='/api/matches/m/chat'?(failure==='network'?Promise.reject(new TypeError()):Promise.resolve(json({code:'SERVICE_UNAVAILABLE'},503))):original(url,options));
  home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];mount();await screen.findByRole('alert');
  const retry = screen.getByRole('button', { name: 'Reintentar' });
  expect(screen.queryByRole('region', { name: 'Primer chat' })).toBeNull();
  act(() => window.dispatchEvent(new PopStateEvent('popstate')));
  expect(retry).toBeVisible();
  fetcher.mockImplementation(original);
  fireEvent.click(retry);
  expect(await screen.findByRole('heading', { name: 'María' })).toBeVisible();
});
it('terminal suppression is not inherited by a new authenticated identity',async()=>{
  installFirstChatBackend();const original=fetcher.getMockImplementation()!;let closed=true;
  fetcher.mockImplementation((url,options)=>closed&&url==='/api/matches/m/chat'?Promise.resolve(json({code:'CHAT_ABANDONED'},409)):original(url,options));
  home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];mount();await screen.findByText('El chat se cerró por inactividad.');await ready();
  closed=false;act(()=>observer({...user,uid:'new-account'}));await screen.findByRole('heading',{name:'María'});
});
it('an active chat reconciles terminal state and suppresses stale Activity',async()=>{
  installFirstChatBackend();const original=fetcher.getMockImplementation()!;let closed=false;
  fetcher.mockImplementation((url,options)=>closed&&url==='/api/matches/m/chat'?Promise.resolve(json({code:'CHAT_ABANDONED'},409)):original(url,options));
  home.pendingActions=[{type:'FIRST_CHAT',matchId:'m',chatId:'c'}];mount();await screen.findByRole('region',{name:'Primer chat'});
  fireEvent.change(await screen.findByRole('textbox',{name:'Mensaje'}),{target:{value:'Borrador pendiente'}});
  closed=true;act(()=>window.dispatchEvent(new Event('online')));await screen.findByText('El chat se cerró por inactividad.');await ready();
  expect(screen.queryByRole('button',{name:'Cerrar sesión'})).toBeNull();
  expect(screen.queryByRole('region',{name:'Primer chat'})).toBeNull();
});

it('waits for all parallel projections before installing the reconciled Home', async () => {
  mount(); await ready(); const original = fetcher.getMockImplementation()!;
  let finish!: (response: Response) => void;
  fetcher.mockImplementation((url, options) => url === '/api/me/home/snapshot' ? new Promise(done => { finish = done; }) : original(url, options));
  fetcher.mockClear(); refreshView();
  await waitFor(() => expect(finish).toBeDefined());
  expect(fetcher.mock.calls.some(([url]) => url === '/api/me/home/snapshot')).toBe(true); expect(screen.getByText('Hola, Lucía')).toBeVisible();
  await act(async () => finish(json(snapshotSample(home, profile, status)))); await ready(); expect(search()).toBeEnabled();
});
it('browser Back dismisses sign-out and restores the owned Account entry', async () => {
  mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Cuenta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' })); expect(screen.getByRole('dialog')).toBeVisible();
  const restored = vi.fn(); window.addEventListener('popstate', restored);
  try { act(() => history.back()); await waitFor(() => expect(restored).toHaveBeenCalledTimes(2)); }
  finally { window.removeEventListener('popstate', restored); }
  expect(screen.queryByRole('dialog')).toBeNull(); expect(history.state.trail.at(-1)).toBe('account'); expect(auth.signOut).not.toHaveBeenCalled();
});

function refreshView() {
  const recovery = screen.queryByRole('button', { name: /^(Reintentar|Consultar estado)$/ });
  if (recovery) fireEvent.click(recovery);
  else { status.version++; act(() => document.dispatchEvent(new Event('visibilitychange'))); }
}

it('retains loaded affinity card content across a foreground refresh', async () => {
  mount(); await ready(); await waitFor(() => expect(screen.queryByText('Cargando afinidades…')).toBeNull());
  const card = screen.getByRole('button', { name: 'Afinidades' }), account = screen.getByRole('button', { name: 'Cuenta' });
  const content = card.textContent;
  const base = fetcher.getMockImplementation()!; let finish!: (value: Response) => void;
  fetcher.mockImplementation((url, options) => url === '/api/reference/affinity-questions' ? new Promise(resolve => { finish = resolve; }) : base(url, options));
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(finish).toBeDefined());
  expect(card.textContent).toBe(content); expect(screen.getByRole('button', { name: 'Cuenta' })).toBe(account);
});

it('keeps startup visible and Home noninteractive until the first projection resolves', async () => {
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => url === '/api/me/home/snapshot' ? new Promise(() => {}) : base(url, options));
  mount(); const startup = screen.getByRole('status');
  await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url === '/api/me/home/snapshot')).toBe(true));
  expect(startup).toBeVisible();
  expect(startup).toHaveTextContent('Preparando Reals…');
  expect(document.querySelector('.home-placeholder')).not.toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Inicio' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cuenta' })).toBeNull();
});

it('opens visual review only from its card, retains Home and restores Activity with Back/Forward', async () => {
 home.pendingActions = [{type:'VISUAL_REVIEW',matchId:'visual'}];
 const base = fetcher.getMockImplementation()!;
 fetcher.mockImplementation((path,options)=> path === '/api/matches/visual' ? Promise.resolve(json({id:'visual',userAId:'u',userBId:'them',state:'VISUAL_PHASE'})) : path === '/api/matches/visual/visual-profile' ? Promise.resolve(json(visualProfile())) : base(path,options));
 mount();await ready();expect(screen.queryByRole('heading',{name:'Perfil por descubrir'})).toBeNull();
 const retained = document.querySelector('.home');
 fireEvent.click(screen.getByRole('button',{name:'Ver Actividad'}));fireEvent.click(screen.getByRole('button',{name:/Descubrí el perfil/}));
 await screen.findByRole('heading',{name:'María'});expect(history.state.matchId).toBe('visual');
 fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));await screen.findByRole('heading',{name:'Actividad'});expect(document.querySelector('.home')).toBe(retained);
 act(()=>history.forward());await screen.findByRole('heading',{name:'María'});
 act(()=>history.back());await screen.findByRole('heading',{name:'Actividad'});
 expect(fetcher.mock.calls.some(([path])=>String(path).includes('personal-message'))).toBe(false);
});

it.each(['priority','activity'])('joins Second Chat directly from %s once, preserving history and never joining on Home render',async origin=>{
 const now=Date.now(),item=homeSecondFixture(),second=item.secondChat!;
 Object.assign(second,{availableAt:new Date(now-60000).toISOString(),entryClosesAt:new Date(now+7*60000).toISOString(),expiresAt:new Date(now+120*60000).toISOString()});
 home.nextSteps=[{...item,partner:{displayName:'Ana'}}];
 const statusResponse={...secondFixture(),scheduledAt:second.availableAt,onTimeUntil:new Date(now+60000).toISOString(),entryClosesAt:second.entryClosesAt,absoluteExpiresAt:second.expiresAt,serverTime:new Date(now).toISOString(),myAttendanceStatus:'PENDING',myJoinedAt:null,chatId:null,chatStatus:'AVAILABLE',canJoin:true,canRequestMutualCompletion:false};
 const base=fetcher.getMockImplementation()!;
 fetcher.mockImplementation((path,options)=>{
  if(String(path).endsWith('/second-chat/join')) { Object.assign(statusResponse,{myAttendanceStatus:'LATE',myJoinedAt:new Date(now).toISOString(),canJoin:false,chatId:'c',chatStatus:'ACTIVE',partnerAttendanceStatus:'PENDING'}); return Promise.resolve(json(statusResponse)); }
  if(path==='/api/chats/c')return Promise.resolve(json({...secondChatResponse(),timeoutAt:second.expiresAt,expiresAt:second.expiresAt}));
  if(String(path).startsWith('/api/chats/c/messages?'))return Promise.resolve(json([]));
  return path==='/api/matches/m'?Promise.resolve(json({id:'m',userAId:'u',userBId:'them'})):path==='/api/connections/connection/second-chat/status'?Promise.resolve(json(statusResponse)):base(path,options);
 });
 mount();await ready();if(origin==='activity') fireEvent.click(screen.getByRole('button',{name:'Ver Actividad'}));const action=screen.getByRole('button',{name:origin==='priority'?/Entrar al chat/:'Entrar al segundo chat'}),length=history.length,push=vi.spyOn(history,'pushState');
 expect(fetcher.mock.calls.some(([path])=>String(path).includes('/second-chat/'))).toBe(false);
 act(()=>{action.click();action.click();});await screen.findByRole('region',{name:'Segundo chat'});await waitFor(()=>expect(fetcher.mock.calls.filter(([path])=>String(path).endsWith('/second-chat/join'))).toHaveLength(1));
 expect(history.length).toBeLessThanOrEqual(length+1);expect(push).toHaveBeenCalledOnce();push.mockRestore();expect(history.state.trail.at(-1)).toBe('second-chat');expect(await screen.findByRole('heading',{name:'Ana'})).toBeVisible();expect(await screen.findByRole('textbox',{name:'Mensaje'})).toBeEnabled();expect(screen.queryByRole('alert')).toBeNull();expect(fetcher.mock.calls.filter(([path])=>String(path).endsWith('/second-chat/status'))).toHaveLength(1);expect(fetcher.mock.calls.filter(([path])=>String(path).endsWith('/second-chat/join'))).toHaveLength(1);
});

it.each([[false,true],[true,true],[false,false],[true,false]])('keeps Scheduling labels metadata-bound with ownSubmitted=%s and partnerPending=%s',async(ownSubmitted,_partnerPending)=>{
 // partnerPending is known only to this test scenario, never supplied by Home.
 home.nextSteps=[{type:'SCHEDULING',connectionId:'connection',matchId:'m',requiresAction:!ownSubmitted,createdAt:new Date(Date.now()-60000).toISOString(),schedulingExpiresAt:new Date(Date.now()+60000).toISOString()}];
 mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Ver Actividad'}));expect(screen.getByRole('button',{name:ownSubmitted?'Ver coordinación':'Elegir horarios'})).toBeEnabled();expect(screen.queryByText('Esperando respuesta.')).not.toBeInTheDocument();expect(fetcher.mock.calls.some(([path])=>String(path).includes('/proposals'))).toBe(false);
});

it('opens loaded affinities silently and keeps content on delayed failure', async () => {
  mount(); await ready(); await waitFor(() => expect(screen.queryByText('Cargando afinidades…')).toBeNull());
  const base = fetcher.getMockImplementation()!; let finish!: (value: Response) => void;
  fetcher.mockImplementation((url, options) => url === '/api/reference/affinity-questions' ? new Promise(resolve => { finish = resolve; }) : base(url, options));
  fireEvent.click(screen.getByRole('button', { name: 'Afinidades' }));
  await screen.findByRole('heading', { name: 'Preguntas de afinidad' });
  expect(screen.queryByText('Actualizando afinidades…')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reintentar consulta' })).toBeNull();
  const content = screen.getByText('No hay preguntas disponibles por ahora.');
  expect(document.querySelector('.affinities')).toHaveAttribute('aria-busy', 'false');
  await act(async () => finish(new Response('{}', { status: 503 })));
  await screen.findByRole('alert'); expect(content).toBeVisible();
  expect(screen.getByRole('button', { name: 'Reintentar consulta' })).toBeEnabled();
});

it('returns to the same first chat draft and safety controls after deferring a rejected approval', async () => {
  installFirstChatBackend();
  home.pendingActions = [{ type: 'FIRST_CHAT', matchId: 'm', chatId: 'c' }];
  let pending = false;
  const doc = { type: 'TERMS_OF_USE', version: 'v1', requiredAction: 'ACCEPTED', url: 'https://example.com/terms' };
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (path, options) => {
    if (path === '/api/me/bootstrap') return json(bootstrapSample({ id: 'u', status: 'ACTIVE' }, profile,
      { requirementsSatisfied: !pending, documents: [{ ...doc, satisfied: !pending }] }, { documents: [doc] }));
    if (path === '/api/me/legal-status') return json({ requirementsSatisfied: !pending, documents: [{ ...doc, satisfied: !pending }] });
    if (path === '/api/legal/documents/current') return json({ documents: [doc] });
    if (path === '/api/matches/m/chat-decision') { pending = true; return json({ code: 'LEGAL_ACTION_REQUIRED' }, 409); }
    return base(path, options);
  });
  mount(fetcher);
  const draft = await screen.findByRole('textbox', { name: 'Mensaje' });
  await waitFor(() => expect(draft).toBeEnabled());
  fireEvent.change(draft, { target: { value: 'Borrador de prueba' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aprobar chat' }));
  const defer = await screen.findByRole('button', { name: 'Ahora no' });
  await waitFor(() => expect(defer).toBeEnabled());
  fireEvent.click(defer);
  expect(await screen.findByRole('textbox', { name: 'Mensaje' })).toBe(draft);
  expect(draft).toHaveValue('Borrador de prueba');
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Salida consensuada' })).toBeEnabled());
  expect(screen.getByRole('menuitem', { name: 'Reportar por seguridad' })).toBeEnabled();
  expect(fetcher.mock.calls.filter(([, options]) => options?.method === 'POST').map(([path]) => path)).toEqual(['/api/matches/m/chat-decision']);
});

it('reconciles a rejected queue admission and gates the next explicit search from the refreshed legal snapshot', async () => {
  let pending = false;
  const doc = { type: 'PRIVACY_NOTICE', version: 'v1', requiredAction: 'ACKNOWLEDGED', url: 'https://reals-web.pages.dev/legal/privacy/v1/document.html' };
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (path, options) => {
    if (path === '/api/me/bootstrap') return json(bootstrapSample({ id: 'u', status: 'ACTIVE' }, profile,
      { requirementsSatisfied: !pending, documents: [{ ...doc, satisfied: !pending }] }, { documents: [doc] }));
    if (path === '/api/me/legal-status') return json({ requirementsSatisfied: !pending, documents: [{ ...doc, satisfied: !pending }] });
    if (path === '/api/legal/documents/current') return json({ documents: [doc] });
    if (path === '/api/matchmaking/queue' && options?.method === 'POST') {
      pending = true;
      return json({ code: 'LEGAL_ACTION_REQUIRED' }, 409);
    }
    return base(path, options);
  });
  mount(fetcher);
  await ready();
  fireEvent.click(search());
  const defer = await screen.findByRole('button', { name: 'Ahora no' });
  await waitFor(() => expect(defer).toBeEnabled());
  fireEvent.click(defer);
  await waitFor(() => expect(search()).toBeEnabled());
  fireEvent.click(search());
  expect(await screen.findByRole('button', { name: 'Leer documento' })).toBeVisible();
  expect(geo).toHaveBeenCalledTimes(1);
  expect(writes()).toHaveLength(1);
});

const affinityPaths = ['/api/reference/affinity-questions','/api/me/profile/affinity-answers'];
const affinityReads = () => fetcher.mock.calls.map(([url]) => String(url)).filter(url => affinityPaths.includes(url));
async function resumeTab() {
  const visibility = vi.spyOn(document,'visibilityState','get');
  visibility.mockReturnValue('hidden');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  visibility.mockReturnValue('visible');
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
}
it('reads affinities once on visible Home and questionnaire entry and skips Account resume',async()=>{
  mount();await ready();expect(affinityReads()).toEqual(affinityPaths);
  fireEvent.click(screen.getByRole('button',{name:'Cuenta'}));fetcher.mockClear();
  await resumeTab();expect(affinityReads()).toEqual([]);
  fireEvent.click(screen.getByRole('button',{name:'Volver a Inicio'}));
  await waitFor(()=>expect(affinityReads()).toEqual(affinityPaths));
  fetcher.mockClear();fireEvent.click(screen.getByRole('button',{name:'Afinidades'}));
  await screen.findByRole('heading',{name:'Preguntas de afinidad'});expect(affinityReads()).toEqual(affinityPaths);
  fetcher.mockClear();await resumeTab();expect(affinityReads()).toEqual(affinityPaths);
});
it('reuses the confirmed questionnaire snapshot when returning Home from Afinidades',async()=>{
  mount();await ready();
  fetcher.mockClear();fireEvent.click(screen.getByRole('button',{name:'Afinidades'}));
  await screen.findByRole('heading',{name:'Preguntas de afinidad'});expect(affinityReads()).toEqual(affinityPaths);
  fetcher.mockClear();fireEvent.click(screen.getByRole('button',{name:'Volver a Inicio'}));
  await screen.findByRole('button',{name:'Afinidades'});
  await act(async()=>{await Promise.resolve();});
  expect(affinityReads()).toEqual([]);
  // A later resume still revalidates.
  await resumeTab();expect(affinityReads()).toEqual(affinityPaths);
});
it.each(['healthy','failed Home','denied scheduling'] as const)('guards scheduling re-entry during a delayed %s return',async mode=>{
  home.nextSteps=[{type:'SCHEDULING',connectionId:'c',matchId:'m',requiresAction:true}];
  const n=negotiation(),snapshot={connection:{id:'c',matchId:'m',userAId:'u',userBId:'them',state:'SCHEDULING_PHASE',
    schedulingExpiresAt:n.schedulingExpiresAt,createdAt:time,updatedAt:time},negotiation:n,availability:availability(),proposals:[],serverTime:time};
  const base=fetcher.getMockImplementation()!;
  let holdHome=false,holdScheduling=false,denied=false,homeSignal:AbortSignal|null|undefined;
  let finishHome!:(r:Response)=>void,finishScheduling!:(r:Response)=>void;
  fetcher.mockImplementation((url,options)=>{
    if(url==='/api/me/home' && holdHome){homeSignal=options?.signal;return new Promise(resolve=>{finishHome=resolve;});}
    if(url==='/api/connections/c/scheduling-snapshot'){
      if(holdScheduling)return new Promise(resolve=>{finishScheduling=resolve;});
      return Promise.resolve(denied?json({code:'USER_PAIR_BLOCKED'},409):json(snapshot));
    }
    return base(url,options);
  });
  mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Ver Actividad'}));fetcher.mockClear();
  await resumeTab();expect(affinityReads()).toEqual([]);
  fireEvent.click(screen.getByRole('button',{name:'Elegir horarios'}));
  await screen.findByRole('heading',{name:'Proponé tus horarios'});
  denied=mode==='denied scheduling';await resumeTab();expect(affinityReads()).toEqual([]);
  holdHome=true;
  fireEvent.click(screen.getAllByRole('button',{name:'Volver a Actividad'})[0]!);
  const entry=await screen.findByRole('button',{name:'Elegir horarios'});
  await waitFor(()=>expect(finishHome).toBeDefined());
  expect(screen.getByRole('button',{name:'Ver perfil'})).toBeDisabled();
  if(denied){expect(entry).toBeDisabled();await act(async()=>finishHome(json(emptyHome())));expect(entry).not.toBeInTheDocument();return;}
  if(mode==='failed Home'){
    await act(async()=>finishHome(json({},503)));await screen.findByRole('alert');expect(entry).toBeDisabled();return;
  }
  expect(entry).toBeEnabled();holdScheduling=true;fireEvent.click(entry);
  await waitFor(()=>expect(finishScheduling).toBeDefined());
  expect(homeSignal?.aborted).toBe(true);
  const obsolete=emptyHome();obsolete.pendingActions=[{type:'FIRST_CHAT',matchId:'obsolete',chatId:'old',requiresAction:true}];
  await act(async()=>finishHome(json(obsolete)));
  expect(screen.getByRole('heading',{name:'Coordinar horarios'})).toBeVisible();
  expect(screen.queryByRole('button',{name:'Enviar horarios'})).toBeNull();
  await act(async()=>finishScheduling(json(snapshot)));
  expect(screen.getByRole('heading',{name:'Proponé tus horarios'})).toBeVisible();
  expect(affinityReads()).toEqual([]);
});

it.each(['signout', 'hidden', 'decision', 'expired'])('owns the delayed queue-to-chat snapshot through %s', async change => {
  installFirstChatBackend();
  const original = fetcher.getMockImplementation()!;
  let finishExits!: () => void;
  let firstRead = true;
  fetcher.mockImplementation(async (url, options) => {
    if (url === '/api/chats/c/exit-requests' && firstRead) {
      firstRead = false;
      await new Promise<void>(resolve => { finishExits = resolve; });
    }
    if (url === '/api/matches/m/chat' && change === 'decision') {
      const response = await original(url, options);
      return json({ ...await response.json(), partnerDecision: 'APPROVED' });
    }
    if (url === '/api/matches/m' && change === 'expired') return json({ code: 'CHAT_EXPIRED' },409);
    return original(url, options);
  });
  home.matchmaking.inQueue = true;
  mount(); await confirmed();
  home.matchmaking.inQueue = false;
  home.pendingActions = [{type:'FIRST_CHAT', matchId:'m', chatId:'c'}]; status.version++;
  fireEvent(document, new Event('visibilitychange'));
  if (change === 'expired') {
    expect(await screen.findByText('El chat venció.')).toBeVisible();
    expect(fetcher.mock.calls.filter(([url]) => url === '/api/matches/m')).toHaveLength(1);
    return;
  }
  await waitFor(() => expect(finishExits).toBeDefined());
  expect(screen.getByRole('heading', {name:'Encontramos a alguien'})).toBeVisible();
  if (change === 'signout') act(() => observer(null));
  const visibility = vi.mocked(Object.getOwnPropertyDescriptor(document,'visibilityState')!.get!);
  if (change === 'hidden') {
    visibility.mockReturnValue('hidden'); fireEvent(document,new Event('visibilitychange'));
  }
  await act(async () => finishExits());
  if (change === 'signout') {
    expect(screen.getByRole('button',{name:'Ingresar'})).toBeEnabled();
    expect(screen.queryByRole('region',{name:'Primer chat'})).toBeNull();
    return;
  }
  if (change === 'hidden') {
    expect(screen.queryByRole('region',{name:'Primer chat'})).toBeNull();
    visibility.mockReturnValue('visible'); fireEvent(document,new Event('visibilitychange'));
  }
  expect(await screen.findByRole('heading',{name:'María'})).toBeVisible();
  if (change === 'decision') {
    expect(screen.getByRole('button',{name:'No aprobar'})).toBeEnabled();
    expect(screen.queryByRole('textbox',{name:'Mensaje'})).toBeNull();
  }
});
it('waits for both cancellation lanes and both projection reads before enabling Home', async () => {
  home.matchmaking.inQueue = true;
  mount(); await ready();
  const original = fetcher.getMockImplementation()!;
  const pending = new Map<string, (response: Response) => void>();
  fetcher.mockImplementation((url, options) => {
    const path = String(url).slice(4);
    if (['/matchmaking/queue', '/me/home/status', '/me/profile', '/me/home'].includes(path)) {
      return new Promise(resolve => pending.set(options?.method + ' ' + path, resolve));
    }
    return original(url, options);
  });
  const cancel = screen.getByRole('button', { name: 'Cancelar búsqueda' });
  fireEvent.click(cancel); fireEvent.click(cancel);
  await waitFor(() => expect([...pending.keys()].sort()).toEqual(['DELETE /matchmaking/queue', 'GET /me/home/status']));
  await act(async () => pending.get('GET /me/home/status')!(json(status)));
  expect(pending.size).toBe(2);
  home.matchmaking.inQueue = false;
  await act(async () => pending.get('DELETE /matchmaking/queue')!(json({ userId: 'u', inQueue: false })));
  expect([...pending.keys()].slice(2).sort()).toEqual(['GET /me/home', 'GET /me/profile']);
  await act(async () => pending.get('GET /me/home')!(json(home)));
  expect(cancel).toBeDisabled();
  await act(async () => pending.get('GET /me/profile')!(json(profile)));
  await waitFor(() => expect(search()).toBeEnabled());
  expect(writes()).toHaveLength(1);
});

it.each([{ userId: 'u', inQueue: true }, { userId: 'other', inQueue: false }, { userId: 'u' }])(
  'fully reconciles an ambiguous DELETE acknowledgement %j and requires explicit recovery', async ack => {
    home.matchmaking.inQueue = true;
    mount(); await ready();
    const original = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((url, options) => {
      if (options?.method === 'DELETE') {
        home.matchmaking.inQueue = false;
        return Promise.resolve(json(ack));
      }
      return original(url, options);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
    await screen.findByRole('alert');
    expect(fetcher.mock.calls.some(([url, options]) => url === '/api/matchmaking/queue' && options?.method === 'GET')).toBe(true);
    refreshView(); await waitFor(() => expect(search()).toBeEnabled());
    expect(writes()).toHaveLength(1);
  },
);

it('verifies and retains concurrent queue re-entry after an acknowledged cancellation', async () => {
  home.matchmaking.inQueue = true;
  mount(); await ready();
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((url, options) => options?.method === 'DELETE'
    ? Promise.resolve(json({ userId: 'u', inQueue: false })) : original(url, options));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar búsqueda' }));
  await confirmed();
  expect(fetcher.mock.calls.some(([url, options]) => url === '/api/matchmaking/queue' && options?.method === 'GET')).toBe(true);
  expect(writes()).toHaveLength(1);
});

it('routes a restored Telegram return through bootstrap and the Account loading boundary exactly once', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const state = 's'.repeat(43);
  vi.stubEnv('VITE_PHONE_VERIFICATION_ENABLED', 'true');
  vi.stubEnv('VITE_PHONE_TELEGRAM_ENABLED', 'true');
  try {
    sessionStorage.setItem('reals:telegram-attempt', JSON.stringify({ attemptId: id, owner: JSON.stringify(['u', 1000]),
      deadline: Date.now() + 60000, stateHash: createHash('sha256').update(state).digest('hex') }));
    window.realsTelegramReturn = '?code=synthetic&state=' + state;
    captureReturn();
    auth.phoneVerification = vi.fn();
    auth.authenticationContext = async () => ({ provider: 'password', authTime: 1000 });
    const base = fetcher.getMockImplementation()!;
    const status = { available: true, availableProviders: ['TELEGRAM'], verified: false, supportedCountries: ['AR'], recentAuthenticationRequired: false,
      recentAuthenticationMaxAgeSeconds: 300, attemptTtlSeconds: 600 };
    const exchange = '/api/me/phone-verification/telegram/attempts/' + id + '/completion';
    fetcher.mockImplementation(async (url, init) => {
      if (url === '/api/me/phone-verification') return json(status);
      if (url === exchange) return json({ ...status, verified: true, provider: 'TELEGRAM', verifiedAt: new Date().toISOString(), countryCode: 'AR', lastDigits: '42' });
      return base(url, init);
    });
    const api = new ApiClient(withEmptyLegalCatalog(fetcher)).withAppCheck(async () => 'fixture');
    render(<StrictMode><App firebase={{ service: auth, localVerification: false }} api={api}/></StrictMode>);
    expect(await screen.findByText('Tu número quedó verificado.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(screen.getByText('Número verificado')).toBeVisible();
    expect(fetcher.mock.calls.filter(([url]) => url === exchange)).toHaveLength(1);
  } finally { vi.unstubAllEnvs(); captureReturn(); }
});

it('shares the Account read with the phone destination and hands confirmed benefits back to Home', async () => {
  auth.phoneVerification = vi.fn();
  const original = fetcher.getMockImplementation()!;
  const statusRead = vi.fn(() => json({ verified:false, publicBadgeEnabled:true, available:true, supportedCountries:['AR'], provider:null, verifiedAt:null, countryCode:null, lastDigits:null, recentAuthenticationRequired:false, recentAuthenticationMaxAgeSeconds:300, attemptTtlSeconds:600 }));
  fetcher.mockImplementation((path, options) => path === '/api/me/phone-verification' ? Promise.resolve(statusRead()) : original(path, options));
  mount(); await ready();
  const verify = await screen.findByRole('button', {name:'Verificar mi número'});
  expect(statusRead).toHaveBeenCalledTimes(1);
  fireEvent.click(verify);
  expect(await screen.findByRole('button', {name:'Verificar número'})).toBeEnabled();
  fireEvent.click(screen.getByRole('button', {name:'Volver a Inicio'}));
  await screen.findByRole('button', {name:'Verificar mi número'});
  expect(statusRead).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', {name:'Cuenta'}));
  fireEvent.click(await screen.findByRole('button', {name:/Verificación telefónica.*Sin verificar/}));
  expect(await screen.findByRole('button', {name:'Verificar número'})).toBeEnabled();
  act(() => history.back());
  await waitFor(() => expect(screen.getByRole('button', {name:/Verificación telefónica.*Sin verificar/})).toHaveFocus());
  expect(statusRead).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole('button', {name:'Volver a Inicio'}));
  await ready();
  await screen.findByRole('button', {name:'Verificar mi número'});
  expect(statusRead).toHaveBeenCalledTimes(3);
});

it('omits the Home phone read when verification has no Web provider', async () => {
  mount(); await ready();
  expect(screen.queryByRole('button', { name:'Verificar mi número' })).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url === '/api/me/phone-verification')).toBe(false);
});
