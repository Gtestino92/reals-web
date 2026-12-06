import { Profiler } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Home } from './Home';
import { emptyHome, homeStatus } from './fixtures';
import { homeSecondFixture } from './secondHome.fixtures';
import { secondHarness } from '../chat/secondFixtures';
import type { Activity } from './contracts';

// Deterministic advisory clocks: only Date is faked, timers and promises stay real.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-13T12:12:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const live = (connectionId: string, matchId: string, chatId: string, name: string): Activity & { partner: { displayName: string } } => {
  const item = homeSecondFixture();
  Object.assign(item.secondChat!, { chatId, chatStatus: 'ACTIVE', myAttendanceStatus: 'ON_TIME' });
  return { ...item, type: 'SECOND_CHAT_AVAILABLE', connectionId, matchId, partner: { displayName: name } };
};
// Raw backend Home payloads, as the API returns them.
type Deferred = { promise: Promise<unknown>; resolve: (home: unknown) => void; reject: (error: unknown) => void };
const deferred = (): Deferred => { let resolve!: Deferred['resolve'], reject!: Deferred['reject']; const promise = new Promise<unknown>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

function harness() {
  const h = secondHarness(), home = emptyHome(), base = h.request.getMockImplementation()!;
  const items = [live('connection', 'm', 'c', 'Ana'), live('other', 'm2', 'c2', 'Bea')] as const;
  home.nextSteps = [...items];
  let gate: Deferred | null = null, failStatus = false;
  const profile = () => ({ id: 'p', userId: h.controller.snapshot.account?.id, status: 'ACTIVE', displayName: 'Usuario' });
  h.request.mockImplementation(async (...args) => {
    const path = args[0];
    if (path === '/me/home/snapshot' || path === '/me/home') {
      const data = gate ? await gate.promise : structuredClone(home);
      return path === '/me/home' ? data : { home: data, profile: profile(), statusBefore: homeStatus(), nextRefreshAt: null, reconciled: true };
    }
    if (path === '/me/home/status') { if (failStatus) throw new Error('offline'); return homeStatus(); }
    if (path === '/me/profile') return profile();
    if (path === '/reference/affinity-questions') return { categories: [], questions: [] };
    if (path === '/me/profile/affinity-answers') return [];
    return base(...args);
  });
  // Inspects every committed frame (Profiler onRender runs in the commit phase, before passive
  // effects such as clock updates): the obsolete urgent row must never be visible in any frame.
  const seen: string[] = [];
  const probe = () => document.querySelectorAll('.home-priority-row').forEach(row => { if (row.textContent && !row.closest('[hidden]')) seen.push(row.textContent); });
  return { ...h, home, items, seen, probe, hold: () => { gate = deferred(); return gate; }, failStatus: () => { gate = null; failStatus = true; } };
}
const finish = (h: ReturnType<typeof harness>, endedReason = 'SECOND_CHAT_MUTUAL_COMPLETION') =>
  Object.assign(h.status, { chatStatus: 'FINISHED', endedReason, endedAt: h.status.serverTime, readOnlyUntil: '2026-11-15T12:12:00Z', activeResolutionRequest: null });
const readOnly = (item: Activity): Activity => ({ ...item, type: 'SECOND_CHAT_READ_ONLY', secondChat: { ...item.secondChat!, chatStatus: 'FINISHED', readOnlyUntil: '2026-11-15T12:12:00Z' } });

async function openRestored(h: ReturnType<typeof harness>, role: 'responder' | 'initiator') {
  h.status.activeResolutionRequest = { id: 'r', type: 'MUTUAL_COMPLETION', status: 'PENDING', requesterUserId: role === 'responder' ? 'them' : 'me', responderUserId: role === 'responder' ? 'me' : 'them', referenceMessageId: null, createdAt: h.status.serverTime, expiresAt: '2026-11-13T12:13:00Z' };
  render(<Profiler id="home" onRender={h.probe}><Home controller={h.controller}/></Profiler>);
  await screen.findByRole('textbox', { name: 'Mensaje' });
  expect(history.state.trail).toEqual(['home', 'second-chat']);
  h.seen.length = 0; // Only the protected transition is under test from here.
}
async function complete(h: ReturnType<typeof harness>, role: 'responder' | 'initiator') {
  if (role === 'responder') {
    const base = h.request.getMockImplementation()!;
    h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/decision')) finish(h); return base(...args); });
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar el chat' }));
  } else {
    finish(h);
    // The initiator's next ordinary status sample (here a foreground revalidation) confirms it.
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  }
}

it.each(['responder', 'initiator'] as const)('%s: mutual completion returns Home automatically without the obsolete urgent card, then reconciles in place', async role => {
  const h = harness(); await openRestored(h, role);
  const gate = h.hold();
  await complete(h, role);
  // First visible Home frame: concise notice, unrelated urgent activity intact, obsolete one absent.
  const notice = await screen.findByText('Finalizaron el chat de común acuerdo.');
  expect(notice).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Segundo chat' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Volver a Inicio' })).toBeNull();
  const priority = screen.getByRole('region', { name: 'Prioridad ahora' });
  expect(within(priority).getByText(/con Bea ya empezó/)).toBeInTheDocument();
  expect(within(priority).queryByText(/con Ana/)).toBeNull();
  expect(history.state.trail).toEqual(['home']);
  // No redundant history read after the confirming status.
  expect(h.request.mock.calls.filter(c => c[0].includes('/messages?')).length).toBeLessThanOrEqual(1);
  // Reconciliation installs the retained read-only history in place.
  await act(async () => { gate.resolve({ ...structuredClone(h.home), nextSteps: [readOnly(h.items[0]), h.items[1]] }); });
  fireEvent.click(await screen.findByRole('button', { name: 'Ver Actividad' }));
  expect(await screen.findByText(/Disponible solo para lectura/)).toBeInTheDocument();
  expect(h.seen.some(text => text.includes('con Ana'))).toBe(false);
});

