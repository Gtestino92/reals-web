import { AttestationDiagnostic } from '../auth/attestation';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { SecondChat } from './SecondChat';
import { SecondChatSession } from './SecondChatSession';
import { secondHarness } from './secondFixtures';

beforeEach(() => localStorage.clear());
type Harness = ReturnType<typeof secondHarness>;
const posts = (h: Harness) => h.request.mock.calls.filter(c => c[2] === 'POST' && c[0].endsWith('/messages'));
function mount(h: Harness, partnerName: string | null = 'María') {
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me', partnerName);
  const view = render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName={partnerName} restoredSession={session} onHome={vi.fn()}/>);
  return { session, view };
}
const ready = async () => screen.findByRole('textbox', { name: 'Mensaje' });

it('suppresses positive quota during an audio reservation and restores reconciled quota', async () => {
  vi.stubGlobal('MediaRecorder', Object.assign(function MediaRecorder() {}, { isTypeSupported: () => true }));
  const previous = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true, value: { getUserMedia: vi.fn() }
  });
  const h = secondHarness();
  h.status.audioPolicy = { ...h.status.audioPolicy!, remainingMessages: 2 };
  const { session, view } = mount(h);

  try {
    const input = await ready();
    expect(screen.getByText('Te quedan 2 audios disponibles.')).toBeVisible();
    fireEvent.change(input, { target: { value: 'Borrador conservado' } });

    let reservation: ReturnType<typeof session.reserveAudio> = null;
    act(() => { reservation = session.reserveAudio(null); });
    expect(reservation).not.toBeNull();
    expect(screen.queryByText('Te quedan 2 audios disponibles.')).toBeNull();
    expect(input).toHaveValue('Borrador conservado');

    act(() => { reservation!.abandon(); });
    expect(await screen.findByText('Te quedan 2 audios disponibles.')).toBeVisible();

    h.status.audioPolicy = { ...h.status.audioPolicy!, remainingMessages: 1 };
    await act(async () => { await session.refresh(); });

    expect(screen.getByText('Te queda 1 audio disponible.')).toBeVisible();
    expect(screen.queryByText('Te quedan 2 audios disponibles.')).toBeNull();
    expect(input).toHaveValue('Borrador conservado');
    expect(h.request.mock.calls.some(c => c[2] === 'POST')).toBe(false);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    if (previous) Object.defineProperty(navigator, 'mediaDevices', previous);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
  }
});

it('presents absolute expiry in minutes then seconds without changing the expiry lifecycle', async () => {
  const h = secondHarness();
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me', 'María');
  const onHome = vi.fn();
  await session.refresh();

  const deadline = Date.parse(h.status.absoluteExpiresAt);
  const clock = vi.spyOn(session, 'now', 'get').mockReturnValue(deadline - 601000);
  // Hold server reconciliation so the local countdown can be inspected.
  const refresh = vi.spyOn(session, 'refresh').mockResolvedValue(undefined);
  const chat = () => <SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="María" restoredSession={session} onHome={onHome}/>;
  const view = render(chat());

  try {
    await ready();
    expect(screen.queryByRole('timer')).toBeNull();
    refresh.mockClear();

    const cases = [
      [600000, '10 minutos'],
      [120000, '2 minutos'],
      [61000, '2 minutos'],
      [60001, '2 minutos'],
      [60000, '60 segundos'],
      [59000, '59 segundos'],
      [2000, '2 segundos'],
      [1000, '1 segundo'],
      [1, '1 segundo'],
    ] as const;

    for (const [remainingMillis, copy] of cases) {
      clock.mockReturnValue(deadline - remainingMillis);
      view.rerender(chat());
      const timer = screen.getByRole('timer');
      expect(timer).toHaveTextContent(`El segundo chat termina en ${copy}.`);
      expect(timer).toHaveAttribute('aria-live', 'off');
    }

    expect(refresh).not.toHaveBeenCalled();
    expect(onHome).not.toHaveBeenCalled();

    // Keep the view mounted only to inspect its existing expiry feedback.
    const deferExpiry = vi.spyOn(session, 'checkAbsoluteExpiry').mockImplementation(() => {});
    try {
      clock.mockReturnValue(deadline);
      view.rerender(chat());
      expect(screen.queryByRole('timer')).toBeNull();
      const notice = screen.getByText('El plazo local terminó. Actualizando el estado del servidor…');
      expect(notice).toHaveAttribute('role', 'status');
      expect(notice).toHaveAttribute('aria-live', 'polite');
      expect(session.getSnapshot().status?.chatStatus).toBe('ACTIVE');
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      deferExpiry.mockRestore();
    }

    // The real session still owns the unchanged local-expiry Home return.
    act(() => session.checkAbsoluteExpiry());
    expect(onHome).toHaveBeenCalledOnce();
    expect(onHome).toHaveBeenCalledWith('El segundo chat venció.');
    expect(h.request.mock.calls.some(call => call[2] === 'POST')).toBe(false);
  } finally {
    view.unmount();
    refresh.mockRestore();
    clock.mockRestore();
  }
});

