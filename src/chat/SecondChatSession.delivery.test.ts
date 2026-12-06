import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { SecondChatSession } from './SecondChatSession';
import { DELIVERY_LIMITS } from './deliveryQueue';
import { secondHarness } from './secondFixtures';

type Body = { content: string; clientMessageId: string };
afterEach(() => vi.restoreAllMocks());

/** Second Chat harness whose message POSTs can be held and released in arrival order. */
async function harness() {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  const held: { release: (fail?: unknown) => void }[] = [];
  let hold = false, inFlight = 0, maxInFlight = 0;
  h.request.mockImplementation(async (...args) => {
    const [path, , method] = args;
    if (method !== 'POST' || !path.endsWith('/messages')) return base(...args);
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
  expect(reservation!.fulfil(new Blob(['aac'], { type: 'audio/mp4' }), 1000)).toBe(true);
  await settled(h.session);
  expect(h.request.mock.calls.filter(([, , method]) => method === 'POST').map(([path]) => path)).toEqual(['/chats/c/audio-messages', '/chats/c/messages']);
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
