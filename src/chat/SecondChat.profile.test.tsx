import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SecondChat } from './SecondChat';
import { secondHarness } from './secondFixtures';
import { visualProfile } from '../visual/fixtures';
import { ApiError } from '../auth/api';

function harness(profile: () => Promise<unknown> = async () => visualProfile({ displayName: 'Ana' })) {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => args[0] === '/matches/m/visual-profile' ? profile() : base(...args));
  return h;
}
const profileReads = (h: ReturnType<typeof secondHarness>) => h.request.mock.calls.filter(c => c[0] === '/matches/m/visual-profile').length;
const statusReads = (h: ReturnType<typeof secondHarness>) => h.request.mock.calls.filter(c => c[0].endsWith('/second-chat/status')).length;
async function mount(h: ReturnType<typeof secondHarness>, onHome = () => {}) {
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="Ana" onHome={onHome}/>);
  return screen.findByRole('textbox', { name: 'Mensaje' });
}

it('reads the profile only on explicit opening and returns to the same live session with the draft intact', async () => {
  const h = harness(); const input = await mount(h);
  expect(profileReads(h)).toBe(0);
  fireEvent.change(input, { target: { value: 'Borrador sin enviar' } });
  const button = screen.getByRole('button', { name: 'Opciones del chat' });
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' }));
  expect(await screen.findByRole('heading', { name: 'Ana, 29' })).toBeInTheDocument();
  expect(document.querySelector('section.second-chat')).toHaveAttribute('hidden');
  expect(profileReads(h)).toBe(1);
  const reads = statusReads(h);
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(screen.queryByRole('heading', { name: 'Ana, 29' })).toBeNull();
  // Same mounted composer and session: no Join, no re-entry, no new status read for the return itself.
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toHaveValue('Borrador sin enviar');
  expect(document.activeElement).toBe(button);
  expect(statusReads(h)).toBe(reads);
  expect(h.request.mock.calls.filter(c => c[0].endsWith('/join'))).toHaveLength(0);
  expect(profileReads(h)).toBe(1);
});

it('conceals the profile and discards its photos when the chat stops being live while browsing', async () => {
  const h = harness(); await mount(h);
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' }));
  const image = (await screen.findAllByRole('img'))[0]!;
  Object.assign(h.status, { chatStatus: 'CANCELLED', endedAt: h.status.serverTime });
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(image).not.toBeInTheDocument());
  expect(screen.queryByRole('heading', { name: 'Ana, 29' })).toBeNull();
});

it('a denied profile read stays inside the profile surface and does not disturb the chat session', async () => {
  const h = harness(async () => { throw new ApiError('backend', 409, 'VISUAL_CONTENT_NOT_AVAILABLE'); }); const input = await mount(h);
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' }));
  expect(await screen.findByText(/No pudimos cargar el perfil/)).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
});

it('keeps safety actions reachable from the profile and opens them over the restored chat', async () => {
  const h = harness(); await mount(h);
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' }));
  await screen.findByRole('heading', { name: 'Ana, 29' });
  const menus = screen.getAllByRole('button', { name: /opciones|Más acciones/i });
  fireEvent.click(menus.at(-1)!);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Reportar por seguridad' }));
  expect(screen.queryByRole('heading', { name: 'Ana, 29' })).toBeNull();
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});

it('offers no profile entry for a deliberately opened read-only conversation', async () => {
  const h = harness(); Object.assign(h.status, { chatStatus: 'FINISHED', endedReason: 'SECOND_CHAT_MUTUAL_COMPLETION', readOnlyUntil: '2026-11-15T12:12:00Z' });
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="Ana" onHome={() => {}}/>);
  await screen.findByRole('list', { name: 'Mensajes' });
  expect(screen.queryByRole('button', { name: 'Opciones del chat' })).toBeNull();
  expect(profileReads(h)).toBe(0);
});

it('confirmed mutual completion while browsing the profile retires both surfaces and returns Home with evidence', async () => {
  const h = harness(), onHome = vi.fn(); await mount(h, onHome);
  fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' }));
  await screen.findByRole('heading', { name: 'Ana, 29' });
  Object.assign(h.status, { chatStatus: 'FINISHED', endedReason: 'SECOND_CHAT_MUTUAL_COMPLETION', endedAt: h.status.serverTime, readOnlyUntil: '2026-11-15T12:12:00Z' });
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(onHome).toHaveBeenCalledWith('Finalizaron el chat de común acuerdo.', expect.objectContaining({ connectionId: 'connection', matchId: 'm', account: 'me' })));
  expect(onHome).toHaveBeenCalledOnce();
  expect(screen.queryByRole('heading', { name: 'Ana, 29' })).toBeNull();
  expect(h.request.mock.calls.filter(c => String(c[0]).includes('/messages?'))).toHaveLength(1);
});
