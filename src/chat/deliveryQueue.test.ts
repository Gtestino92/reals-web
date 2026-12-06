import { expect, it } from 'vitest';
import { ApiError } from '../auth/api';
import { AudioConsumption, DELIVERY_LIMITS, DeliveryQueue, attemptOutcome, confirmsOutgoing, dispatchable, pendingReactions, suspended, unresolvedNotice, withReaction } from './deliveryQueue';
import { messageFixture } from './fixtures';

const text = (content: string) => ({ kind: 'text' as const, scope: 'c', content, file: null, durationMillis: null, replyTo: null, quote: null, phase: 'queued' as const });
const audio = (bytes: number, phase: 'queued' | 'preparing' = 'queued') => ({ kind: 'audio' as const, scope: 'c', content: null, file: phase === 'queued' ? new Blob([new Uint8Array(bytes)], { type: 'audio/mp4' }) : null, durationMillis: phase === 'queued' ? 1000 : null, replyTo: null, quote: null, phase });

it('admits intents in order with distinct stable UUIDs and immutable updates', () => {
  const queue = new DeliveryQueue();
  const a = queue.admit(text('uno')), b = queue.admit(text('uno'));
  expect(a.clientMessageId).not.toBe(b.clientMessageId);
  expect(a.key).toBeLessThan(b.key);
  const before = queue.list;
  queue.update(a.clientMessageId, { phase: 'pending', dispatched: true });
  expect(queue.list).not.toBe(before);
  expect(before[0]).toBe(a);
  expect(queue.head).toMatchObject({ clientMessageId: a.clientMessageId, phase: 'pending', dispatched: true, content: 'uno' });
});

it('bounds intent count, audio count, retained audio bytes and the pending audio quota', () => {
  const queue = new DeliveryQueue();
  for (let i = 0; i < DELIVERY_LIMITS.intents; i++) queue.admit(text(String(i)));
  expect(queue.admits('text')).toBe(false);
  const audioQueue = new DeliveryQueue();
  for (let i = 0; i < DELIVERY_LIMITS.audio; i++) audioQueue.admit(audio(10));
  expect(audioQueue.admits('audio')).toBe(false);
  expect(audioQueue.admits('text')).toBe(true);
  const bytes = new DeliveryQueue();
  bytes.admit(audio(DELIVERY_LIMITS.audioBytes - 5));
  expect(bytes.admits('audio', 5)).toBe(true);
  expect(bytes.admits('audio', 6)).toBe(false);
  expect(bytes.admits('audio', 0, 1)).toBe(false);
  expect(new DeliveryQueue().admits('audio', 0, 0)).toBe(false);
});

it('dispatches only a ready head and suspends behind failed or uncertain heads', () => {
  const queue = new DeliveryQueue();
  const preparing = queue.admit(audio(0, 'preparing')), later = queue.admit(text('después'));
  expect(dispatchable(queue)).toBeNull();
  expect(queue.fulfil(preparing.clientMessageId, new Blob(['a'], { type: 'audio/mp4' }), 900, 'queued')).toMatchObject({ phase: 'queued', durationMillis: 900 });
  // A fulfilled reservation cannot be fulfilled twice.
  expect(queue.fulfil(preparing.clientMessageId, new Blob(['b']), 1, 'queued')).toBeNull();
  expect(dispatchable(queue)?.clientMessageId).toBe(preparing.clientMessageId);
  queue.update(preparing.clientMessageId, { phase: 'uncertain', dispatched: true });
  expect(suspended(queue)).toBe(true);
  expect(dispatchable(queue)).toBeNull();
  queue.remove(preparing.clientMessageId);
  expect(dispatchable(queue)?.clientMessageId).toBe(later.clientMessageId);
});