it('shows one restrained loading status with the header, then the chat, without a skeleton', async () => {
  const h = secondHarness(); mount(h);
  const region = screen.getByRole('region', { name: 'Segundo chat' });
  expect(region).toHaveAttribute('aria-busy', 'true');
  expect(within(region).getByRole('heading', { name: 'María', level: 2 })).toBeVisible();
  expect(within(region).getAllByRole('status')).toHaveLength(1);
  expect(within(region).getByRole('status')).toHaveTextContent('Cargando el segundo chat…');
  expect(document.querySelector('.second-chat-skeleton')).toBeNull();
  await ready();
  expect(screen.queryByText('Cargando el segundo chat…')).toBeNull();
});

it('an initial failure replaces the loader with a recoverable error, never an indefinite loader', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/status')) throw new ApiError('network', 0, 'NETWORK'); return base(...args); });
  mount(h);
  expect(await screen.findByRole('alert')).toHaveTextContent('Revisá tu conexión y usá Reintentar.');
  expect(screen.queryByText('Cargando el segundo chat…')).toBeNull();
  h.request.mockImplementation(base);
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await ready()).toBeEnabled(); expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps the presented chat mounted during an explicit Join instead of returning to the full loader', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  Object.assign(h.status, { chatId: null, chatStatus: 'AVAILABLE', canJoin: true, myAttendanceStatus: 'PENDING' });
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/join')) await gate; return base(...args); });
  mount(h);
  const join = await screen.findByRole('button', { name: 'Entrar al segundo chat' });
  const heading = screen.getByRole('heading', { name: 'María', level: 2 });
  fireEvent.click(join);
  expect(join).toHaveTextContent('Entrando…'); expect(join).toHaveAttribute('aria-busy', 'true'); expect(join).toBeDisabled();
  expect(screen.queryByText('Cargando el segundo chat…')).toBeNull();
  await act(async () => release());
  expect(await ready()).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'María', level: 2 })).toBe(heading);
});

it('keeps the composer, draft, focus and reply mounted through temporary restrictions and disables every send path', async () => {
  const h = secondHarness(), { session } = mount(h);
  const input = await ready();
  fireEvent.change(input, { target: { value: 'Borrador en curso' } }); input.focus();
  const send = screen.getByRole('button', { name: 'Enviar mensaje' });
  const expectRestricted = () => {
    expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
    expect(input).toBeVisible(); expect(input).toHaveValue('Borrador en curso'); expect(input).toHaveFocus();
    expect(send).toBeDisabled(); expect(input.closest('form')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeDisabled(); // a new recording cannot start; one in progress is kept (AudioComposer writeUnverified)
    fireEvent.keyDown(input, { key: 'Enter' }); fireEvent.submit(input.closest('form')!); fireEvent.click(send);
    expect(posts(h)).toHaveLength(0);
  };
  // A persisted PENDING completion request past its deadline is non-blocking (Backend accepts the next
  // message and times it out): writing stays available and the obsolete decision is withdrawn.
  h.status.activeResolutionRequest = { id: 'r', type: 'MUTUAL_COMPLETION', status: 'PENDING', requesterUserId: 'them', responderUserId: 'me', referenceMessageId: null, createdAt: '2026-11-13T12:10:00Z', expiresAt: '2026-11-13T12:11:00Z' };
  await act(async () => { await session.refresh(); });
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input); expect(input).toHaveValue('Borrador en curso'); expect(input).toHaveFocus();
  expect(send).toBeEnabled(); expect(input.closest('form')).not.toHaveAttribute('aria-busy', 'true');
  expect(screen.getByText('La solicitud venció.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Finalizar el chat' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Seguir conversando' })).toBeNull();
  expect(screen.queryByText('Verificando el estado del chat…')).toBeNull();
  // An elapsed no-show claim still waits for authoritative status.
  h.status.activeResolutionRequest = null;
  h.status.activeNoShowClaim = { id: 'n', type: 'PARTNER_NO_SHOW', status: 'PENDING', requesterUserId: 'them', responderUserId: 'me', referenceMessageId: null, createdAt: '2026-11-13T12:10:00Z', expiresAt: '2026-11-13T12:11:00Z' };
  await act(async () => { await session.refresh(); });
  expectRestricted();
  // An elapsed inactivity window shows a concise verification status in the composer.
  h.status.activeNoShowClaim = null; h.status.inactivityClosesAt = '2026-11-13T12:11:00Z';
  await act(async () => { await session.refresh(); });
  expectRestricted();
  expect(screen.getByText('Verificando el estado del chat…')).toBeVisible();
  // Polling keeps the same restricted state without remounting.
  await act(async () => { await session.poll(); });
  expectRestricted();
  // The server resolves the window: writing resumes with the same draft. No resolution was synthesized.
  h.status.inactivityClosesAt = null;
  await act(async () => { await session.refresh(); });
  expect(input).toHaveValue('Borrador en curso'); expect(send).toBeEnabled();
  expect(screen.queryByText('Verificando el estado del chat…')).toBeNull();
  expect(h.request.mock.calls.some(c => c[2] === 'POST' && /decision|timeout|resolution/.test(c[0]))).toBe(false);
});

it.each([
  [new ApiError('network'), 'Revisá tu conexión'],
  [new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, new AttestationDiagnostic('provider')), 'reCAPTCHA'],
] as const)('keeps the draft through a transient failure and recovers in place', async (failure, guidance) => {
  const h = secondHarness(), base = h.request.getMockImplementation()!, { session } = mount(h);
  const input = await ready();
  fireEvent.change(input, { target: { value: 'Sigo escribiendo' } });
  h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/status')) throw failure; return base(...args); });
  await act(async () => { await session.refresh(); });
  expect(screen.getByRole('alert')).toHaveTextContent(guidance);
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input); expect(input).toHaveValue('Sigo escribiendo');
  expect(screen.getByRole('button', { name: 'Enviar mensaje' })).toBeDisabled();
  h.request.mockImplementation(base);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })); });
  expect(screen.queryByRole('alert')).toBeNull(); expect(input).toHaveValue('Sigo escribiendo');
  expect(screen.getByRole('button', { name: 'Enviar mensaje' })).toBeEnabled();
});

