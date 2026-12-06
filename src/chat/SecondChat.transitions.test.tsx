import { Profiler, useLayoutEffect, useSyncExternalStore } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '../auth/api';
import { SecondChat } from './SecondChat';
import { SecondChatSession } from './SecondChatSession';
import { secondHarness } from './secondFixtures';

afterEach(() => vi.restoreAllMocks());
function delay() {
  let release!: () => void;
  const until = new Promise<void>(resolve => { release = resolve; });
  return { until, release };
}
const request = (h: ReturnType<typeof secondHarness>, overrides: Partial<NonNullable<typeof h.status.activeResolutionRequest>> = {}) => ({
  id: 'created', type: 'MUTUAL_COMPLETION' as const, status: 'PENDING' as const, requesterUserId: 'me', responderUserId: 'them', referenceMessageId: null,
  createdAt: h.status.serverTime, expiresAt: new Date(Date.parse(h.status.serverTime) + 60000).toISOString(), ...overrides,
});
const openCompletion = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Finalizar de común acuerdo' }));
  return screen.getByRole('dialog');
};

// 13 — completion request presentation
it('never commits the completion dialog together with the created request banner', async () => {
  const h = secondHarness(), pending = delay(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) {
      await pending.until;
      h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = request(h);
    }
    return base(...args);
  });
  const frames: string[] = [];
  const record = () => {
    const dialog = !!document.querySelector('dialog'), banner = !!screen.queryByRole('heading', { name: 'Cierre propuesto' });
    frames.push(dialog && banner ? 'both' : dialog ? 'dialog' : banner ? 'banner' : 'none');
  };
  render(<Profiler id="chat" onRender={record}><SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={vi.fn()}/></Profiler>);
  const dialog = await openCompletion();
  const send = within(dialog).getByRole('button', { name: 'Enviar solicitud' });
  fireEvent.click(send); fireEvent.click(send);
  // Stable while pending: no optimistic close, no banner yet.
  expect(within(dialog).getByRole('status')).toHaveTextContent('Enviando solicitud…');
  expect(screen.queryByRole('heading', { name: 'Cierre propuesto' })).toBeNull();
  await act(async () => pending.release());
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Cierre propuesto' })).toBeVisible());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(frames).not.toContain('both');
  expect(h.request.mock.calls.filter(([path, , method]) => method === 'POST' && path.endsWith('/completion-requests'))).toHaveLength(1);
});

it('closes the completion dialog when the acknowledgement reports another authoritative outcome', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) {
      // A 2xx status where the partner's request already exists: ours was not created.
      h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = request(h, { id: 'theirs', requesterUserId: 'them', responderUserId: 'me' });
    }
    return base(...args);
  });
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={vi.fn()}/>);
  fireEvent.click(within(await openCompletion()).getByRole('button', { name: 'Enviar solicitud' }));
  expect(await screen.findByRole('heading', { name: 'Te propusieron finalizar' })).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Cierre propuesto' })).toBeNull();
});

it('keeps a rejected completion request inside its dialog and dismisses that feedback with it', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) throw new ApiError('backend', 409, 'SECOND_CHAT_COMPLETION_NOT_AVAILABLE');
    return base(...args);
  });
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={vi.fn()}/>);
  const dialog = await openCompletion();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar solicitud' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('No pudimos confirmar la acción');
  expect(screen.getByRole('dialog')).toBe(dialog);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  // The dismissed failure does not reappear outside its dialog.
  expect(screen.queryByText(/No pudimos confirmar la acción/)).toBeNull();
});

