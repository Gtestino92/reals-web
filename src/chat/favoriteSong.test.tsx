import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { ChatSession } from './ChatSession';
import { FirstChat } from './FirstChat';
import { parseChat } from './contracts';
import { readSongDismissals } from './FavoriteSongDisclosure';
import { chatFixture, controllerFixture, messageFixture } from './fixtures';
import type { Message } from './contracts';

const song = { videoId: 'abcdefghijk', title: 'Tema', channelTitle: 'Canal', watchUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  thumbnailUrl: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg', embeddable: true };
const replacement = { ...song, videoId: 'bcdefghijkl', title: 'Otro', watchUrl: 'https://www.youtube.com/watch?v=bcdefghijkl', thumbnailUrl: null };
type RawChat = ReturnType<typeof chatFixture> & { favoriteSong?: unknown };
let controller: ReturnType<typeof controllerFixture>, chat: RawChat, messages: Message[], exits: unknown[];
let home: ReturnType<typeof vi.fn<(message?: string) => void>>;
let access: 'ALLOWED' | 'RESTRICTED';
const visibility = (state: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  fireEvent(document, new Event('visibilitychange'));
};
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  controller = controllerFixture(); chat = chatFixture(); messages = [messageFixture()]; exits = []; home = vi.fn(); access = 'ALLOWED';
  vi.spyOn(controller, 'request').mockImplementation(async (path, _signal, method = 'GET', _body, observe) => {
    observe?.(access);
    if (path === '/matches/m') return { id: 'm', userAId: 'me', userBId: 'them', state: 'CHAT_ACTIVE' };
    if (path === '/matches/m/chat') return structuredClone(chat);
    if (path.endsWith('/exit-requests') && method === 'GET') return [...exits];
    if (path.startsWith('/chats/c/messages?')) return [...messages];
    return {};
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const element = () => <StrictMode><FirstChat controller={controller} matchId="m" chatId="c" onHome={home}/></StrictMode>;
const mount = () => render(element());
const ready = async () => {
  await screen.findByRole('heading', { name: 'María' });
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBeEnabled());
};
const refresh = async () => { await act(async () => { fireEvent(window, new Event('online')); }); };
const toggle = () => screen.queryByRole('button', { name: 'Descubrí su canción favorita' });
const disclosure = () => document.querySelector('.chat-song');
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };

it('parses the optional song fail-soft and keeps the rest of the chat usable', () => {
  for (const raw of [undefined, null, {}, 'song', { ...song, watchUrl: 'https://evil.test/watch?v=abcdefghijk' }, { ...song, videoId: 'short' }, { ...song, title: ' ' }]) {
    const parsed = parseChat({ ...chatFixture(), favoriteSong: raw }, 'm', 'c', 'them');
    expect(parsed).not.toHaveProperty('favoriteSong');
    expect(parsed.guidance?.question.text).toBe('¿Qué te inspira?');
  }
  expect(parseChat({ ...chatFixture(), favoriteSong: song }, 'm', 'c', 'them').favoriteSong).toEqual(song);
  // A non-canonical thumbnail is dropped, never fetched.
  expect(parseChat({ ...chatFixture(), favoriteSong: { ...song, thumbnailUrl: 'https://tracker.test/a.jpg' } }, 'm', 'c', 'them').favoriteSong?.thumbnailUrl).toBeNull();
});

it('starts collapsed without the thumbnail, expands only on request and collapses without dismissing', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  const button = toggle()!;
  const aside = disclosure()!;
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('img')).toBeNull();
  expect(screen.queryByText('Tema')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Abrir en YouTube' })).toBeNull();
  // Directly below the guidance card, outside its swipe surface and the composer.
  expect(document.querySelector('.chat-guidance-viewport')?.nextElementSibling).toBe(aside);
  expect(aside.closest('.chat-guidance-viewport, .chat-composer, form')).toBeNull();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(aside.querySelector('img')).toHaveAttribute('src', song.thumbnailUrl);
  expect(screen.getByText('Tema')).toBeVisible();
  expect(screen.getByText('Canal')).toBeVisible();
  const link = screen.getByRole('link', { name: 'Abrir en YouTube' });
  expect(link).toHaveAttribute('href', song.watchUrl);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(document.querySelector('iframe')).toBeNull();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('img')).toBeNull();
  expect(disclosure()).toBe(aside);
  expect(localStorage.length).toBe(0);
  // Presentation only: no writes, tracking or extra reads.
  expect(vi.mocked(controller.request).mock.calls.every(([path, , method]) => (method ?? 'GET') === 'GET' && !/song|music|ytimg|youtube/.test(path))).toBe(true);
});