it('confirms by sender, UUID and normalized payload only', () => {
  const queue = new DeliveryQueue();
  const a = queue.admit(text('Hola\r\nqué tal')), b = queue.admit(text('Otro'));
  const echo = { ...messageFixture('9', 'me'), clientMessageId: a.clientMessageId, content: 'Hola\nqué tal' };
  expect(confirmsOutgoing({ ...echo, senderId: 'them' }, a, 'me')).toBe(false);
  expect(confirmsOutgoing({ ...echo, content: 'Cambiado' }, a, 'me')).toBe(false);
  expect(queue.confirmFrom([echo], 'me')).toEqual([a]);
  expect(queue.list).toEqual([b]);
});

it('reports unresolved terminal outcomes without claiming delivery', () => {
  const queue = new DeliveryQueue();
  expect(unresolvedNotice(queue.list)).toBe('');
  const a = queue.admit(text('a'));
  expect(unresolvedNotice(queue.list)).toBe('El mensaje pendiente no se envió.');
  queue.update(a.clientMessageId, { phase: 'uncertain', dispatched: true });
  expect(unresolvedNotice(queue.list)).toBe('No pudimos confirmar la entrega del mensaje.');
  // A mixed queue reports each outcome: one unconfirmed item never makes the rest "unconfirmed" or "unsent".
  queue.admit(text('b')); queue.admit(text('c'));
  expect(unresolvedNotice(queue.list)).toBe('No pudimos confirmar la entrega del mensaje. Los otros 2 mensajes pendientes no se enviaron.');
  expect(unresolvedNotice(queue.list.slice(1))).toBe('Los mensajes pendientes no se enviaron.');
  expect(queue.clear()).toHaveLength(3);
  expect(queue.list).toEqual([]);
});

it('keeps an ambiguous intent uncertain across later definitive rejections', () => {
  const queue = new DeliveryQueue();
  const a = queue.admit(text('a'));
  expect(attemptOutcome(a, new ApiError('backend', 429, 'RATE_LIMITED'))).toMatchObject({ phase: 'failed', ambiguous: false });
  const lost = attemptOutcome(a, new ApiError('network'));
  expect(lost).toMatchObject({ phase: 'uncertain', ambiguous: true });
  const after = queue.update(a.clientMessageId, { ...lost, dispatched: true })!;
  for (const rejection of [new ApiError('backend', 429, 'RATE_LIMITED'), new ApiError('authorization', 403), new ApiError('backend', 409, 'CHAT_NOT_AVAILABLE')])
    expect(attemptOutcome(after, rejection)).toMatchObject({ phase: 'uncertain', ambiguous: true, retryable: true });
  // An idempotency conflict (also returned for an unresolved race) never clears the ambiguity; it only stops retries.
  expect(attemptOutcome(after, new ApiError('backend', 409, 'CHAT_MESSAGE_IDEMPOTENCY_CONFLICT'))).toMatchObject({ phase: 'uncertain', ambiguous: true, retryable: false });
  expect(attemptOutcome(a, new ApiError('backend', 409, 'CHAT_MESSAGE_IDEMPOTENCY_CONFLICT'))).toMatchObject({ phase: 'failed', ambiguous: false, retryable: false });
  queue.update(a.clientMessageId, { phase: 'queued' });
  queue.admit(text('b'));
  expect(queue.retireUnsent().map(item => item.content)).toEqual(['b']);
  expect(queue.list.map(item => item.content)).toEqual(['a']);
});

it('counts confirmed audio against the quota until a later policy sample reflects it, once', () => {
  const consumption = new AudioConsumption();
  const before = consumption.begin();
  consumption.confirm('a'); consumption.confirm('a');
  expect(consumption.remaining(1)).toBe(0);
  // A sample whose read began before the confirmation cannot reflect it.
  consumption.reflect(before);
  expect(consumption.remaining(2)).toBe(1);
  consumption.reflect(consumption.begin());
  expect(consumption.remaining(1)).toBe(1);
  expect(consumption.remaining(null)).toBeNull();
});

it('tracks per-target reaction state immutably', () => {
  const one = withReaction({}, '1', 'pending'), two = withReaction(one, '2', 'error');
  expect(one).toEqual({ '1': 'pending' });
  expect(pendingReactions(two)).toBe(1);
  expect(withReaction(two, '1', null)).toEqual({ '2': 'error' });
});
