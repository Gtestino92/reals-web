import { afterEach, expect, it, vi } from 'vitest';
import { microphoneAcquiredHere, noteMicrophoneAcquired, readMicrophonePermission, watchMicrophonePermission } from './microphonePermission';

class Status extends EventTarget { constructor(public state: string) { super(); } }
const install = (query: unknown) => Object.defineProperty(navigator, 'permissions', { configurable: true, value: query === undefined ? undefined : { query } });
afterEach(() => { Reflect.deleteProperty(navigator, 'permissions'); Reflect.deleteProperty(navigator, 'mediaDevices'); });

it.each([
  ['a missing Permissions API', undefined],
  ['a browser that does not know the microphone name', vi.fn(async () => { throw new TypeError('not a PermissionName'); })],
  ['an unexpected state', vi.fn(async () => new Status('ask'))],
])('reads %s as unknown, never prompting', async (_name, query) => {
  const getUserMedia = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  install(query);
  await expect(readMicrophonePermission()).resolves.toBe('unknown');
  expect(getUserMedia).not.toHaveBeenCalled();
});

it.each(['granted', 'denied', 'prompt'])('reads the reported %s state', async state => {
  const query = vi.fn(async () => new Status(state)); install(query);
  await expect(readMicrophonePermission()).resolves.toBe(state);
  expect(query).toHaveBeenCalledWith({ name: 'microphone' });
});

it('follows changes until its cleanup runs', async () => {
  const status = new Status('prompt'); install(vi.fn(async () => status));
  const seen: string[] = [], stop = watchMicrophonePermission(state => seen.push(state));
  await vi.waitFor(() => { expect(seen).toEqual(['prompt']); });
  status.state = 'granted'; status.dispatchEvent(new Event('change'));
  stop(); status.state = 'denied'; status.dispatchEvent(new Event('change'));
  expect(seen).toEqual(['prompt', 'granted']);
});

it('a cleanup before the first read reports nothing', async () => {
  install(vi.fn(async () => new Status('granted')));
  const onChange = vi.fn(); watchMicrophonePermission(onChange)();
  await Promise.resolve(); await Promise.resolve();
  expect(onChange).not.toHaveBeenCalled();
});

it('remembers an acquisition for its own document only, as a fact rather than a stream', () => {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
  expect(microphoneAcquiredHere()).toBe(false);
  noteMicrophoneAcquired(); expect(microphoneAcquiredHere()).toBe(true);
  // Another document (a new media devices object) starts without it.
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
  expect(microphoneAcquiredHere()).toBe(false);
});