it('dismisses permanently for this account and chat, keeps the composer and survives reload and replacement', async () => {
  chat.favoriteSong = song;
  const view = mount(); await ready();
  const input = screen.getByRole('textbox', { name: 'Mensaje' });
  input.focus();
  fireEvent.change(input, { target: { value: 'Borrador' } });
  // Taps keep the focused draft (and the virtual keyboard).
  expect(fireEvent.mouseDown(toggle()!)).toBe(false);
  fireEvent.click(toggle()!);
  const close = screen.getByRole('button', { name: 'Descartar canción favorita' });
  expect(fireEvent.mouseDown(close)).toBe(false);
  fireEvent.click(close);
  expect(disclosure()).toBeNull();
  expect(input).toHaveFocus();
  expect(input).toHaveValue('Borrador');
  expect(screen.getByText('¿Qué te inspira?')).toBeVisible();
  const stored = localStorage.getItem('reals.chat.song.dismissed.me') ?? '';
  expect(JSON.parse(stored)).toEqual(['c']);
  expect(stored).not.toMatch(/abcdefghijk|Tema|Canal|ytimg/);
  expect(readSongDismissals('other')).toEqual([]);
  chat.favoriteSong = replacement;
  await refresh();
  expect(disclosure()).toBeNull();
  view.unmount();
  mount(); await ready();
  expect(disclosure()).toBeNull();
});

it('keeps the focused composer when dismissed without a focused draft by moving focus to the heading', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Descartar canción favorita' }));
  expect(screen.getByRole('heading', { name: 'María' })).toHaveFocus();
});

it('is independent of guidance question changes and of the guidance card dismissal', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  const button = toggle()!;
  fireEvent.click(button);
  chat.guidance = { ...chat.guidance, question: { id: 'q2', instanceId: 'question-2', text: '¿Un lugar favorito?' }, questionOrdinal: 2 };
  await refresh();
  await screen.findByText('¿Un lugar favorito?');
  expect(toggle()).toBe(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  chat.guidance = { ...chat.guidance, completed: true, canRequestNext: false };
  await refresh();
  fireEvent.click(await screen.findByRole('button', { name: 'Ocultar preguntas disparadoras' }));
  expect(screen.queryByText('¿Un lugar favorito?')).toBeNull();
  expect(toggle()).toBe(button);
  expect(screen.getByText('Tema')).toBeVisible();
});

it('is granted only by the chat GET, never by the guidance acknowledgement', async () => {
  const base = vi.mocked(controller.request).getMockImplementation()!;
  // The server records the request; until its GET discloses a song, none is shown.
  vi.mocked(controller.request).mockImplementation((path, signal, method, body, observe) => {
    if (path !== '/chats/c/guidance/next-request') return base(path, signal, method, body, observe);
    chat.guidance = { ...chat.guidance, myNextRequested: true };
    return Promise.resolve(structuredClone(chat.guidance));
  });
  mount(); await ready();
  const next = screen.getByRole('button', { name: 'Otra pregunta' });
  await waitFor(() => expect(next).toBeEnabled());
  await act(async () => { fireEvent.click(next); });
  await screen.findByText('Esperando a María para continuar.');
  expect(disclosure()).toBeNull();
  chat.favoriteSong = song;
  await refresh();
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
});

