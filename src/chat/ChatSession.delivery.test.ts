import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { ApiError } from '../auth/api';
import { ChatSession } from './ChatSession';
import { DELIVERY_LIMITS, REACTION_LIMIT } from './deliveryQueue';
import { chatFixture, controllerFixture, messageFixture } from './fixtures';
import type { Message } from './contracts';

type Body = { content: string; clientMessageId: string };
let chat: ReturnType<typeof chatFixture>, messages: Message[], controller: ReturnType<typeof controllerFixture>;
let session: ChatSession, request: MockInstance<typeof controller.request>, sequence: number;
/** POSTs held until the test releases them, in arrival order. */
let held: { path: string; body: unknown; release: (fail?: unknown) => void; resolve: (value: unknown) => void }[];
let hold: boolean;

const writes = () => request.mock.calls.filter(([, , method]) => method && method !== 'GET');
const posts = () => writes().filter(([, , method]) => method === 'POST');
const commit = (path: string, body: unknown): Message => {
  const id = String(++sequence);
  const message: Message = body instanceof FormData
    ? { ...messageFixture(id, 'me'), clientMessageId: String(body.get('clientMessageId')), messageType: 'AUDIO', content: null, audio: { url: 'https://example.test/a', durationMillis: 1000, sizeBytes: 3, contentType: 'audio/mp4' } }
    : { ...messageFixture(id, 'me'), ...(body as Body) };
  if (!path.endsWith('/audio-messages') && !path.endsWith('/messages')) throw Error('unexpected write');
  messages.push(message);
  return message;
};

beforeEach(() => {
  chat = chatFixture(); messages = [messageFixture()]; controller = controllerFixture(); sequence = 100; held = []; hold = false;
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  request = vi.spyOn(controller, 'request').mockImplementation(async (path, _signal, method = 'GET', body, access) => {
    access?.('ALLOWED');
    if (method === 'GET') {
      if (path === '/matches/m') return { id: 'm', userAId: 'me', userBId: 'them', state: 'CHAT_ACTIVE' };
      if (path === '/matches/m/chat') return chat;
      if (path === '/chats/c/exit-requests') return [];
      if (path.startsWith('/chats/c/messages?')) return path.includes('after=') ? { messages: [], hasMore: false } : messages.map(m => ({ ...m }));
      throw new Error('unexpected read');
    }
    if (method === 'PUT') {
      if (hold) return new Promise((resolve, reject) => { held.push({ path, body, resolve, release: fail => fail ? reject(fail) : resolve(heart(path)) }); });
      return heart(path);
    }
    if (!hold) return commit(path, body);
    return new Promise((resolve, reject) => { held.push({ path, body, resolve, release: fail => fail ? reject(fail) : resolve(commit(path, body)) }); });
  });
  session = new ChatSession(controller, 'm', 'c', 'me', vi.fn());
});
afterEach(() => { session.dispose(); vi.restoreAllMocks(); });
const heart = (path: string) => {
  const target = messages.find(m => path.includes(`/messages/${m.id}/`));
  if (target) target.reactionType = 'HEART';
  return target;
};
const settle = () => vi.waitFor(() => expect(session.getSnapshot().deliveries).toEqual([]));

it('holds queued intents after going offline and resumes them only on an explicit retry', async () => {
  await session.refresh(); hold = true;
  const first = session.send('Primero', null); void session.send('Segundo', null);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  session.offline();
  held[0]!.release(); await first;
  expect(session.getSnapshot().deliveries.map(d => [d.content, d.phase, d.failure])).toEqual([['Segundo', 'failed', 'offline']]);
  hold = false;
  await session.online();
  await vi.waitFor(() => expect(session.getSnapshot().blocked).toBe(false));
  // Reconnecting never uploads held private content by itself.
  expect(posts()).toHaveLength(1);
  const id = session.getSnapshot().deliveries[0]!.clientMessageId;
  await session.retry(); await settle();
  expect(posts()).toHaveLength(2);
  expect((posts()[1]![3] as Body).clientMessageId).toBe(id);
  expect(session.getSnapshot().messages.filter(m => m.senderId === 'me').map(m => m.content)).toEqual(['Primero', 'Segundo']);
});

it('bounds admitted intents without refusing eligibility, then admits again after drain', async () => {
  await session.refresh(); hold = true;
  for (let i = 0; i < DELIVERY_LIMITS.intents; i++) void session.send(`Mensaje ${i}`, null);
  expect(session.getSnapshot().deliveries).toHaveLength(DELIVERY_LIMITS.intents);
  expect(session.hasCapacity).toBe(false); expect(session.canSendText).toBe(false); expect(session.canSelectReply).toBe(true);
  expect(session.send('Excedente', null)).toBeUndefined();
  await vi.waitFor(() => expect(held).toHaveLength(1));
  hold = false;
  held[0]!.release();
  await settle();
  expect(posts()).toHaveLength(DELIVERY_LIMITS.intents);
  expect(posts().map(call => (call[3] as Body).content)).toEqual(Array.from({ length: DELIVERY_LIMITS.intents }, (_, i) => `Mensaje ${i}`));
  expect(session.canSendText).toBe(true);
});

