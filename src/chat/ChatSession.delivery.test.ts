import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { ApiError } from '../auth/api';
import { ChatSession } from './ChatSession';
import { DELIVERY_LIMITS, REACTION_LIMIT } from './deliveryQueue';
import { PREPARATION_EXPIRED, PREPARATION_LIMIT_MS } from './audioReservation';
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
  expect(reservation!.fulfil(new Blob(['aac'], { type: 'audio/mp4' }), 1000)).toBe('queued');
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
it('a hold recording rejected as too short releases its position once, consumes no quota and never stalls the queue', async () => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 2 };
  await session.refresh();
  // Release of a hold: the position is reserved before the bytes exist; text sent right after stays behind it.
  const short = session.reserveAudio(null)!;
  void session.send('Justo después', null);
  expect(session.getSnapshot().deliveries.map(d => d.kind)).toEqual(['audio', 'text']);
  // Preparation finds the admitted duration below the hold minimum: the composer abandons, once.
  short.abandon(); short.abandon();
  await settle();
  expect(posts().map(call => call[0])).toEqual(['/chats/c/messages']);
  expect(session.audioPolicy?.remainingMessages).toBe(2);
  // The next valid hold is admitted normally.
  const next = session.reserveAudio(null)!;
  expect(next.fulfil(new Blob(['aac'], { type: 'audio/mp4' }), 1500)).toBe('queued');
  await settle();
  expect(posts().map(call => call[0])).toEqual(['/chats/c/messages', '/chats/c/audio-messages']);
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

const audio = () => new Blob(['aac'], { type: 'audio/mp4' });
const pairBlocked = () => new ApiError('backend', 409, 'USER_PAIR_BLOCKED');

it('fences ordinary delivery once a concurrent HEART reveals pair revocation, keeping the in-flight outcome', async () => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 3 };
  await session.refresh(); hold = true;
  const first = session.send('En vuelo', null); void session.send('Segundo', null);
  const reservation = session.reserveAudio(null)!;
  await vi.waitFor(() => expect(held).toHaveLength(1));
  void session.react('1');
  await vi.waitFor(() => expect(held).toHaveLength(2));
  held[1]!.release(pairBlocked());
  // Undispatched intents are retired at once; the in-flight one is neither confirmed nor failed.
  await vi.waitFor(() => expect(session.getSnapshot().deliveries.map(d => [d.content, d.phase])).toEqual([['En vuelo', 'pending']]));
  expect(session.getSnapshot()).toMatchObject({ audioAccess: 'RESTRICTED', reactions: {}, error: 'Los mensajes pendientes no se enviaron.' });
  expect(reservation.fulfil(audio(), 1000)).toBe('restricted');
  expect(session.canSendText).toBe(false); expect(session.canAdmitAudio()).toBe(false);
  expect(session.reserveAudio(null)).toBeNull(); expect(session.send('Después', null)).toBeUndefined();
  expect(session.react('1')).toBeUndefined();
  // The late acknowledgement confirms only its own message and never restarts dispatch.
  hold = false;
  held[0]!.release(); await first;
  await vi.waitFor(() => expect(session.getSnapshot().deliveries).toEqual([]));
  expect(session.getSnapshot().messages.filter(m => m.senderId === 'me').map(m => m.content)).toEqual(['En vuelo']);
  await session.retry();
  expect(posts().map(call => (call[3] as Body).content)).toEqual(['En vuelo']);
});

it('retires an in-flight intent as unsent when its own first POST reports revocation', async () => {
  await session.refresh(); hold = true;
  const first = session.send('Bloqueado', null); void session.send('Detrás', null);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  hold = false;
  held[0]!.release(pairBlocked()); await first;
  // A definitive rejection of a first attempt proves it was not stored: nothing remains to dispatch.
  await vi.waitFor(() => expect(session.getSnapshot().deliveries).toEqual([]));
  expect(session.getSnapshot().error).toBe('Los mensajes pendientes no se enviaron.');
  expect(posts()).toHaveLength(1);
});

