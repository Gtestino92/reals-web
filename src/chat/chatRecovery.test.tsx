import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { FirstChat } from './FirstChat';
import { SecondChat } from './SecondChat';
import { chatFixture, controllerFixture } from './fixtures';
import { secondHarness } from './secondFixtures';

afterEach(() => vi.restoreAllMocks());
// Explicit recovery gives immediate feedback, never overlaps reads and keeps feedback after a failed attempt.
function conversation(kind: 'first' | 'second') {
  const second = kind === 'second' ? secondHarness() : null;
  const controller = second?.controller ?? controllerFixture();
  const base = second?.request.getMockImplementation();
  const chat = chatFixture();
  let fail = false, hold: Promise<void> | null = null;
  const reads = vi.fn();
  if (!second) vi.spyOn(controller, 'request');
  vi.mocked(controller.request).mockImplementation(async (...args) => {
    const [path] = args;
    if (path === '/matches/m' || path.endsWith('/status')) reads(path);
    if (hold) await hold;
    if (fail) throw new ApiError('network');
    if (base) return base(...args);
    if (path === '/matches/m') return { id: 'm', userAId: 'me', userBId: 'them', state: 'CHAT_ACTIVE' };
    if (path === '/matches/m/chat') return chat;
    if (path.endsWith('/exit-requests')) return [];
    if (path.includes('/messages?')) return [];
    throw Error('Unexpected test read');
  });
  render(kind === 'first'
    ? <FirstChat controller={controller} matchId="m" chatId="c" onHome={vi.fn()}/>
    : <SecondChat controller={controller} matchId="m" connectionId="connection" onHome={vi.fn()}/>);
  return { reads, fail: (value: boolean) => { fail = value; }, hold: () => { let release = () => {}; hold = new Promise<void>(resolve => { release = resolve; }); return () => { hold = null; release(); }; } };
}

it.each(['first', 'second'] as const)('%s retries while offline with immediate feedback, keeps feedback after failure and clears it on success', async kind => {
  const chat = conversation(kind);
  const input = await screen.findByRole('textbox', { name: 'Mensaje' });
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: 'Borrador' } });
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => { window.dispatchEvent(new Event('offline')); });
  expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión');
  const retry = screen.getByRole('button', { name: 'Reintentar' });
  expect(retry).toBeEnabled();
  // An explicit attempt probes the network even though the browser reports offline.
  chat.fail(true); let release = chat.hold(); const before = chat.reads.mock.calls.length;
  fireEvent.click(retry);
  const busy = screen.getByRole('button', { name: 'Reconectando…' });
  expect(busy).toBeDisabled(); expect(busy).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(busy); fireEvent.click(busy);
  await act(async () => { release(); });
  expect(chat.reads.mock.calls.length).toBe(before + 1);
  expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión');
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled();
  expect(input).toHaveValue('Borrador');
  // Connectivity returns: the next explicit attempt succeeds and clears the error.
  online.mockReturnValue(true); chat.fail(false); release = chat.hold();
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(screen.getByRole('button', { name: 'Reconectando…' })).toBeDisabled();
  await act(async () => { release(); });
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(input).toHaveValue('Borrador');
});
