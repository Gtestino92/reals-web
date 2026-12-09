import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { SecondChatSession } from './SecondChatSession';
import { DELIVERY_LIMITS } from './deliveryQueue';
import { secondHarness } from './secondFixtures';
import { messageFixture } from './fixtures';

type Body = { content: string; clientMessageId: string };
afterEach(() => vi.restoreAllMocks());

/** Second Chat harness whose text and audio message POSTs can be held and released in arrival order. */
async function harness() {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  const held: { release: (fail?: unknown) => void }[] = [];
  let hold = false, inFlight = 0, maxInFlight = 0;
  h.request.mockImplementation(async (...args) => {
    const [path, , method] = args;
    if (method !== 'POST' || !/\/(audio-)?messages$/.test(path)) return base(...args);
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (hold) await new Promise<void>((resolve, reject) => { held.push({ release: fail => fail ? reject(fail) : resolve() }); });
      return await base(...args);
    } finally { inFlight--; }
  });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await session.refresh();
  const posts = () => h.request.mock.calls.filter(([path, , method]) => method === 'POST' && path.endsWith('/messages'));
  return { ...h, session, held, posts, setHold: (value: boolean) => { hold = value; }, maxInFlight: () => maxInFlight };
}
const settled = (session: SecondChatSession) => vi.waitFor(() => expect(session.getSnapshot().deliveries).toEqual([]));

it('serializes Second Chat texts in admission order with one POST in flight and distinct UUIDs', async () => {
  const h = await harness(); h.setHold(true);
  void h.session.send('Uno', null); void h.session.send('Dos', null);
  expect(h.session.getSnapshot().deliveries.map(d => d.phase)).toEqual(['pending', 'queued']);
  // The composer stays available while delivery is pending.
  expect(h.session.canSendText).toBe(true);
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  h.setHold(false); h.held[0]!.release();
  await settled(h.session);
  expect(h.maxInFlight()).toBe(1);
  const bodies = h.posts().map(call => call[3] as Body);
  expect(bodies.map(b => b.content)).toEqual(['Uno', 'Dos']);
  expect(bodies[0]!.clientMessageId).not.toBe(bodies[1]!.clientMessageId);
  expect(h.session.getSnapshot().messages.map(m => m.content)).toEqual(['Uno', 'Dos']);
});

it('holds Second Chat queued intents while offline until an explicit retry', async () => {
  const h = await harness(); h.setHold(true);
  const first = h.session.send('Uno', null); void h.session.send('Dos', null);
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  h.session.offline();
  h.held[0]!.release(); await first;
  await vi.waitFor(() => expect(h.session.getSnapshot().deliveries.map(d => [d.content, d.phase, d.failure])).toEqual([['Dos', 'failed', 'offline']]));
  h.setHold(false);
  await h.session.online();
  await vi.waitFor(() => expect(h.session.getSnapshot().blocked).toBe(false));
  expect(h.posts()).toHaveLength(1);
  await h.session.retry(); await settled(h.session);
  expect(h.posts().map(call => (call[3] as Body).content)).toEqual(['Uno', 'Dos']);
});

it('bounds Second Chat admission and keeps reply selection eligible at capacity', async () => {
  const h = await harness(); h.setHold(true);
  for (let i = 0; i < DELIVERY_LIMITS.intents; i++) void h.session.send(`M${i}`, null);
  expect(h.session.hasCapacity).toBe(false);
  expect(h.session.canSendText).toBe(false);
  expect(h.session.canSelectReply).toBe(true);
  void h.session.send('Excedente', null);
  expect(h.session.getSnapshot().deliveries).toHaveLength(DELIVERY_LIMITS.intents);
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  h.setHold(false); h.held[0]!.release();
  await settled(h.session);
  expect(h.posts()).toHaveLength(DELIVERY_LIMITS.intents);
});

it('discards a rejected Second Chat head and continues with the next intent', async () => {
  const h = await harness(); h.setHold(true);
  const first = h.session.send('Rechazado', null); void h.session.send('Siguiente', null);
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  h.setHold(false); h.held[0]!.release(new ApiError('backend', 400, 'CHAT_MESSAGE_INVALID')); await first;
  await vi.waitFor(() => expect(h.session.getSnapshot().deliveries.map(d => [d.content, d.phase])).toEqual([['Rechazado', 'failed'], ['Siguiente', 'queued']]));
  // Lifecycle actions other than safety wait for an empty queue.
  expect(h.session.action('completion')).toBeUndefined();
  expect(h.session.editFailed(h.session.getSnapshot().deliveries[0]!.clientMessageId)).toBe('Rechazado');
  await settled(h.session);
  expect(h.posts().map(call => (call[3] as Body).content)).toEqual(['Rechazado', 'Siguiente']);
});

