import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  documentVeto, reloadSafe, UPDATE_ATTEMPT_KEY, UPDATE_CHECK_INTERVAL_MS, UPDATE_INITIAL_CHECK_MS, UPDATE_MIN_TRIGGER_INTERVAL_MS,
  UPDATE_SAFETY_TICK_MS, UpdateCoordinator, UpdateSafety, type AttemptStorage,
} from './updateCoordinator';
import type { VersionOutcome } from './versionCheck';

const A = `${'a'.repeat(40)}-0000000000000001`, B = `${'b'.repeat(40)}-0000000000000002`, C = `${'c'.repeat(40)}-0000000000000003`;
let marker: VersionOutcome, read: ReturnType<typeof vi.fn<(environment: 'dev' | 'prod', signal: AbortSignal) => Promise<VersionOutcome>>>;
let reload: ReturnType<typeof vi.fn<() => void>>, visibility: ReturnType<typeof vi.spyOn>, coordinators: UpdateCoordinator[];

beforeEach(() => {
  vi.useFakeTimers(); sessionStorage.clear(); coordinators = [];
  marker = { kind: 'build', build: A };
  read = vi.fn(async () => marker); reload = vi.fn();
  visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => { coordinators.forEach(c => c.stop()); document.body.innerHTML = ''; vi.useRealTimers(); vi.restoreAllMocks(); });

function coordinator(running: string | null = A, storage?: () => AttemptStorage) {
  const value = new UpdateCoordinator({ running: running ? { build: running, environment: 'dev' } : null, read, reload, ...(storage ? { storage } : {}) });
  coordinators.push(value); return value;
}
/** A safe surface claim that the test can flip. */
function claim(value: UpdateCoordinator, initial = true) {
  const state = { safe: initial };
  const release = value.safety.register(() => state.safe);
  return { state, release };
}
const tick = (ms = UPDATE_SAFETY_TICK_MS) => vi.advanceTimersByTimeAsync(ms);
const detect = async (value: UpdateCoordinator) => { value.start(); await tick(UPDATE_INITIAL_CHECK_MS); };
const setVisibility = (state: DocumentVisibilityState) => { visibility.mockReturnValue(state); document.dispatchEvent(new Event('visibilitychange')); };

describe('detection', () => {
  it('is disabled without a running deployed identity', async () => {
    const value = coordinator(null); value.start(); await tick(UPDATE_CHECK_INTERVAL_MS * 2);
    expect(read).not.toHaveBeenCalled(); expect(value.getSnapshot()).toBe('idle');
  });
  it('the same identity never reloads', async () => {
    const value = coordinator(); claim(value); await detect(value); await tick(UPDATE_SAFETY_TICK_MS * 5);
    expect(read).toHaveBeenCalledTimes(1); expect(value.getSnapshot()).toBe('idle'); expect(reload).not.toHaveBeenCalled();
  });
  it('a different identity becomes pending and reloads after two consecutive safe evaluations', async () => {
    marker = { kind: 'build', build: B };
    const value = coordinator(); claim(value); await detect(value);
    expect(value.getSnapshot()).toBe('pending');
    await tick(); expect(reload).not.toHaveBeenCalled();
    await tick(); expect(reload).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem(UPDATE_ATTEMPT_KEY)!)).toEqual({ target: B, from: A });
  });
  it('detects a rollback: identity equality, not ordering', async () => {
    marker = { kind: 'build', build: `${'0'.repeat(40)}-0000000000000000` };
    const value = coordinator(); claim(value); await detect(value); await tick(); await tick();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it.each([{ kind: 'invalid' } as const, { kind: 'failed' } as const])('a %o check changes nothing', async outcome => {
    marker = outcome; const value = coordinator(); claim(value); await detect(value); await tick(); await tick();
    expect(value.getSnapshot()).toBe('idle'); expect(reload).not.toHaveBeenCalled();
  });
  it('checks every five minutes while visible and never while hidden', async () => {
    const value = coordinator(); await detect(value);
    await tick(UPDATE_CHECK_INTERVAL_MS); expect(read).toHaveBeenCalledTimes(2);
    setVisibility('hidden'); await tick(UPDATE_CHECK_INTERVAL_MS * 2); expect(read).toHaveBeenCalledTimes(2);
  });
  it('coalesces simultaneous triggers into one request and rate-limits foreground/online events', async () => {
    let finish: ((value: VersionOutcome) => void) | undefined;
    read.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const value = coordinator(); await detect(value);
    setVisibility('visible'); window.dispatchEvent(new Event('online')); value.check(true);
    expect(read).toHaveBeenCalledTimes(1);
    finish?.({ kind: 'build', build: A }); await tick(0);
    setVisibility('visible'); window.dispatchEvent(new Event('online'));
    expect(read).toHaveBeenCalledTimes(1);
    await tick(UPDATE_MIN_TRIGGER_INTERVAL_MS); setVisibility('visible');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('stopping retires an in-flight check and its late result', async () => {
    let finish: ((value: VersionOutcome) => void) | undefined;
    read.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const value = coordinator(); claim(value); await detect(value);
    const signal = read.mock.calls[0]![1]; value.stop(); expect(signal.aborted).toBe(true);
    finish?.({ kind: 'build', build: B }); await tick(); await tick();
    expect(value.getSnapshot()).toBe('idle'); expect(reload).not.toHaveBeenCalled();
  });
});

describe('safe-state evaluation', () => {
  it('fails closed without exactly one positive claim', () => {
    const safety = new UpdateSafety();
    expect(reloadSafe(safety, document)).toBe(false);
    const first = safety.register(() => true); expect(reloadSafe(safety, document)).toBe(true);
    const second = safety.register(() => true); expect(reloadSafe(safety, document)).toBe(false);
    second(); first(); safety.register(() => false); expect(reloadSafe(safety, document)).toBe(false);
    const throwing = new UpdateSafety(); throwing.register(() => { throw new Error('unknown'); });
    expect(reloadSafe(throwing, document)).toBe(false);
  });
  it('a positive claim never overrides the document veto', () => {
    const safety = new UpdateSafety(); safety.register(() => true);
    document.body.innerHTML = '<dialog open></dialog>'; expect(reloadSafe(safety, document)).toBe(false);
    document.body.innerHTML = '<input value="draft">'; expect(reloadSafe(safety, document)).toBe(false);
    document.body.innerHTML = ''; expect(reloadSafe(safety, document)).toBe(true);
  });
  it('a hidden document is never safe', () => {
    const safety = new UpdateSafety(); safety.register(() => true);
    visibility.mockReturnValue('hidden'); expect(reloadSafe(safety, document)).toBe(false);
  });
  it.each([
    ['an open dialog', '<dialog open><p>x</p></dialog>'],
    ['an ARIA modal', '<div role="dialog" aria-modal="true"></div>'],
    ['a typed text field', '<input value="x">'],
    ['a textarea draft', '<textarea>x</textarea>'],
    ['an unrelated CSS-hidden draft', '<div id="root"></div><textarea style="display:none">x</textarea>'],
    ['a hidden name-only match', '<div id="root"></div><textarea name="g-recaptcha-response" style="display:none">x</textarea>'],
    ['a hidden id-only match', '<div id="root"></div><textarea id="g-recaptcha-response" style="display:none">x</textarea>'],
    ['a visible external match', '<div id="root"></div><textarea id="g-recaptcha-response" name="g-recaptcha-response">x</textarea>'],
    ['an application-owned match', '<div id="root"><textarea id="g-recaptcha-response" name="g-recaptcha-response" style="display:none">x</textarea></div>'],
    ['a changed checkbox', '<input type="checkbox" checked-later>'],
  ])('vetoes %s', (_name, html) => {
    document.body.innerHTML = html;
    const box = document.querySelector<HTMLInputElement>('[checked-later]'); if (box) box.checked = true;
    expect(documentVeto(document)).toBe(true);
  });
  it('ignores retired hidden or inert content and empty fields', () => {
    document.body.innerHTML = '<div hidden><dialog open></dialog><input value="retained"></div><div inert><textarea>x</textarea></div><input value=""><input type="checkbox">';
    expect(documentVeto(document)).toBe(false);
  });
  it('vetoes a visible autofilled field even when its value is not exposed, and unknown autofill state', () => {
    document.body.innerHTML = '<input type="password">';
    const matches = vi.spyOn(Element.prototype, 'matches').mockImplementation(selector => selector === ':autofill');
    expect(documentVeto(document)).toBe(true);
    matches.mockImplementation(() => { throw new SyntaxError('unsupported'); });
    expect(documentVeto(document)).toBe(true);
  });
});

describe('transitions and races', () => {
  it('waits while unsafe, then reloads once the surface is safe', async () => {
    marker = { kind: 'build', build: B };
    const value = coordinator(); const surface = claim(value, false); await detect(value);
    await tick(UPDATE_SAFETY_TICK_MS * 10); expect(reload).not.toHaveBeenCalled(); expect(value.getSnapshot()).toBe('pending');
    surface.state.safe = true; await tick(); await tick();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a state that becomes unsafe while the check is in flight is respected', async () => {
    let finish: ((value: VersionOutcome) => void) | undefined;
    read.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const value = coordinator(); const surface = claim(value); await detect(value);
    surface.state.safe = false; finish?.({ kind: 'build', build: B }); await tick(0);
    await tick(UPDATE_SAFETY_TICK_MS * 5); expect(reload).not.toHaveBeenCalled();
  });
  it('a new operation starting between evaluations cancels the scheduled reload', async () => {
    marker = { kind: 'build', build: B };
    const value = coordinator(); const surface = claim(value); await detect(value);
    await tick(); surface.state.safe = false; await tick(); expect(reload).not.toHaveBeenCalled();
    surface.state.safe = true; await tick(); expect(reload).not.toHaveBeenCalled(); await tick(); expect(reload).toHaveBeenCalledTimes(1);
  });
  it('identity replacement (a new surface registration) retires the earlier safe decision', async () => {
    marker = { kind: 'build', build: B };
    const value = coordinator(); const first = claim(value); await detect(value);
    await tick(); first.release(); claim(value); await tick();
    expect(reload).not.toHaveBeenCalled(); await tick(); expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a document hidden while pending does not reload until visible and safe again', async () => {
    marker = { kind: 'build', build: B };
    const value = coordinator(); claim(value); await detect(value); await tick();
    setVisibility('hidden'); await tick(UPDATE_SAFETY_TICK_MS * 5); expect(reload).not.toHaveBeenCalled();
    setVisibility('visible'); await tick(); await tick(); expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('reload loop prevention', () => {
  it('a reload that did not install its target is not repeated automatically; recovery stays explicit and safe', async () => {
    sessionStorage.setItem(UPDATE_ATTEMPT_KEY, JSON.stringify({ target: B, from: A }));
    marker = { kind: 'build', build: B };
    const value = coordinator(); const surface = claim(value); await detect(value);
    expect(value.getSnapshot()).toBe('failed'); await tick(UPDATE_SAFETY_TICK_MS * 10); expect(reload).not.toHaveBeenCalled();
    surface.state.safe = false; expect(value.apply()).toBe(false); expect(reload).not.toHaveBeenCalled();
    surface.state.safe = true; expect(value.apply()).toBe(true); expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a later distinct identity is considered normally after a failed attempt', async () => {
    sessionStorage.setItem(UPDATE_ATTEMPT_KEY, JSON.stringify({ target: B, from: A }));
    marker = { kind: 'build', build: C };
    const value = coordinator(); claim(value); await detect(value);
    expect(value.getSnapshot()).toBe('pending'); await tick(); await tick();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem(UPDATE_ATTEMPT_KEY)!)).toEqual({ target: C, from: A });
  });
  it('a successful update clears the attempt record; unrelated or malformed records are discarded', () => {
    sessionStorage.setItem(UPDATE_ATTEMPT_KEY, JSON.stringify({ target: B, from: A }));
    coordinator(B).start(); expect(sessionStorage.getItem(UPDATE_ATTEMPT_KEY)).toBeNull();
    sessionStorage.setItem(UPDATE_ATTEMPT_KEY, '{not json');
    coordinator(A).start(); expect(sessionStorage.getItem(UPDATE_ATTEMPT_KEY)).toBeNull();
  });
  it('without usable storage it never reloads automatically and offers the explicit, safety-checked path', async () => {
    marker = { kind: 'build', build: B };
    const broken = () => { throw new DOMException('denied', 'SecurityError'); };
    const value = coordinator(A, broken); claim(value); await detect(value);
    expect(value.getSnapshot()).toBe('manual'); await tick(UPDATE_SAFETY_TICK_MS * 5); expect(reload).not.toHaveBeenCalled();
    expect(value.apply()).toBe(true); expect(reload).toHaveBeenCalledTimes(1);
  });
  it('a storage write failure at reload time falls back to the explicit path instead of reloading', async () => {
    marker = { kind: 'build', build: B };
    const storage: AttemptStorage = { getItem: () => null, removeItem: () => {}, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
    const value = coordinator(A, () => storage); claim(value); await detect(value);
    await tick(); await tick();
    expect(reload).not.toHaveBeenCalled(); expect(value.getSnapshot()).toBe('manual');
  });
});