// 14 — safety dialog ownership
it('navigates Home during the commit that retires the chat after a safety report', async () => {
  const h = secondHarness();
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  const order: string[] = [];
  // Re-renders in the same commit as the chat; its layout effect runs after the chat's.
  function Probe() {
    const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
    useLayoutEffectProbe(state.returnHome, order);
    return null;
  }
  const onHome = vi.fn(() => { order.push('home'); });
  render(<><SecondChat controller={h.controller} connectionId="connection" matchId="m" restoredSession={session} onHome={onHome}/><Probe/></>);
  fireEvent.click(await screen.findByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reportar por seguridad' }));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirmar' })).toHaveTextContent('Confirmar'));
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Detalle' }), { target: { value: 'Conducta inapropiada' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
  await waitFor(() => expect(onHome).toHaveBeenCalledOnce());
  expect(onHome).toHaveBeenCalledWith(expect.stringContaining('Recibimos tu reporte'), expect.objectContaining({ connectionId: 'connection', matchId: 'm' }));
  // The retiring commit navigates before its layout phase ends, never from a later passive effect.
  expect(order.slice(order.indexOf('home'), order.indexOf('home') + 2)).toEqual(['home', 'layout:retired']);
});
function useLayoutEffectProbe(returnHome: string | null, order: string[]) {
  useLayoutEffect(() => { if (returnHome) order.push('layout:retired'); }, [returnHome, order]);
}

it('ignores a late safety verification after the dialog was dismissed', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!, verification = delay();
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={vi.fn()}/>);
  await screen.findByRole('textbox', { name: 'Mensaje' });
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/status')) await verification.until;
    return base(...args);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Reportar por seguridad' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Verificando…' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Volver' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => verification.release());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('status', { name: /Verificando/ })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBeEnabled();
});

// 15 — leave warnings distinguish authoritative transitions from user navigation
const unloadPrevented = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };

it('returns Home after confirmed mutual completion without any leave warning, even with a draft', async () => {
  const h = secondHarness(), onHome = vi.fn(), confirm = vi.spyOn(window, 'confirm');
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" restoredSession={session} onHome={onHome}/>);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Mensaje' }), { target: { value: 'Borrador sin enviar' } });
  expect(unloadPrevented()).toBe(true);
  Object.assign(h.status, { chatStatus: 'FINISHED', endedReason: 'SECOND_CHAT_MUTUAL_COMPLETION', endedAt: h.status.serverTime, readOnlyUntil: null });
  await act(async () => { await session.refresh(); });
  await waitFor(() => expect(onHome).toHaveBeenCalledOnce());
  expect(confirm).not.toHaveBeenCalled();
  expect(unloadPrevented()).toBe(false);
});

it('keeps leave protection for ordinary navigation with a draft and with pending delivery', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!, held = delay(), confirm = vi.spyOn(window, 'confirm');
  h.request.mockImplementation(async (...args) => {
    if (args[2] === 'POST' && args[0].endsWith('/messages')) await held.until;
    return base(...args);
  });
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={vi.fn()}/>);
  const input = await screen.findByRole('textbox', { name: 'Mensaje' });
  fireEvent.change(input, { target: { value: 'Hola' } });
  expect(unloadPrevented()).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));
  await waitFor(() => expect(input).toHaveValue(''));
  // The draft became a pending delivery: still protected.
  expect(unloadPrevented()).toBe(true);
  await act(async () => held.release());
  expect(confirm).not.toHaveBeenCalled();
});

it('returns Home after confirmed mutual completion with uncertain delivery, carrying the outcome without a warning', async () => {
  const h = secondHarness(), onHome = vi.fn(), confirm = vi.spyOn(window, 'confirm'), base = h.request.getMockImplementation()!;
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  h.request.mockImplementation(async (...args) => {
    if (args[2] === 'POST' && args[0].endsWith('/messages')) throw new ApiError('network');
    return base(...args);
  });
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" restoredSession={session} onHome={onHome}/>);
  await screen.findByRole('textbox', { name: 'Mensaje' });
  await act(async () => { await session.send('Hola', null); });
  expect(session.getSnapshot().deliveries.map(d => d.phase)).toEqual(['uncertain']);
  expect(unloadPrevented()).toBe(true);
  Object.assign(h.status, { chatStatus: 'FINISHED', endedReason: 'SECOND_CHAT_MUTUAL_COMPLETION', endedAt: h.status.serverTime, readOnlyUntil: null });
  await act(async () => { await session.refresh(); });
  await waitFor(() => expect(onHome).toHaveBeenCalledOnce());
  expect(onHome.mock.calls[0]?.[0]).toContain('No pudimos confirmar la entrega del mensaje.');
  expect(confirm).not.toHaveBeenCalled();
  expect(unloadPrevented()).toBe(false);
});
