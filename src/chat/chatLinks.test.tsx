import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FirstChat } from './FirstChat';
import { SecondChat } from './SecondChat';
import { chatFixture, controllerFixture, messageFixture } from './fixtures';
import { secondHarness } from './secondFixtures';
import type { Message } from './contracts';

// WEB-LINKS-01 integration: both chats render links through MessageText; quotes stay plain text; links never disturb the composer.
const id = 'dQw4w9WgXcQ', linked = `Mirá https://example.com/a y https://youtu.be/${id}`;
let controller: ReturnType<typeof controllerFixture>, messages: Message[], post: (() => void) | null;
/** Dispatches a click as the browser would and reports whether the app let it navigate. jsdom itself never navigates. */
function opens(target: Element, detail = 1) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
  let reached = false, prevented = false;
  const observe = (seen: Event) => { reached = true; prevented = seen.defaultPrevented; seen.preventDefault(); };
  window.addEventListener('click', observe);
  try { fireEvent(target, event); } finally { window.removeEventListener('click', observe); }
  return !(reached ? prevented : event.defaultPrevented);
}
beforeEach(() => {
  post = null;
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  controller = controllerFixture(); messages = [{ ...messageFixture(), content: linked }];
  const chat = chatFixture();
  vi.spyOn(controller, 'request').mockImplementation(async (path, _signal, method = 'GET', body, access) => {
    access?.('ALLOWED');
    if (path === '/matches/m') return { id: 'm', userAId: 'me', userBId: 'them', state: 'CHAT_ACTIVE' };
    if (path === '/matches/m/chat') return chat;
    if (path.endsWith('/exit-requests')) return [];
    if (path.startsWith('/chats/c/messages?')) return [...messages];
    if (path === '/chats/c/messages' && method === 'POST') {
      const message = { ...messageFixture(String(messages.length + 1), 'me'), ...(body as { content: string; clientMessageId: string }) };
      return new Promise(resolve => { post = () => { messages.push(message); resolve(message); }; });
    }
    return {};
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const mountFirst = () => render(<StrictMode><FirstChat controller={controller} matchId="m" chatId="c" onHome={vi.fn()}/></StrictMode>);
const ready = async () => { await screen.findByRole('heading', { name: 'María' }); await waitFor(() => expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBeEnabled()); };
const timeline = () => screen.getByRole('list', { name: 'Mensajes' });

it('First Chat renders clickable confirmed text with one preview', async () => {
  mountFirst(); await ready();
  const link = within(timeline()).getByRole('link', { name: 'https://example.com/a' });
  expect(link).toHaveAttribute('href', 'https://example.com/a');
  expect(link).toHaveAttribute('target', '_blank');
  expect(within(timeline()).getAllByRole('link', { name: 'Abrir video en YouTube' })).toHaveLength(1);
  expect(timeline().querySelectorAll('img')).toHaveLength(1);
});

it('outgoing pending and confirmed text use the same link rendering', async () => {
  mountFirst(); await ready();
  const input = screen.getByRole('textbox', { name: 'Mensaje' });
  fireEvent.change(input, { target: { value: 'Te paso www.example.org/nota.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));
  const pending = await waitFor(() => { const row = timeline().querySelector('[data-delivery]'); if (!row) throw Error('no delivery'); return row as HTMLElement; });
  expect(within(pending).getByRole('link', { name: 'www.example.org/nota' })).toHaveAttribute('href', 'https://www.example.org/nota');
  expect(pending.querySelector('p')!.textContent).toBe('Te paso www.example.org/nota.');
  await act(async () => post?.());
  await waitFor(() => expect(timeline().querySelector('[data-delivery]')).toBeNull());
  expect(within(timeline()).getByRole('link', { name: 'www.example.org/nota' })).toHaveAttribute('href', 'https://www.example.org/nota');
});

it('reply quotes stay plain text with their navigation button', async () => {
  messages.push({ ...messageFixture('2', 'me'), content: 'Sí', replyTo: { type: 'MESSAGE', targetId: '1', previewText: linked, senderId: 'them', messageType: 'TEXT' } });
  mountFirst(); await ready();
  const quote = screen.getByRole('button', { name: `Ir a la cita de María: ${linked}` });
  expect(within(quote).queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Responder mensaje de/ }));
  const selected = screen.getByRole('complementary', { name: 'Respuesta seleccionada' });
  expect(selected).toHaveTextContent(linked);
  expect(within(selected).queryByRole('link')).toBeNull();
});

it('activating a link keeps the draft, the selected reply and sends nothing', async () => {
  mountFirst(); await ready();
  const input = screen.getByRole('textbox', { name: 'Mensaje' });
  fireEvent.click(screen.getByRole('button', { name: /^Responder mensaje de/ }));
  fireEvent.change(input, { target: { value: 'Borrador' } });
  const sent = vi.mocked(controller.request).mock.calls.filter(call => call[2] === 'POST').length;
  const link = within(timeline()).getByRole('link', { name: 'https://example.com/a' });
  fireEvent.pointerDown(link, { pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0 });
  fireEvent.pointerUp(link, { pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0 });
  expect(opens(link)).toBe(true);
  const preview = within(timeline()).getByRole('link', { name: 'Abrir video en YouTube' });
  expect(preview).toHaveAttribute('href', `https://youtu.be/${id}`);
  expect(opens(preview)).toBe(true);
  expect(input).toHaveValue('Borrador');
  expect(screen.getByRole('complementary', { name: 'Respuesta seleccionada' })).toBeVisible();
  expect(vi.mocked(controller.request).mock.calls.filter(call => call[2] === 'POST')).toHaveLength(sent);
  expect(screen.getByRole('button', { name: 'Reaccionar con corazón' })).toBeEnabled();
});

it('Second Chat renders links in active and readable history', async () => {
  for (const readable of [false, true]) {
    const h = secondHarness();
    h.messages.push({ ...messageFixture(), content: linked });
    if (readable) Object.assign(h.status, { chatStatus: 'FINISHED', readOnlyUntil: '2026-11-13T15:00:00Z' });
    const view = render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="María" onHome={vi.fn()}/>);
    const link = await screen.findByRole('link', { name: 'https://example.com/a' });
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('link', { name: 'Abrir video en YouTube' })).toHaveLength(1);
    expect(screen.queryByRole('textbox', { name: 'Mensaje' }) === null).toBe(readable);
    view.unmount();
  }
});