it('never shows the completion cooldown notice while the cooldown still gates the proposal', async () => {
  const h = secondHarness(); h.status.mutualCompletionCooldownUntil = '2026-11-13T12:30:00Z';
  mount(h); await ready();
  expect(screen.queryByText(/Podrás volver a proponer/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  expect(screen.queryByRole('menuitem', { name: 'Finalizar de común acuerdo' })).toBeNull();
});

it('restores completion and inactivity controls from the next poll once Backend reports them beside an elapsed request (B1-W)', async () => {
  const h = secondHarness();
  Object.assign(h.status, { canRequestMutualCompletion: false, lastMessageSenderId: 'me', inactivityClaimableAt: '2026-11-13T12:11:00Z', inactivityClosesAt: '2026-11-13T12:30:00Z',
    activeResolutionRequest: { id: 'r', type: 'MUTUAL_COMPLETION', requesterUserId: 'them', responderUserId: 'me', status: 'PENDING', createdAt: '2026-11-13T12:11:30Z', expiresAt: '2026-11-13T12:12:30Z', referenceMessageId: null } });
  const { session } = mount(h); await ready();
  expect(screen.getByRole('button', { name: 'Finalizar el chat' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'María no respondió' })).toBeNull();
  // The request elapsed; the lifecycle job has not persisted the timeout yet, and Backend reports both actions.
  Object.assign(h.status, { serverTime: '2026-11-13T12:12:31Z', canRequestMutualCompletion: true, canClaimPartnerInactivity: true });
  await act(async () => { await session.poll(); });
  expect(screen.getByText('La solicitud venció.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Finalizar el chat' })).toBeNull();
  expect(screen.getByRole('button', { name: 'María no respondió' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  expect(screen.getByRole('menuitem', { name: 'Finalizar de común acuerdo' })).toBeVisible();
  expect(h.request.mock.calls.some(c => c[2] === 'POST' && /completion-requests|inactivity-claims|decision/.test(c[0]))).toBe(false);
});

it('persists the completion coachmark acknowledgement per account and chat across remounts', async () => {
  const h = secondHarness(); h.status.canRequestMutualCompletion = false;
  const first = mount(h); await ready();
  expect(screen.queryByText(/Ya podés proponer finalizar/)).toBeNull();
  h.status.canRequestMutualCompletion = true;
  await act(async () => { await first.session.refresh(); });
  expect(screen.getByText(/Ya podés proponer finalizar/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
  expect(screen.queryByText(/Ya podés proponer finalizar/)).toBeNull();
  expect(JSON.parse(localStorage.getItem('reals.second-chat.completion-coachmark.v1.me')!)).toEqual(['c']);
  // A later transition in the same view, or after a remount, does not show it again.
  h.status.canRequestMutualCompletion = false; await act(async () => { await first.session.refresh(); });
  h.status.canRequestMutualCompletion = true; await act(async () => { await first.session.refresh(); });
  expect(screen.queryByText(/Ya podés proponer finalizar/)).toBeNull();
  first.view.unmount();
  h.status.canRequestMutualCompletion = false;
  const second = mount(h); await ready();
  h.status.canRequestMutualCompletion = true; await act(async () => { await second.session.refresh(); });
  expect(screen.queryByText(/Ya podés proponer finalizar/)).toBeNull();
});

it('shows the completion coachmark again after remount when it was never acknowledged', async () => {
  const h = secondHarness(); h.status.canRequestMutualCompletion = false;
  const first = mount(h); await ready();
  h.status.canRequestMutualCompletion = true; await act(async () => { await first.session.refresh(); });
  expect(screen.getByText(/Ya podés proponer finalizar/)).toBeVisible();
  first.view.unmount(); h.status.canRequestMutualCompletion = false;
  const second = mount(h); await ready();
  h.status.canRequestMutualCompletion = true; await act(async () => { await second.session.refresh(); });
  expect(screen.getByText(/Ya podés proponer finalizar/)).toBeVisible();
  expect(localStorage.getItem('reals.second-chat.completion-coachmark.v1.me')).toBeNull();
});