it('an outdated snapshot after confirmation, or a failed reconciliation, cannot re-expose the confirmed-terminal card', async () => {
  const h = harness(); await openRestored(h, 'responder');
  const gate = h.hold();
  await complete(h, 'responder');
  await screen.findByText('Finalizaron el chat de común acuerdo.');
  // The backend may still advertise the stale live entry once.
  await act(async () => { gate.resolve(structuredClone(h.home)); });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Buscar chat' })).toBeInTheDocument());
  expect(within(screen.getByRole('region', { name: 'Prioridad ahora' })).getByText(/con Bea/)).toBeInTheDocument();
  h.failStatus();
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(await screen.findByText(/No pudimos actualizar Inicio/)).toBeInTheDocument();
  expect(h.seen.some(text => text.includes('con Ana'))).toBe(false);
  expect(screen.queryByText(/Tu segundo chat con Ana/)).toBeNull();
});

it.each(['equal', 'after'] as const)('background absolute expiry (%s deadline) never shows the stale urgent card on the first visible Home frame', async when => {
  const h = harness(); await openRestored(h, 'initiator');
  const gate = h.hold();
  vi.setSystemTime(new Date(when === 'equal' ? '2026-11-13T14:00:00Z' : '2026-11-13T14:05:00Z'));
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(await screen.findByText('El segundo chat venció.')).toBeVisible();
  // The retained snapshot is still stale (ACTIVE): only the fresh advisory clock classifies it.
  expect(screen.queryByText(/Tu segundo chat con Ana/)).toBeNull();
  expect(h.seen.some(text => text.includes('con Ana'))).toBe(false);
  await act(async () => { gate.resolve(structuredClone(h.home)); });
});

it('Back and Forward never reopen the retired live session', async () => {
  const h = harness(); await openRestored(h, 'responder');
  await complete(h, 'responder');
  await screen.findByText('Finalizaron el chat de común acuerdo.');
  const owner = history.state.owner;
  fireEvent(window, new PopStateEvent('popstate', { state: { owner, trail: ['home', 'second-chat'], connectionId: 'connection', matchId: 'm' } }));
  expect(screen.queryByRole('region', { name: 'Segundo chat' })).toBeNull();
  expect(history.state.trail).toEqual(['home']);
  expect(h.request.mock.calls.filter(c => c[0].endsWith('/join'))).toHaveLength(0);
});

it('browser Back while the partner profile is open closes the profile and keeps the live chat entry', async () => {
  const h = harness(); const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => args[0] === '/matches/m/visual-profile' ? { myPersonalMessageSubmitted: false, partnerPersonalMessageSubmitted: false, partnerPersonalMessageRead: false, decisionRequiresPartnerPersonalMessageRead: false, profileId: 'pp', displayName: 'Ana', age: 30, bio: null, visualExpiresAt: null, photos: [], affinityIndicators: [], profileQuestions: [] } : base(...args));
  await openRestored(h, 'responder');
  const input = screen.getByRole('textbox', { name: 'Mensaje' });
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' }));
  await screen.findByRole('heading', { name: 'Ana, 30' });
  const owner = history.state.owner;
  await act(async () => { fireEvent(window, new PopStateEvent('popstate', { state: { owner, trail: ['home'] } })); });
  expect(screen.queryByRole('heading', { name: 'Ana, 30' })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(screen.queryByRole('button', { name: 'Buscar chat' })).toBeNull();
});