it('withdraws on removal and never reopens after removal or replacement', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  fireEvent.click(toggle()!);
  delete chat.favoriteSong;
  await refresh();
  await waitFor(() => expect(disclosure()).toBeNull());
  chat.favoriteSong = song;
  await refresh();
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
  expect(document.querySelector('img')).toBeNull();
  fireEvent.click(toggle()!);
  chat.favoriteSong = replacement;
  await refresh();
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
  expect(screen.queryByText('Tema')).toBeNull();
  fireEvent.click(toggle()!);
  expect(screen.getByText('Otro')).toBeVisible();
  expect(document.querySelector('img')).toBeNull();
  expect(screen.getByRole('link', { name: 'Abrir en YouTube' })).toHaveAttribute('href', replacement.watchUrl);
});

it.each([
  ['a pending mutual exit', () => { exits = [{ id: '0f8fad5b-d9cb-469f-a165-70867728950e', chatId: 'c', requesterUserId: 'them', responderUserId: 'me', status: 'PENDING', createdAt: new Date().toISOString(), type: 'MUTUAL_CANCEL' }]; }],
  ['decision-only', () => { chat.partnerDecision = 'APPROVED'; }],
  ['restricted counterpart access', () => { access = 'RESTRICTED'; }],
])('withholds the song on %s even while the snapshot still carries it', async (_name, change) => {
  chat.favoriteSong = song;
  mount(); await ready();
  fireEvent.click(toggle()!);
  change();
  await refresh();
  await waitFor(() => expect(disclosure()).toBeNull());
  expect(document.querySelector('img')).toBeNull();
});

it('hides during a failed read and returns collapsed after recovery', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  fireEvent.click(toggle()!);
  const base = vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementationOnce(() => Promise.reject(new ApiError('network')));
  await refresh();
  await waitFor(() => expect(disclosure()).toBeNull());
  vi.mocked(controller.request).mockImplementation(base);
  fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
});

it('returns Home on a terminal snapshot without leaving the song mounted', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  chat.status = 'CANCELLED';
  await refresh();
  await waitFor(() => expect(home).toHaveBeenCalled());
  expect(disclosure()).toBeNull();
});

it('rejects an obsolete read and never grants a song from a read that finished in the background', async () => {
  mount(); await ready();
  const base = vi.mocked(controller.request).getMockImplementation()!;
  const stale = deferred<unknown>();
  vi.mocked(controller.request).mockImplementation((path, signal, method, body, observe) =>
    path === '/matches/m/chat' ? stale.promise : base(path, signal, method, body, observe));
  await refresh();
  // A newer foreground read supersedes it and reports no song.
  vi.mocked(controller.request).mockImplementation(base);
  visibility('hidden'); visibility('visible');
  await act(async () => { await Promise.resolve(); });
  await act(async () => { stale.resolve({ ...structuredClone(chat), favoriteSong: song }); });
  expect(disclosure()).toBeNull();
  // A read that completes after the tab was hidden cannot grant a new song.
  chat.favoriteSong = song;
  const background = deferred<unknown>();
  vi.mocked(controller.request).mockImplementation((path, signal, method, body, observe) =>
    path === '/matches/m/chat' ? background.promise : base(path, signal, method, body, observe));
  await refresh();
  visibility('hidden');
  await act(async () => { background.resolve(structuredClone(chat)); });
  expect(disclosure()).toBeNull();
  vi.mocked(controller.request).mockImplementation(base);
  visibility('visible');
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
});

it('keeps an expanded same-identity disclosure across ordinary tab return', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  const button = toggle()!;
  fireEvent.click(button);
  visibility('hidden');
  expect(toggle()).toBe(button);
  visibility('visible');
  const before = vi.mocked(controller.request).mock.calls.length;
  await waitFor(() => expect(vi.mocked(controller.request).mock.calls.length).toBeGreaterThan(before));
  await act(async () => { await new Promise(done => setTimeout(done, 0)); });
  expect(toggle()).toBe(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
});

it('withdraws the song when the session account no longer matches', async () => {
  chat.favoriteSong = song;
  const view = mount(); await ready();
  fireEvent.click(toggle()!);
  controller.snapshot = { ...controller.snapshot, account: { id: 'other', status: 'ACTIVE' } };
  view.rerender(element());
  expect(disclosure()).toBeNull();
});

