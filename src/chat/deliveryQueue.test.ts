import { expect, it } from 'vitest';
import { DELIVERY_LIMITS, DeliveryQueue, confirmsOutgoing, dispatchable, pendingReactions, suspended, unresolvedNotice, withReaction } from './deliveryQueue';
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
  expect(unresolvedNotice(queue.list)).toBe('Los mensajes pendientes no se enviaron.');
  queue.update(a.clientMessageId, { phase: 'uncertain', dispatched: true });
  expect(unresolvedNotice(queue.list)).toBe('No pudimos confirmar la entrega del mensaje.');
  expect(queue.clear()).toHaveLength(1);
  expect(queue.list).toEqual([]);
});

it('tracks per-target reaction state immutably', () => {
  const one = withReaction({}, '1', 'pending'), two = withReaction(one, '2', 'error');
  expect(one).toEqual({ '1': 'pending' });
  expect(pendingReactions(two)).toBe(1);
  expect(withReaction(two, '1', null)).toEqual({ '2': 'error' });
});