it('keeps a text admitted during audio preparation behind the reserved audio position', async () => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 3 };
  await session.refresh();
  const reservation = session.reserveAudio(null);
  expect(reservation).not.toBeNull();
  void session.send('Después del audio', null);
  expect(session.getSnapshot().deliveries.map(d => [d.kind, d.phase])).toEqual([['audio', 'preparing'], ['text', 'queued']]);
  // Head-of-line: the text never overtakes the audio still being prepared.
  await Promise.resolve();
  expect(posts()).toHaveLength(0);
  expect(reservation!.fulfil(new Blob(['aac'], { type: 'audio/mp4' }), 1000)).toBe(true);
  await settle();
  expect(posts().map(call => call[0])).toEqual(['/chats/c/audio-messages', '/chats/c/messages']);
});

it('releases an abandoned preparation so later intents dispatch', async () => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 3 };
  await session.refresh();
  const reservation = session.reserveAudio(null);
  void session.send('Sigue', null);
  reservation!.abandon();
  await settle();
  expect(posts().map(call => call[0])).toEqual(['/chats/c/messages']);
});

it('discards a rejected head and continues with later intents without replaying it', async () => {
  await session.refresh(); hold = true;
  const first = session.send('Rechazado', null); void session.send('Siguiente', null);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  hold = false;
  held[0]!.release(new ApiError('backend', 400, 'CHAT_MESSAGE_INVALID')); await first;
  await vi.waitFor(() => expect(session.getSnapshot().deliveries[0]).toMatchObject({ content: 'Rechazado', phase: 'failed', failure: 'rejected' }));
  // A failed head suspends dispatch; the later intent stays queued, never reordered.
  expect(session.getSnapshot().deliveries.map(d => d.phase)).toEqual(['failed', 'queued']);
  expect(session.discard(session.getSnapshot().deliveries[0]!.clientMessageId)?.content).toBe('Rechazado');
  await settle();
  expect(posts().map(call => (call[3] as Body).content)).toEqual(['Rechazado', 'Siguiente']);
});

it('cancels a queued intent behind a failed head without touching the head', async () => {
  await session.refresh(); hold = true;
  const first = session.send('Primero', null); void session.send('Cancelado', null);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  held[0]!.release(new ApiError('backend', 400, 'CHAT_MESSAGE_INVALID')); await first;
  await vi.waitFor(() => expect(session.getSnapshot().deliveries.map(d => d.phase)).toEqual(['failed', 'queued']));
  const [head, queued] = session.getSnapshot().deliveries;
  expect(session.discard(queued!.clientMessageId)?.content).toBe('Cancelado');
  expect(session.getSnapshot().deliveries).toEqual([head]);
  expect(posts()).toHaveLength(1);
});

it('confirms an intent from a poll before its acknowledgement without duplicating the bubble', async () => {
  await session.refresh(); hold = true;
  const sending = session.send('Hola', null);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  const body = held[0]!.body as Body;
  // The server committed the message; a poll observes it while the POST response is still in flight.
  const committed: Message = { ...messageFixture('50', 'me'), ...body };
  messages.push(committed);
  await session.refresh();
  expect(session.getSnapshot()).toMatchObject({ deliveries: [], confirmationVersion: 1, textConfirmationVersion: 1 });
  // The late acknowledgement carries the same committed message; it must not count or render twice.
  held[0]!.resolve({ ...committed }); await sending;
  await vi.waitFor(() => expect(session.getSnapshot().messages.filter(m => m.clientMessageId === body.clientMessageId)).toHaveLength(1));
  expect(session.getSnapshot().confirmationVersion).toBe(1);
});

it('drops queued private content and rejects a late acknowledgement after disposal', async () => {
  await session.refresh(); hold = true;
  const sending = session.send('Privado', null); void session.send('Privado 2', null);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  session.dispose();
  expect(session.getSnapshot()).toMatchObject({ deliveries: [], messages: [] });
  held[0]!.release(); await sending;
  expect(session.getSnapshot()).toMatchObject({ deliveries: [], messages: [] });
  expect(posts()).toHaveLength(1);
});

it('caps concurrent HEART requests and admits each target only once at a time', async () => {
  messages = Array.from({ length: REACTION_LIMIT + 1 }, (_, i) => messageFixture(String(i + 1)));
  await session.refresh(); hold = true;
  for (let i = 1; i <= REACTION_LIMIT; i++) void session.react(String(i));
  expect(session.react('1')).toBeUndefined();
  expect(session.react(String(REACTION_LIMIT + 1))).toBeUndefined();
  expect(writes()).toHaveLength(REACTION_LIMIT);
  // Pending reactions never block message delivery.
  hold = false;
  await session.send('Mientras tanto', null);
  await settle();
  held.forEach(entry => entry.release());
  await vi.waitFor(() => expect(session.getSnapshot().reactions).toEqual({}));
  void session.react(String(REACTION_LIMIT + 1));
  await vi.waitFor(() => expect(session.getSnapshot().messages.find(m => m.id === String(REACTION_LIMIT + 1))?.reactionType).toBe('HEART'));
});