it('keeps Second Chat text behind a reserved audio still being prepared, then sends both in order', async () => {
  const h = await harness();
  const reservation = h.session.reserveAudio(null);
  expect(reservation).not.toBeNull();
  void h.session.send('Después del audio', null);
  expect(h.session.getSnapshot().deliveries.map(d => [d.kind, d.phase])).toEqual([['audio', 'preparing'], ['text', 'queued']]);
  await Promise.resolve();
  expect(h.request.mock.calls.some(([, , method]) => method === 'POST')).toBe(false);
  expect(reservation!.fulfil(new Blob(['aac'], { type: 'audio/mp4' }), 1000)).toBe('queued');
  await settled(h.session);
  expect(h.request.mock.calls.filter(([, , method]) => method === 'POST').map(([path]) => path)).toEqual(['/chats/c/audio-messages', '/chats/c/messages']);
});
it('a Second Chat hold recording rejected as too short releases its position once without a POST, quota use or a stalled queue', async () => {
  const h = await harness();
  const remaining = h.session.audioPolicy?.remainingMessages;
  const short = h.session.reserveAudio(null)!;
  void h.session.send('Justo después', null);
  expect(h.session.getSnapshot().deliveries.map(d => d.kind)).toEqual(['audio', 'text']);
  short.abandon(); short.abandon();
  await settled(h.session);
  const posted = () => h.request.mock.calls.filter(([, , method]) => method === 'POST').map(([path]) => path);
  expect(posted()).toEqual(['/chats/c/messages']);
  expect(h.session.audioPolicy?.remainingMessages).toBe(remaining);
  const next = h.session.reserveAudio(null)!;
  expect(next.fulfil(new Blob(['aac'], { type: 'audio/mp4' }), 1500)).toBe('queued');
  await settled(h.session);
  expect(posted()).toEqual(['/chats/c/messages', '/chats/c/audio-messages']);
});

it('applies the remaining audio quota to pending audio intents without blocking text', async () => {
  const h = secondHarness();
  h.status.audioPolicy = { ...h.status.audioPolicy!, remainingMessages: 1 };
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  await session.refresh();
  const held = (() => { let release!: () => void; const until = new Promise<void>(resolve => { release = resolve; }); return { until, release }; })();
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/audio-messages')) await held.until; return base(...args); });
  void session.send('', null, new Blob(['aac'], { type: 'audio/mp4' }), 1000);
  // The single remaining audio is already pending: another recording is refused locally, text is not.
  expect(session.audioCapacity).toBe(false);
  expect(session.canAdmitAudio(3)).toBe(false);
  expect(session.reserveAudio(null)).toBeNull();
  expect(session.canSendText).toBe(true);
  held.release();
  await settled(session);
});

const audio = () => new Blob(['aac'], { type: 'audio/mp4' });
const pairBlocked = () => new ApiError('backend', 409, 'USER_PAIR_BLOCKED');
const uuid = (call: unknown[]) => call[3] instanceof FormData ? String(call[3].get('clientMessageId')) : (call[3] as Body).clientMessageId;

it('fences Second Chat delivery once a concurrent HEART reveals pair revocation, keeping the in-flight outcome', async () => {
  const h = await (async () => { const value = await harness(); value.messages.push(messageFixture('500', 'them')); await value.session.refresh(true); return value; })();
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => args[2] === 'PUT' ? Promise.reject(pairBlocked()) : base(...args));
  h.setHold(true);
  const first = h.session.send('En vuelo', null); void h.session.send('Segundo', null);
  const reservation = h.session.reserveAudio(null)!;
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  await h.session.react('500');
  expect(h.session.getSnapshot().deliveries.map(d => [d.content, d.phase])).toEqual([['En vuelo', 'pending']]);
  expect(h.session.getSnapshot()).toMatchObject({ audioAccess: 'RESTRICTED', reactions: {}, notice: 'Los mensajes pendientes no se enviaron.' });
  expect(reservation.fulfil(audio(), 1000)).toBe('restricted');
  expect(h.session.canSendText).toBe(false); expect(h.session.canAdmitAudio()).toBe(false);
  expect(h.session.reserveAudio(null)).toBeNull(); expect(h.session.send('Después', null)).toBeUndefined();
  expect(h.session.react('500')).toBeUndefined();
  h.setHold(false); h.held[0]!.release(); await first;
  await settled(h.session);
  expect(h.session.getSnapshot().messages.filter(m => m.senderId === 'me').map(m => m.content)).toEqual(['En vuelo']);
  await h.session.retry();
  expect(h.posts().map(call => (call[3] as Body).content)).toEqual(['En vuelo']);
});