/** Defers the next history read, so the chat GET has settled while downstream reads are still pending. */
const holdMessages = () => {
  const base = vi.mocked(controller.request).getMockImplementation()!;
  const held = deferred<unknown>();
  vi.mocked(controller.request).mockImplementation((path, signal, method, body, observe) => {
    if (!path.startsWith('/chats/c/messages?')) return base(path, signal, method, body, observe);
    vi.mocked(controller.request).mockImplementation(base);
    return held.promise.then(() => [...messages]);
  });
  return held;
};

it('withdraws an omitted or replaced song as soon as the chat GET settles, before slower downstream reads', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  fireEvent.click(toggle()!);
  chat.favoriteSong = replacement;
  let held = holdMessages();
  await refresh();
  await waitFor(() => expect(disclosure()).toBeNull());
  // The replacement is granted only by the completed foreground snapshot, collapsed.
  await act(async () => { held.resolve(null); });
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
  fireEvent.click(toggle()!);
  expect(screen.getByText('Otro')).toBeVisible();
  delete chat.favoriteSong;
  held = holdMessages();
  await refresh();
  await waitFor(() => expect(disclosure()).toBeNull());
  await act(async () => { held.resolve(null); });
  expect(disclosure()).toBeNull();
});

it('keeps the same song in place while downstream reads are pending', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  const button = toggle()!;
  fireEvent.click(button);
  const held = holdMessages();
  await refresh();
  await waitFor(() => expect(vi.mocked(controller.request).mock.calls.some(([path]) => path.startsWith('/chats/c/messages?'))).toBe(true));
  expect(toggle()).toBe(button);
  await act(async () => { held.resolve(null); });
  expect(toggle()).toBe(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
});

it('clears the song on pagehide and a response started before it cannot restore it', async () => {
  chat.favoriteSong = song;
  mount(); await ready();
  fireEvent.click(toggle()!);
  const base = vi.mocked(controller.request).getMockImplementation()!;
  const stale = deferred<unknown>();
  vi.mocked(controller.request).mockImplementation((path, signal, method, body, observe) =>
    path === '/matches/m/chat' ? stale.promise : base(path, signal, method, body, observe));
  await refresh();
  fireEvent(window, new Event('pagehide'));
  expect(disclosure()).toBeNull();
  vi.mocked(controller.request).mockImplementation(base);
  await act(async () => { stale.resolve(structuredClone(chat)); });
  expect(disclosure()).toBeNull();
  // Returning to the page needs a fresh foreground snapshot, and it comes back collapsed.
  visibility('hidden'); visibility('visible');
  await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
});

it('drops retained song metadata from the session on restriction, pagehide and disposal', async () => {
  const songOf = (session: ChatSession) => session.getSnapshot().chat?.favoriteSong;
  chat.favoriteSong = song;
  const session = new ChatSession(controller, 'm', 'c', 'me', vi.fn());
  session.start();
  await session.refresh();
  expect(songOf(session)).toEqual(song);
  // Confirmed restriction during a later read withdraws it at once, before the snapshot completes.
  const held = holdMessages();
  const base = vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path, signal, method, body, observe) => {
    if (path.startsWith('/chats/c/messages?')) observe?.('RESTRICTED');
    return base(path, signal, method, body, observe);
  });
  const reading = session.refresh();
  await waitFor(() => expect(songOf(session)).toBeUndefined());
  held.resolve(null);
  await reading;
  expect(songOf(session)).toBeUndefined();
  await session.refresh();
  expect(songOf(session)).toBeUndefined();
  session.dispose();

  access = 'ALLOWED';
  vi.mocked(controller.request).mockImplementation(base);
  const hidden = new ChatSession(controller, 'm', 'c', 'me', vi.fn());
  hidden.start();
  await hidden.refresh();
  expect(songOf(hidden)).toEqual(song);
  hidden.concealContacts();
  expect(songOf(hidden)).toBeUndefined();
  await hidden.refresh();
  expect(songOf(hidden)).toEqual(song);
  hidden.dispose();
  expect(songOf(hidden)).toBeUndefined();
});