// An idempotency conflict is not proof that the UUID was never committed (the Backend also reports an unresolved race with it).
it.each([['text', 'RATE_LIMITED'], ['audio', 'RATE_LIMITED'], ['text', 'CHAT_MESSAGE_IDEMPOTENCY_CONFLICT'], ['audio', 'CHAT_MESSAGE_IDEMPOTENCY_CONFLICT']] as const)('keeps an uncertain %s unresolved through a %s same-UUID retry rejection until history confirms it once', async (kind, code) => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 3 };
  await session.refresh(); hold = true;
  const sending = kind === 'text' ? session.send('Incierto', null) : session.send('', null, audio(), 1000);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  // (1) The server commits, but the response is lost and (2) the reconciliation read does not show it yet.
  const committed = commit(held[0]!.path, held[0]!.body); messages.pop();
  held[0]!.release(new ApiError('network')); await sending;
  await vi.waitFor(() => expect(session.getSnapshot().deliveries[0]).toMatchObject({ phase: 'uncertain', ambiguous: true }));
  const id = session.getSnapshot().deliveries[0]!.clientMessageId;
  expect(committed.clientMessageId).toBe(id);
  // (3) An explicit retry reuses the UUID and is refused before reaching the controller.
  const retry = session.retry();
  await vi.waitFor(() => expect(held).toHaveLength(2));
  held[1]!.release(new ApiError('backend', code === 'RATE_LIMITED' ? 429 : 409, code)); await retry;
  // (4) The rejection says nothing about the first attempt: still unconfirmed, never failed.
  await vi.waitFor(() => expect(session.getSnapshot().deliveries[0]).toMatchObject({ clientMessageId: id, phase: 'uncertain', ambiguous: true, failure: null, retryable: code === 'RATE_LIMITED' }));
  // Retryability stays separate from certainty: an idempotency conflict is never blindly retried.
  if (code !== 'RATE_LIMITED') { await session.retry(); expect(posts()).toHaveLength(2); }
  // (5) No edit, discard or new-UUID path exists for it.
  expect(session.editFailed(id)).toBeNull(); expect(session.discard(id)).toBeNull();
  expect(posts().map(call => call[3] instanceof FormData ? String(call[3].get('clientMessageId')) : (call[3] as Body).clientMessageId)).toEqual([id, id]);
  // (6) A later authoritative history confirms it exactly once.
  hold = false; messages.push(committed);
  await session.refresh(true);
  expect(session.getSnapshot()).toMatchObject({ deliveries: [], confirmationVersion: 1 });
  expect(session.getSnapshot().messages.filter(m => m.clientMessageId === id)).toHaveLength(1);
});

it.each(['reservation', 'preview'] as const)('counts an acknowledged %s audio against a stale quota until a later sample reflects it', async path => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 1 };
  await session.refresh();
  let gate: Promise<void> | null = null, open!: () => void, delayed = 0;
  const base = request.getMockImplementation()!;
  request.mockImplementation(async (...args) => {
    if (args[0] === '/matches/m/chat' && gate) { delayed++; await gate; }
    return base(...args);
  });
  gate = new Promise(resolve => { open = resolve; });
  if (path === 'reservation') expect(session.reserveAudio(null)!.fulfil(audio(), 1000)).toBe('queued');
  else void session.send('', null, audio(), 1000);
  await settle();
  // The acknowledgement left the queue; the reconciliation sample is still pending with the old quota.
  await vi.waitFor(() => expect(delayed).toBe(1));
  expect(session.getSnapshot().chat?.audioPolicy?.remainingMessages).toBe(1);
  expect(session.audioPolicy?.remainingMessages).toBe(0);
  expect(session.canAdmitAudio()).toBe(false); expect(session.audioCapacity).toBe(false);
  expect(session.reserveAudio(null)).toBeNull(); expect(session.send('', null, audio(), 1000)).toBeUndefined();
  expect(session.canSendText).toBe(true);
  // A sample read after the acknowledgement is authoritative and is not reduced a second time.
  gate = null; chat.audioPolicy = { ...chat.audioPolicy, remainingMessages: 1 }; open();
  await vi.waitFor(() => expect(session.canAdmitAudio()).toBe(true));
  expect(session.audioPolicy?.remainingMessages).toBe(1);
  expect(posts()).toHaveLength(1);
});

it('releases a preparation that never completes so later intents dispatch, and reports it', async () => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 3 };
  await session.refresh();
  vi.useFakeTimers();
  try {
    const reservation = session.reserveAudio(null)!;
    void session.send('Sigue', null);
    await vi.advanceTimersByTimeAsync(PREPARATION_LIMIT_MS);
    expect(session.getSnapshot().error).toBe(PREPARATION_EXPIRED);
    expect(reservation.fulfil(audio(), 1000)).toBe('expired');
  } finally { vi.useRealTimers(); }
  await settle();
  expect(posts().map(call => call[0])).toEqual(['/chats/c/messages']);
});

it('retires a pending preparation with the session and never fulfils it afterwards', async () => {
  chat.audioPolicy = { ...chat.audioPolicy!, enabled: true, remainingMessages: 3 };
  await session.refresh();
  const reservation = session.reserveAudio(null)!;
  session.dispose();
  expect(reservation.fulfil(audio(), 1000)).toBe('retired');
  expect(posts()).toHaveLength(0);
});