it('never reinstalls history from a late acknowledgement after the chat became unreadable', async () => {
  const h = await harness(); h.setHold(true);
  const sending = h.session.send('Tarde', null);
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  Object.assign(h.status, { chatStatus: 'FINISHED', endedAt: h.status.serverTime, endedReason: 'SECOND_CHAT_INACTIVITY', readOnlyUntil: null });
  await h.session.refresh(true);
  expect(h.session.getSnapshot()).toMatchObject({ messages: [], historyReady: false });
  h.held[0]!.release(); await sending;
  expect(h.session.getSnapshot().deliveries).toEqual([]);
  expect(h.session.getSnapshot().messages).toEqual([]);
});

it.each([['text', 'RATE_LIMITED'], ['audio', 'RATE_LIMITED'], ['text', 'CHAT_MESSAGE_IDEMPOTENCY_CONFLICT'], ['audio', 'CHAT_MESSAGE_IDEMPOTENCY_CONFLICT']] as const)('keeps an uncertain Second Chat %s unresolved through a %s same-UUID retry rejection until history confirms it once', async (kind, code) => {
  const h = await harness(); h.setHold(true);
  const sending = kind === 'text' ? h.session.send('Incierto', null) : h.session.send('', null, audio(), 1000);
  await vi.waitFor(() => expect(h.held).toHaveLength(1));
  h.held[0]!.release(new ApiError('network')); await sending;
  await vi.waitFor(() => expect(h.session.getSnapshot().deliveries[0]).toMatchObject({ phase: 'uncertain', ambiguous: true }));
  const id = h.session.getSnapshot().deliveries[0]!.clientMessageId;
  const retry = h.session.retry();
  await vi.waitFor(() => expect(h.held).toHaveLength(2));
  h.held[1]!.release(new ApiError('backend', code === 'RATE_LIMITED' ? 429 : 409, code)); await retry;
  await vi.waitFor(() => expect(h.session.getSnapshot().deliveries[0]).toMatchObject({ clientMessageId: id, phase: 'uncertain', ambiguous: true, failure: null, retryable: code === 'RATE_LIMITED' }));
  if (code !== 'RATE_LIMITED') await h.session.retry();
  expect(h.session.editFailed(id)).toBeNull(); expect(h.session.discard(id)).toBeNull();
  const sent = h.request.mock.calls.filter(([path, , method]) => method === 'POST' && /\/(audio-)?messages$/.test(path));
  expect(sent.map(uuid)).toEqual([id, id]);
  // The first attempt had been committed; a later authoritative history confirms it once.
  h.messages.push(kind === 'text'
    ? { ...messageFixture('90', 'me'), content: 'Incierto', clientMessageId: id }
    : { ...messageFixture('90', 'me'), clientMessageId: id, messageType: 'AUDIO', content: null, audio: { url: 'https://example.test/a.m4a', durationMillis: 1000, sizeBytes: 3, contentType: 'audio/mp4' } });
  await h.session.refresh(true);
  expect(h.session.getSnapshot()).toMatchObject({ deliveries: [], confirmationVersion: 1 });
  expect(h.session.getSnapshot().messages.filter(m => m.clientMessageId === id)).toHaveLength(1);
});

it.each(['reservation', 'preview'] as const)('counts an acknowledged Second Chat %s audio against a stale quota until a later status reflects it', async path => {
  const h = secondHarness();
  h.status.audioPolicy = { ...h.status.audioPolicy!, remainingMessages: 1 };
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await session.refresh();
  let gate: Promise<void> | null = null, open!: () => void, delayed = 0;
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/second-chat/status') && gate) { delayed++; await gate; }
    return base(...args);
  });
  gate = new Promise(resolve => { open = resolve; });
  if (path === 'reservation') expect(session.reserveAudio(null)!.fulfil(audio(), 1000)).toBe('queued');
  else void session.send('', null, audio(), 1000);
  await settled(session);
  await vi.waitFor(() => expect(delayed).toBe(1));
  expect(session.getSnapshot().status?.audioPolicy?.remainingMessages).toBe(1);
  expect(session.audioPolicy?.remainingMessages).toBe(0);
  expect(session.canAdmitAudio()).toBe(false); expect(session.audioCapacity).toBe(false);
  expect(session.reserveAudio(null)).toBeNull(); expect(session.send('', null, audio(), 1000)).toBeUndefined();
  expect(session.canSendText).toBe(true);
  gate = null; open();
  await vi.waitFor(() => expect(session.canAdmitAudio()).toBe(true));
  expect(session.audioPolicy?.remainingMessages).toBe(1);
});
