import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AudioComposer, HOLD_COPY } from './AudioComposer';
import { chatFixture } from './fixtures';
import { admittedAudioFixture } from './audio.test-support';
import { HOLD_ACTIVATION_MS, HOLD_AXIS_DEAD_ZONE_PX, HOLD_CANCEL_DISTANCE_PX, HOLD_CLICK_WINDOW_MS, HOLD_LOCK_DISTANCE_PX, HOLD_MINIMUM_MS } from './holdGesture';
import type { AudioPolicy } from './contracts';
import type { ReservationOutcome } from './audioReservation';
import { AUDIO_FAILURE_COPY } from './audioFailure';

/** Synthetic MediaRecorder: the bytes come from `output`, never from a microphone. */
class Recorder {
  static output: BlobPart = admittedAudioFixture(1500);
  static instances: Recorder[] = [];
  state = 'inactive'; mimeType = 'audio/mp4';
  onstop: (() => void) | null = null; onerror: (() => void) | null = null; ondataavailable: ((e: { data: Blob }) => void) | null = null;
  constructor() { Recorder.instances.push(this); }
  start() { this.state = 'recording'; }
  stop() { this.end(); }
  /** What a browser does on its own when the recorded stream ends: final data, then `stop`, with no stop() call. */
  end() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([Recorder.output]) }); this.onstop?.(); }
}
type Handoff = { fulfil: ReturnType<typeof vi.fn<(file: Blob, duration: number) => ReservationOutcome>>; abandon: ReturnType<typeof vi.fn<() => void>> };
let trackStop: ReturnType<typeof vi.fn>, getUserMedia: ReturnType<typeof vi.fn>, send: ReturnType<typeof vi.fn<(file: Blob, duration: number) => boolean>>;
let handoffs: Handoff[], reserve: ReturnType<typeof vi.fn<() => Handoff | null>>;
const stream = () => {
  const track = { stop: trackStop, readyState: 'live' };
  return {
    getTracks: () => [track],
    getAudioTracks: () => [track],
  };
};
/** Fake Permissions API: `unsupported` makes `query` reject as browsers without the `microphone` name do. */
let permissionState: PermissionState | 'unsupported';
class PermissionStatusFake extends EventTarget { get state() { return permissionState; } }
let permissionStatus: PermissionStatusFake, query: ReturnType<typeof vi.fn>;
/** The browser reports a permission change (site settings, a granted prompt). */
const permissionChanges = (state: PermissionState) => act(() => { permissionState = state; permissionStatus.dispatchEvent(new Event('change')); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  trackStop = vi.fn(); send = vi.fn(() => true); handoffs = [];
  reserve = vi.fn(() => { const handoff: Handoff = { fulfil: vi.fn((): ReservationOutcome => 'queued'), abandon: vi.fn() }; handoffs.push(handoff); return handoff; });
  getUserMedia = vi.fn().mockImplementation(async () => stream());
  permissionState = 'granted'; permissionStatus = new PermissionStatusFake();
  query = vi.fn(async () => { if (permissionState === 'unsupported') throw new TypeError('microphone is not a PermissionName'); return permissionStatus; });
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } });
  Recorder.output = admittedAudioFixture(1500); Recorder.instances = [];
  vi.stubGlobal('MediaRecorder', Recorder);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: function (this: Blob) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(this); }); } });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:synthetic-audio') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'mediaDevices'); Reflect.deleteProperty(navigator, 'permissions'); });

const policy = (overrides: Partial<AudioPolicy> = {}): AudioPolicy => ({ ...chatFixture().audioPolicy, ...overrides });
function mount(props: { policy?: AudioPolicy; capacity?: boolean; disabled?: boolean } = {}) {
  const element = (next: typeof props) => <AudioComposer policy={next.policy ?? policy()} disabled={next.disabled ?? false} capacity={next.capacity ?? true} onSend={send} reserve={reserve} onDirtyChange={() => {}}>
    {microphone => <div className="chat-composer-row"><textarea aria-label="Mensaje" />{microphone}</div>}
  </AudioComposer>;
  const view = render(element(props));
  return { ...view, update: (next: typeof props) => view.rerender(element(next)) };
}
const mic = () => screen.getByRole('button', { name: 'Grabar audio' });
const pointer = { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX: 200, clientY: 300 };
const down = (overrides: Partial<typeof pointer> = {}) => fireEvent.pointerDown(mic(), { ...pointer, ...overrides });
const move = (dx: number, overrides: Partial<typeof pointer> = {}) => fireEvent.pointerMove(document.body, { ...pointer, clientX: pointer.clientX + dx, ...overrides });
const up = (dx = 0, overrides: Partial<typeof pointer> = {}) => fireEvent.pointerUp(document.body, { ...pointer, clientX: pointer.clientX + dx, ...overrides });
/** Two-axis movement from the press origin (negative y is upward). */
const drag = (dx: number, dy: number) => fireEvent.pointerMove(document.body, { ...pointer, clientX: pointer.clientX + dx, clientY: pointer.clientY + dy });
/** The hidden live region for outcomes the composer already shows visually. */
const announced = () => document.querySelector('.chat-audio-composer > .chat-visually-hidden[role=status]')?.textContent ?? '';
/** Visible text of the composer, excluding the hidden live regions. */
const visibleText = () => [...document.querySelectorAll('.chat-audio-composer *')].filter(e => !e.closest('.chat-visually-hidden') && e.childElementCount === 0).map(e => e.textContent).join(' ');
/** Microtasks plus fake time, so permission, recorder and FileReader callbacks settle. */
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
/** Press until the hold starts and the recorder runs. */
async function hold(overrides: Partial<typeof pointer> = {}) { down(overrides); await flush(HOLD_ACTIVATION_MS); await flush(); }
/** The compatibility click a browser may emit after the pointer sequence. */
const compatibilityClick = (target: Element = screen.queryByRole('button', { name: 'Grabar audio' }) ?? document.body) => fireEvent.click(target, { detail: 1 });
/** Until the newest reservation is fulfilled or abandoned. */
const settleFulfil = async () => { for (let i = 0; i < 20; i++) { const h = handoffs.at(-1); if (h && (h.fulfil.mock.calls.length || h.abandon.mock.calls.length)) return; await flush(10); } };
/** Lets byte preparation (FileReader) finish for a non-reserved stop. */
const settle = async () => { for (let i = 0; i < 10; i++) await flush(10); };
/** Past the click-suppression window of a consumed press. */
const afterClickWindow = () => flush(HOLD_CLICK_WINDOW_MS + 10);

describe('ordinary activation', () => {
  it('a short touch tap starts exactly one ordinary recording with the explicit controls', async () => {
    mount(); down(); await flush(100); up(); compatibilityClick(); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(Recorder.instances).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Detener' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cancelar grabación' })).toBeVisible();
    expect(screen.queryByText(HOLD_COPY.release)).toBeNull();
  });
  it('mouse click and keyboard activation keep the ordinary flow and its description', async () => {
    mount();
    expect(mic()).toHaveAccessibleDescription(HOLD_COPY.hint);
    // Keyboard activation (Enter/Space) arrives as a click without pointer detail.
    mic().focus(); fireEvent.click(mic(), { detail: 0 }); await flush();
    expect(screen.getByRole('button', { name: 'Detener' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar grabación' }));
    down({ pointerType: 'mouse' }); await flush(80); up(0, { pointerType: 'mouse' }); compatibilityClick(); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(2); expect(screen.getByRole('button', { name: 'Enviar audio' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' })); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it('stop and preview, discard and direct send keep working; ordinary recordings have no hold minimum', async () => {
    Recorder.output = admittedAudioFixture(400);
    mount(); fireEvent.click(mic()); await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Detener' })); await settle();
    expect(screen.getByLabelText('Vista previa del audio')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar grabación' }));
    fireEvent.click(mic()); await flush(); fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' })); await settleFulfil();
    expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 400); expect(screen.queryByRole('alert')).toBeNull();
  });
  it.each([
    ['a secondary mouse button', { pointerType: 'mouse', button: 2 }],
    ['a non-primary pointer', { isPrimary: false }],
    ['a pen', { pointerType: 'pen' }],
  ])('%s never enters hold mode', async (_name, overrides) => {
    mount(); down(overrides); await flush(HOLD_ACTIVATION_MS * 3);
    expect(getUserMedia).not.toHaveBeenCalled(); up(0, overrides);
  });
  it('movement before activation leaves the press an ordinary tap', async () => {
    mount(); down(); move(-30); await flush(HOLD_ACTIVATION_MS * 2);
    expect(getUserMedia).not.toHaveBeenCalled(); up(-30);
  });
});

describe('hold recording', () => {
  it('a long press records once, shows release and cancel guidance, and a release sends exactly once', async () => {
    mount(); await hold();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(screen.getByRole('timer')).toBeVisible();
    expect(screen.getByText(HOLD_COPY.release)).toBeVisible(); expect(screen.getByText(HOLD_COPY.slide)).toBeVisible();
    // No explicit controls under the finger: the press owns the recording.
    expect(screen.queryByRole('button', { name: 'Detener' })).toBeNull();
    await flush(1600); up(); compatibilityClick(); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 1500);
    // The compatibility click of the consumed press did not start another recording.
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(screen.queryByRole('timer')).toBeNull();
    // A later intentional tap is not suppressed.
    await afterClickWindow(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });
  it('a release outside the control stays owned by the press', async () => {
    mount(); await hold(); await flush(1600);
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 600, clientY: 20 }); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it('mouse holds work the same way', async () => {
    mount(); await hold({ pointerType: 'mouse' }); await flush(1600); up(0, { pointerType: 'mouse' }); await settleFulfil();
    expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it('slide to cancel ends the recording; releasing afterwards never sends', async () => {
    mount(); await hold(); await flush(1200);
    move(-HOLD_CANCEL_DISTANCE_PX / 2 - 5);
    expect(screen.getByText(HOLD_COPY.slideNear)).toBeVisible();
    move(-HOLD_CANCEL_DISTANCE_PX - 1);
    expect(screen.queryByRole('timer')).toBeNull(); expect(trackStop).toHaveBeenCalled();
    // The discard animation says it; only assistive technology gets the words, and nothing is an error.
    expect(announced()).toBe(HOLD_COPY.discarded); expect(visibleText()).not.toContain('No se envió'); expect(screen.queryByRole('alert')).toBeNull();
    move(0); up(0); compatibilityClick(); await flush(100);
    expect(reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled(); expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
  it('returning before the threshold keeps the recording and a release sends it', async () => {
    mount(); await hold(); await flush(1200);
    move(-HOLD_CANCEL_DISTANCE_PX + 5); move(-10); expect(screen.getByText(HOLD_COPY.slide)).toBeVisible();
    up(-10); await settleFulfil();
    expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['pointercancel', () => fireEvent.pointerCancel(document.body, pointer)],
    ['window blur', () => fireEvent.blur(window)],
    ['pagehide', () => fireEvent(window, new Event('pagehide'))],
    ['a mouse context menu', () => fireEvent.contextMenu(document.body)],
  ])('%s interrupts the hold without sending', async (_name, interrupt) => {
    const mouse = _name === 'a mouse context menu';
    mount(); await hold(mouse ? { pointerType: 'mouse' } : {}); await flush(1200);
    act(() => { interrupt(); });
    expect(screen.queryByRole('timer')).toBeNull(); expect(trackStop).toHaveBeenCalled();
    // An interruption the person did not choose stays an actionable error (pagehide leaves the page anyway).
    if (_name !== 'pagehide') expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.interrupted);
    up(0, mouse ? { pointerType: 'mouse' } : {}); compatibilityClick(); await flush(100);
    expect(reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled(); expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
  it('the touch long-press menu on the gesture surface is suppressed and the hold continues', async () => {
    mount(); await hold(); await flush(600);
    const menu = fireEvent.contextMenu(screen.getByRole('timer'));
    expect(menu).toBe(false); expect(screen.getByRole('timer')).toBeVisible();
    await flush(600); up(); await settleFulfil();
    expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it('losing the surface pointer capture is an interruption, not a release', async () => {
    const captured = new Set<number>();
    // jsdom has no pointer capture; emulate the browser's per-pointer capture state.
    const capture = { setPointerCapture: (id: number) => { captured.add(id); }, hasPointerCapture: (id: number) => captured.has(id), releasePointerCapture: (id: number) => { captured.delete(id); } };
    for (const [name, value] of Object.entries(capture)) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value });
    onTestFinished(() => { for (const name of Object.keys(capture)) Reflect.deleteProperty(HTMLElement.prototype, name); });
    const view = mount(); await hold(); await flush(1200);
    const surface = view.container.querySelector('section')!;
    // A bubbling loss from another element (the button's implicit touch capture) is ignored.
    fireEvent(document.body, new PointerEvent('lostpointercapture', { ...pointer, bubbles: true }));
    expect(screen.getByRole('timer')).toBeVisible();
    fireEvent(surface, new PointerEvent('lostpointercapture', { ...pointer, bubbles: true }));
    expect(screen.queryByRole('timer')).toBeNull();
    up(); await flush(100); expect(reserve).not.toHaveBeenCalled();
  });
  it('a hidden document, pagehide or unmount during a hold never sends', async () => {
    const view = mount(); await hold(); await flush(1200);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByRole('timer')).toBeNull(); up(); await flush(100);
    visibility.mockRestore(); expect(reserve).not.toHaveBeenCalled();
    await afterClickWindow(); await hold(); await flush(1200);
    view.unmount(); up(); await flush(100);
    expect(reserve).not.toHaveBeenCalled(); expect(trackStop).toHaveBeenCalledTimes(2);
  });
  it('a second simultaneous pointer is ignored and the first release sends once', async () => {
    mount(); await hold(); await flush(1600);
    fireEvent.pointerDown(document.body, { ...pointer, pointerId: 2, isPrimary: false });
    fireEvent.pointerUp(document.body, { ...pointer, pointerId: 2, isPrimary: false });
    expect(screen.getByRole('timer')).toBeVisible();
    up(); await settleFulfil(); expect(reserve).toHaveBeenCalledTimes(1);
  });
  it('the duration limit sends automatically once; the later release neither sends again nor records again', async () => {
    const limited = policy({ maxDurationMillis: 3000 });
    Recorder.output = admittedAudioFixture(2500);
    mount({ policy: limited }); await hold(); await flush(2600); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
    up(); compatibilityClick(); await flush(100);
    expect(reserve).toHaveBeenCalledTimes(1); expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});

describe('hold duration and quota', () => {
  it.each([[HOLD_MINIMUM_MS - 1, false], [HOLD_MINIMUM_MS, true], [HOLD_MINIMUM_MS + 500, true]])('admitted duration %i ms: accepted=%s', async (duration, accepted) => {
    Recorder.output = admittedAudioFixture(duration);
    mount(); await hold(); await flush(1400); up(); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1);
    if (accepted) { expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), duration); expect(handoffs[0]!.abandon).not.toHaveBeenCalled(); }
    else {
      // The reservation is released exactly once and nothing is dispatched or counted.
      expect(handoffs[0]!.abandon).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.tooShort);
    }
  });
  it('a long press whose recorder ran only briefly is discarded early, without a reservation', async () => {
    mount(); await hold(); await flush(400); up(); await flush(100);
    expect(reserve).not.toHaveBeenCalled(); expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.tooShort); expect(trackStop).toHaveBeenCalled();
  });
  it('permission time does not count: a long press with a short recording is rejected, a long recording is sent', async () => {
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
    Recorder.output = admittedAudioFixture(600);
    mount(); down(); await flush(HOLD_ACTIVATION_MS); await flush(5000);
    await act(async () => { grant?.(stream()); }); await flush(900);
    up(); await settleFulfil();
    // 5.9 s of pressing, 0.9 s of recorder time, 0.6 s of admitted media: not sent.
    expect(handoffs[0]?.fulfil ?? vi.fn()).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.tooShort);
  });
  it('invalid recorded bytes stay rejected and release the reservation once', async () => {
    Recorder.output = 'not an mp4';
    mount(); await hold(); await flush(1400); up(); await settleFulfil();
    expect(handoffs[0]!.abandon).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('El audio no se envió.');
  });
  it('after a rejected short hold the next valid audio is accepted normally', async () => {
    Recorder.output = admittedAudioFixture(800);
    mount(); await hold(); await flush(1400); up(); await settleFulfil();
    expect(handoffs[0]!.abandon).toHaveBeenCalledTimes(1);
    Recorder.output = admittedAudioFixture(1800); await afterClickWindow();
    await hold(); await flush(1900); up(); await settleFulfil();
    expect(handoffs[1]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 1800); expect(screen.queryByRole('alert')).toBeNull();
  });
  it('the minimum belongs to its attempt: an earlier hold finishing during a newer ordinary recording does not affect it', async () => {
    Recorder.output = admittedAudioFixture(700);
    let finish: (() => void) | undefined; const native = Blob.prototype.arrayBuffer;
    Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: function (this: Blob) { const pending = native.call(this); return new Promise(resolve => { finish = () => resolve(pending); }); } });
    mount(); await hold(); await flush(1400); up(); await flush();
    expect(reserve).toHaveBeenCalledTimes(1);
    Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: native });
    // A newer ordinary attempt starts while the earlier hold is still preparing.
    await afterClickWindow(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(screen.getByRole('button', { name: 'Detener' })).toBeVisible();
    await act(async () => { finish?.(); }); await flush(20);
    expect(handoffs[0]!.abandon).toHaveBeenCalledTimes(1);
    // The newer recording is untouched and, being ordinary, admits a short duration.
    expect(screen.getByRole('timer')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Detener' })); await settle();
    expect(screen.getByLabelText('Vista previa del audio')).toBeVisible();
  });
});

describe('hold ownership and lifecycle', () => {
  it('releasing while permission is pending cancels the attempt; a late grant is released without recording', async () => {
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
    mount(); down(); await flush(HOLD_ACTIVATION_MS); up(); await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.permissionReleased);
    await act(async () => { grant?.(stream()); }); await flush();
    expect(trackStop).toHaveBeenCalledTimes(1); expect(Recorder.instances).toHaveLength(0); expect(screen.queryByRole('timer')).toBeNull();
    // No automatic second request; a later explicit tap uses the ordinary flow.
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    getUserMedia.mockImplementation(async () => stream()); await afterClickWindow();
    fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(2); expect(screen.getByRole('button', { name: 'Detener' })).toBeVisible();
  });
  it('a denial now reported as blocked is not requested again until the browser reports a change', async () => {
    getUserMedia.mockImplementationOnce(async () => { permissionState = 'denied'; throw new DOMException('denied', 'NotAllowedError'); });
    mount(); await hold(); up(); await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(AUDIO_FAILURE_COPY.blocked);
    expect(screen.getByRole('alert')).toHaveTextContent('Detalle técnico: NotAllowedError · permiso bloqueado'); expect(reserve).not.toHaveBeenCalled();
    // An explicit tap does not ask again: the browser would refuse without a prompt.
    await afterClickWindow(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(screen.getByRole('alert')).toHaveTextContent('no se solicitó');
    // Re-enabled in site settings: the next explicit attempt is allowed.
    permissionChanges('granted'); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(2); expect(screen.getByRole('timer')).toBeVisible();
  });
  it('policy withdrawal or a zero quota during a hold cancels it and the release sends nothing', async () => {
    const view = mount(); await hold(); await flush(1200);
    view.update({ policy: policy({ remainingMessages: 0 }) });
    expect(screen.queryByRole('timer')).toBeNull(); up(); await flush(100);
    expect(reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
  it('a disabled chat (identity or access change) during a hold cancels it', async () => {
    const view = mount(); await hold(); await flush(1200);
    view.update({ disabled: true }); up(); await flush(100);
    expect(reserve).not.toHaveBeenCalled(); expect(trackStop).toHaveBeenCalled();
  });
  it('without queue capacity at release a valid hold recording returns as a recoverable preview', async () => {
    const view = mount(); await hold(); await flush(1400);
    view.update({ capacity: false }); up(); await settle();
    expect(reserve).not.toHaveBeenCalled(); expect(screen.getByLabelText('Vista previa del audio')).toBeVisible();
  });
  it('without capacity a too-short hold recording is not offered as a preview', async () => {
    Recorder.output = admittedAudioFixture(600);
    const view = mount(); await hold(); await flush(1400);
    view.update({ capacity: false }); up(); await settle();
    expect(screen.queryByLabelText('Vista previa del audio')).toBeNull(); expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.tooShort);
  });
  it.each([[600, 'short'], [1500, 'valid-length']])('a recorder that stops on its own during a hold (%i ms, %s) is an interruption, never a preview or a send', async duration => {
    Recorder.output = admittedAudioFixture(duration);
    mount(); await hold(); await flush(700);
    await act(async () => { Recorder.instances[0]!.end(); }); await settle();
    expect(screen.queryByRole('timer')).toBeNull(); expect(screen.queryByText(HOLD_COPY.release)).toBeNull();
    expect(screen.queryByLabelText('Vista previa del audio')).toBeNull(); expect(screen.queryByRole('button', { name: 'Enviar audio' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.interrupted); expect(trackStop).toHaveBeenCalled();
    // The finger is still down: its release neither sends nor restarts the interrupted attempt.
    move(-10); up(); compatibilityClick(); await settle();
    expect(reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(Recorder.instances).toHaveLength(1);
    expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
    // A new explicit recording is ordinary and keeps its own duration rules: a short one becomes a preview.
    Recorder.output = admittedAudioFixture(600); await afterClickWindow();
    fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(2); expect(screen.getByRole('timer')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Detener' })); await settle();
    expect(screen.getByLabelText('Vista previa del audio')).toBeVisible(); expect(screen.queryByRole('alert')).toBeNull();
  });
  it('an ordinary recording that stops on its own keeps its existing recoverable preview', async () => {
    Recorder.output = admittedAudioFixture(400);
    mount(); fireEvent.click(mic(), { detail: 0 }); await flush(600);
    await act(async () => { Recorder.instances[0]!.end(); }); await settle();
    expect(screen.getByLabelText('Vista previa del audio')).toBeVisible(); expect(screen.queryByRole('alert')).toBeNull();
    expect(reserve).not.toHaveBeenCalled();
  });
  it('an interrupted hold leaves an earlier detached preparation to finish on its own', async () => {
    let finish: (() => void) | undefined; const native = Blob.prototype.arrayBuffer;
    Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: function (this: Blob) { const pending = native.call(this); return new Promise(resolve => { finish = () => resolve(pending); }); } });
    mount(); await hold(); await flush(1600); up(); await flush();
    expect(reserve).toHaveBeenCalledTimes(1);
    Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: native });
    await afterClickWindow(); Recorder.output = admittedAudioFixture(600);
    await hold(); await flush(700);
    await act(async () => { Recorder.instances[1]!.end(); }); await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.interrupted);
    await act(async () => { finish?.(); }); await flush(20);
    expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 1500); expect(handoffs[0]!.abandon).not.toHaveBeenCalled();
    up(); await settle(); expect(reserve).toHaveBeenCalledTimes(1);
  });
  it('a hold never moves focus to the text draft (no virtual keyboard) and leaves outside focus alone', async () => {
    mount(); const draft = screen.getByRole('textbox', { name: 'Mensaje' });
    await hold(); await flush(1400); up(); await settleFulfil();
    expect(draft).not.toHaveFocus();
  });
});

describe('microphone permission and hold', () => {
  it('does not record or request again when a prepared track has ended', async () => {
    permissionState = 'prompt';
    const prepared = stream();
    getUserMedia.mockResolvedValueOnce(prepared);
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    prepared.getAudioTracks()[0]!.readyState = 'ended';
    permissionChanges('granted');
    await hold(); up();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(Recorder.instances).toHaveLength(0);
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    expect(reserve).not.toHaveBeenCalled();
  });

  it('rejects a prepared stream past its deadline even before its cleanup timer runs', async () => {
    permissionState = 'prompt';
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    permissionChanges('granted');
    const expired = performance.now() + 10001;
    vi.spyOn(performance, 'now').mockReturnValue(expired);
    await hold(); up();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(Recorder.instances).toHaveLength(0);
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    expect(reserve).not.toHaveBeenCalled();
  });

  it('recovers ordinary granted holds after a successful explicitly prepared recording', async () => {
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    mount(); await hold(); up(); await flush();
    await act(async () => { grant?.(stream()); }); await flush();
    await afterClickWindow();

    await hold(); up(); await afterClickWindow();
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();

    await hold(); await flush(1600); up(); await settleFulfil();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(reserve).toHaveBeenCalledTimes(1);

    await afterClickWindow();
    await hold();
    expect(getUserMedia).toHaveBeenCalledTimes(3);
    expect(Recorder.instances).toHaveLength(2);
    await flush(1600); up(); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(2);
  });

  it.each([['prompt'], ['unsupported']] as const)('with permission %s a long press records nothing and offers explicit enabling, which prepares one stream for the next gesture', async state => {
    permissionState = state;
    mount(); await hold();
    expect(getUserMedia).not.toHaveBeenCalled(); expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    // The release of that press is consumed: no recording, no send, no ordinary recording from its click.
    up(); compatibilityClick(); await flush(100);
    expect(getUserMedia).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
    await afterClickWindow(); fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(trackStop).not.toHaveBeenCalled(); expect(Recorder.instances).toHaveLength(0);
    expect(screen.getByText(HOLD_COPY.enabled)).toBeVisible();
    // Access is now known for this document: a hold records and sends normally, without another prompt-time request.
    await hold(); await flush(1600); up(); await settleFulfil();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 1500);
  });
  it.each(['timeout', 'pagehide', 'close'])('releases the unused prepared microphone on %s', async reason => {
    permissionState = 'prompt';
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    if (reason === 'timeout') await flush(10000);
    if (reason === 'pagehide') fireEvent(window, new Event('pagehide'));
    if (reason === 'close') fireEvent.click(screen.getByRole('button', { name: 'Cerrar micrófono' }));
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(Recorder.instances).toHaveLength(0);
    expect(screen.queryByText(HOLD_COPY.enabled)).toBeNull();
  });
  it('an ordinary tap still requests the microphone while permission is undecided, without treating past access as a durable grant', async () => {
    permissionState = 'prompt';
    mount(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(screen.getByRole('button', { name: 'Detener' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar grabación' }));
    await hold(); expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible(); expect(getUserMedia).toHaveBeenCalledTimes(1); up();
  });
  it.each(['prompt', 'unsupported'] as const)('recent capture allows consecutive holds with %s permission', async state => {
    permissionState = state;
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    for (let count = 1; count <= 3; count++) {
      await hold(); await flush(1600); up(); await settleFulfil();
      expect(getUserMedia).toHaveBeenCalledTimes(count);
      expect(trackStop).toHaveBeenCalledTimes(count);
      expect(reserve).toHaveBeenCalledTimes(count);
      await afterClickWindow();
    }
    await flush(30000); await hold(); up();
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    expect(getUserMedia).toHaveBeenCalledTimes(3);
  });

  it.each(['slow grant', 'pagehide'])('requires preparation after %s despite a recent capture', async reason => {
    permissionState = 'prompt';
    mount(); fireEvent.click(mic()); await flush(1600);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' })); await settleFulfil();
    if (reason === 'slow grant') {
      let grant!: (value: ReturnType<typeof stream>) => void;
      getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
      await hold(); await flush(600); await act(async () => grant(stream()));
      await flush(1600); up(); await settleFulfil(); await afterClickWindow();
    } else fireEvent(window, new Event('pagehide'));
    const requests = getUserMedia.mock.calls.length;
    await hold(); up();
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    expect(getUserMedia).toHaveBeenCalledTimes(requests);
  });

  it.each([
    ['prompt', 'interrupted'], ['unsupported', 'interrupted'],
    ['prompt', 'slow'], ['unsupported', 'slow'],
  ] as const)('recovers direct holds with %s permission after reacquisition was %s', async (state, outcome) => {
    permissionState = state;
    mount(); fireEvent.click(mic()); await flush(1600);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' })); await settleFulfil();

    let grant!: (value: ReturnType<typeof stream>) => void;
    getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    await hold(); await flush(600);
    if (outcome === 'interrupted') up();
    await act(async () => grant(stream()));
    if (outcome === 'slow') {
      await flush(1600); up(); await settleFulfil();
    }
    const sent = outcome === 'slow' ? 2 : 1;
    expect(Recorder.instances).toHaveLength(sent);
    expect(reserve).toHaveBeenCalledTimes(sent);
    expect(trackStop).toHaveBeenCalledTimes(2);

    await afterClickWindow(); await hold(); up(); await afterClickWindow();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    await hold(); await flush(1600); up(); await settleFulfil();
    expect(getUserMedia).toHaveBeenCalledTimes(3);
    expect(trackStop).toHaveBeenCalledTimes(3);

    await afterClickWindow(); await hold();
    expect(getUserMedia).toHaveBeenCalledTimes(4);
    expect(screen.getByRole('timer')).toBeVisible();
    await flush(1600); up(); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(sent + 2);
    expect(trackStop).toHaveBeenCalledTimes(4);
  });

  it.each(['late grant', 'late rejection', 'dismissed prompt'])('retires optimistic access after %s', async outcome => {
    permissionState = 'prompt';
    mount(); fireEvent.click(mic()); await flush(1600);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' })); await settleFulfil();
    let grant!: (value: ReturnType<typeof stream>) => void, reject!: (error: Error) => void;
    getUserMedia.mockImplementationOnce(() => new Promise((resolve, fail) => { grant = resolve; reject = fail; }));
    await hold();
    if (outcome !== 'dismissed prompt') {
      await flush(550);
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar solicitud' }));
    }
    await act(async () => {
      if (outcome === 'late grant') grant(stream());
      else reject(new DOMException('user dismissed', 'NotAllowedError'));
    });
    if (outcome === 'dismissed prompt') {
      expect(screen.getByRole('alert')).toHaveTextContent(AUDIO_FAILURE_COPY.permission);
      expect(screen.getByRole('alert')).not.toHaveTextContent('NotAllowedError');
    } else expect(screen.queryByRole('alert')).toBeNull();
    up(); await afterClickWindow(); await hold(); up();
    expect(screen.getByText(HOLD_COPY.enableNeeded)).toBeVisible();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(Recorder.instances).toHaveLength(1);
    expect(reserve).toHaveBeenCalledTimes(1);
  });
  it('a blocked permission is never requested by a hold, a tap or enabling', async () => {
    permissionState = 'denied';
    mount(); await hold(); up(); await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(AUDIO_FAILURE_COPY.blocked);
    expect(screen.getByRole('alert')).toHaveTextContent('Detalle técnico: no se solicitó · permiso bloqueado');
    await afterClickWindow(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(getUserMedia).not.toHaveBeenCalled(); expect(screen.queryByRole('timer')).toBeNull();
  });
  it('shows actionable feedback when site permission is revoked during preparation', async () => {
    permissionState = 'prompt';
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    permissionChanges('denied');
    expect(screen.getByRole('alert')).toHaveTextContent(AUDIO_FAILURE_COPY.blocked);
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(HOLD_COPY.enabled)).toBeNull();
    expect(Recorder.instances).toHaveLength(0);
  });
  it('a pending enabling request can be abandoned; its late grant is released and enables nothing visible', async () => {
    permissionState = 'prompt';
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    expect(screen.getByText(HOLD_COPY.enabling)).toBeVisible(); expect(mic()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar solicitud' }));
    expect(screen.queryByText(HOLD_COPY.enabling)).toBeNull(); expect(mic()).toBeEnabled();
    await act(async () => { grant?.(stream()); }); await flush();
    expect(trackStop).toHaveBeenCalledTimes(1); expect(screen.queryByText(HOLD_COPY.enabled)).toBeNull(); expect(Recorder.instances).toHaveLength(0);
  });
  it('an enabling request still pending at unmount releases its late stream', async () => {
    permissionState = 'prompt';
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
    const view = mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    view.unmount(); await act(async () => { grant?.(stream()); }); await flush();
    expect(trackStop).toHaveBeenCalledTimes(1); expect(Recorder.instances).toHaveLength(0);
  });
  it.each([

    ['NotAllowedError', 'granted', AUDIO_FAILURE_COPY.system, 'permiso concedido'],
    ['SecurityError', 'prompt', AUDIO_FAILURE_COPY.policy, 'permiso sin decidir'],
    ['NotFoundError', 'granted', AUDIO_FAILURE_COPY.device, 'permiso concedido'],
  ] as const)('an explicit tap distinguishes %s with permission %s', async (name, state, copy, label) => {
    permissionState = state; getUserMedia.mockRejectedValueOnce(new DOMException('localized text', name));
    mount(); await flush(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(copy); expect(screen.getByRole('alert')).toHaveTextContent(`Detalle técnico: ${name} · ${label}`);
    expect(screen.getByRole('alert')).not.toHaveTextContent('localized text');
  });
  it('a hold whose granted state turns out wrong still never records after an early release', async () => {
    // The state said granted, yet the browser prompts: releasing during it cancels and a late grant is released.
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
    mount(); await hold(); up(); await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.permissionReleased);
    await act(async () => { grant?.(stream()); }); await flush();
    expect(trackStop).toHaveBeenCalledTimes(1); expect(Recorder.instances).toHaveLength(0);
  });
});

describe('hold presentation', () => {
  const section = () => screen.getByRole('region', { name: 'Audio y mensaje' });
  const strip = () => document.querySelector<HTMLElement>('.chat-hold-strip');
  it('a press shows pressed feedback at once and clears it when the press ends', async () => {
    mount(); down();
    expect(mic()).toHaveAttribute('data-pressed');
    await flush(100); up(); expect(mic()).not.toHaveAttribute('data-pressed');
  });
  it('recording keeps the composer row and its draft mounted under a strip anchored on the microphone', async () => {
    mount(); const draft = screen.getByRole('textbox', { name: 'Mensaje' });
    fireEvent.change(draft, { target: { value: 'Borrador en curso' } });
    await hold(); await flush(1100);
    expect(section()).toHaveAttribute('data-hold', 'active'); expect(strip()).toHaveAttribute('data-stage', 'active');
    expect(screen.getByRole('timer')).toHaveTextContent('0:01');
    expect(strip()!.querySelector('.chat-hold-control')).not.toBeNull(); expect(screen.getByText(HOLD_COPY.slide)).toBeVisible();
    // The draft and the resting microphone stay in the DOM: nothing remounts, nothing is focused.
    expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(draft); expect(draft).toHaveValue('Borrador en curso'); expect(draft).not.toHaveFocus();
    expect(mic()).toBeInTheDocument(); up(); await settleFulfil();
  });
  it('the control and its cancel hint follow the finger reversibly, with growing emphasis, then commit to the trash', async () => {
    mount(); await hold(); await flush(1200);
    move(-30);
    expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('-30px'); expect(strip()!.style.getPropertyValue('--hold-progress')).toBe('0.375');
    expect(strip()).not.toHaveAttribute('data-near-cancel');
    move(-HOLD_CANCEL_DISTANCE_PX + 1);
    expect(strip()!.style.getPropertyValue('--hold-dx')).toBe(`${-HOLD_CANCEL_DISTANCE_PX + 1}px`);
    expect(strip()).toHaveAttribute('data-near-cancel'); expect(screen.getByText(HOLD_COPY.slideNear)).toBeVisible();
    // Before the threshold the movement is reversible and the recording continues.
    move(-20); expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('-20px'); expect(strip()).not.toHaveAttribute('data-near-cancel');
    // Inside the dead zone nothing follows the finger.
    move(-HOLD_AXIS_DEAD_ZONE_PX + 2); expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('0px');
    expect(screen.getByRole('timer')).toBeVisible();
    move(-HOLD_CANCEL_DISTANCE_PX);
    expect(strip()).toHaveAttribute('data-stage', 'discard'); expect(strip()!.querySelector('.chat-hold-trash')).not.toBeNull();
    expect(screen.queryByRole('timer')).toBeNull(); expect(trackStop).toHaveBeenCalled();
    // Committed: moving back and releasing does not resurrect or send it.
    move(0); up(); await flush(250);
    expect(strip()).toBeNull(); expect(section()).not.toHaveAttribute('data-hold'); expect(reserve).not.toHaveBeenCalled();
    expect(announced()).toBe(HOLD_COPY.discarded); expect(visibleText()).not.toContain('No se envió');
  });
  it('release reserves at once while the control animates back, then the ordinary composer is shown', async () => {
    mount(); await hold(); await flush(1600); move(-20); up();
    // The reservation is not delayed by the animation.
    expect(reserve).toHaveBeenCalledTimes(1); expect(strip()).toHaveAttribute('data-stage', 'release');
    expect(screen.queryByRole('timer')).toBeNull(); expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBeInTheDocument();
    await flush(210); expect(strip()).toBeNull(); expect(section()).not.toHaveAttribute('data-hold');
    await settleFulfil(); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it('the duration limit sends with the same return animation', async () => {
    Recorder.output = admittedAudioFixture(2500);
    mount({ policy: policy({ maxDurationMillis: 3000 }) }); await hold(); await flush(2600);
    expect(reserve).toHaveBeenCalledTimes(1); expect(strip()).toHaveAttribute('data-stage', 'release');
    up(); await flush(250); expect(strip()).toBeNull(); expect(reserve).toHaveBeenCalledTimes(1);
  });
  it('an interruption retires the strip at once, without an exit animation', async () => {
    mount(); await hold(); await flush(1200);
    fireEvent.pointerCancel(document.body, pointer);
    expect(strip()).toBeNull(); expect(section()).not.toHaveAttribute('data-hold'); expect(reserve).not.toHaveBeenCalled();
  });
  it('with reduced motion the exits are immediate', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
    mount(); await hold(); await flush(1600); up();
    expect(strip()).toBeNull(); expect(reserve).toHaveBeenCalledTimes(1);
    await afterClickWindow(); await hold(); await flush(1200); move(-HOLD_CANCEL_DISTANCE_PX);
    expect(strip()).toBeNull(); up();
  });
});

/**
 * jsdom has no layout: a fake one where an alert above the composer row pushes the row down by 24 px, as the
 * browser does, so geometry ownership can be checked against the committed layout.
 */
function fakeLayout() {
  const layout = { rowTop: 100 };
  const rect = (x: number, y: number, width: number, height: number) => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect;
  // Notices above the row push it down while they are in the DOM: an error by 24 px, the enabling panel by 40 px.
  const shift = () => (document.querySelector('.chat-audio-composer > [role=alert]') ? 24 : 0) + (document.querySelector('.chat-microphone-enable') ? 40 : 0);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('section.chat-audio-composer')) return rect(0, 0, 390, 300);
    if (this.matches('.chat-composer-row')) return rect(8, layout.rowTop + shift(), 374, 44);
    if (this.matches('.chat-microphone')) return rect(330, layout.rowTop + shift(), 44, 44);
    return rect(0, 0, 0, 0);
  });
  return layout;
}

describe('hold geometry (WEB-AUDIO-02)', () => {
  const strip = () => document.querySelector<HTMLElement>('.chat-hold-strip');
  const placed = () => ({ top: strip()?.style.getPropertyValue('--hold-top'), micX: strip()?.style.getPropertyValue('--hold-mic-x'), micY: strip()?.style.getPropertyValue('--hold-mic-y') });
  it('an immediate second hold after a cancellation is placed on the resting microphone', async () => {
    fakeLayout(); mount(); await hold(); await flush(1200);
    expect(placed()).toEqual({ top: '100px', micX: '344px', micY: '22px' });
    move(-HOLD_CANCEL_DISTANCE_PX); up(); await flush(250);
    expect(visibleText()).not.toContain('No se envió');
    await afterClickWindow(); await hold(); await flush(400);
    expect(strip()).toHaveAttribute('data-stage', 'active'); expect(placed()).toEqual({ top: '100px', micX: '344px', micY: '22px' });
    up(); await settle();
  });
  it('a hold after an error above the row is measured once the error is cleared, not at press time', async () => {
    fakeLayout(); mount(); await hold(); await flush(400); up(); await flush();
    // The too-short error pushes the resting microphone down while it is shown.
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.tooShort);
    await afterClickWindow(); await hold(); await flush(400);
    expect(screen.queryByRole('alert')).toBeNull(); expect(placed().top).toBe('100px');
    up(); await settle();
  });
  it('a hold after the enabling notice disappears is measured on the final row', async () => {
    const layout = fakeLayout(); permissionState = 'prompt';
    mount(); await hold(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: HOLD_COPY.enable })); await flush();
    expect(screen.getByText(HOLD_COPY.enabled)).toBeVisible();
    // The notice moves the row down while it is shown; the hold removes it in the render that starts it.
    expect(layout.rowTop).toBe(100); await hold(); await flush(400);
    expect(screen.queryByText(HOLD_COPY.enabled)).toBeNull(); expect(placed().top).toBe('100px');
    up(); await settle();
  });
  it('a layout change while held (rotation, viewport) moves the strip with the row', async () => {
    const layout = fakeLayout(); mount(); await hold(); await flush(600);
    layout.rowTop = 60; act(() => { window.dispatchEvent(new Event('resize')); });
    expect(placed().top).toBe('60px');
    up(); await settle();
  });
  it('an earlier exit animation never overwrites a new active hold, which starts from rest', async () => {
    mount(); await hold(); await flush(1200);
    drag(-HOLD_CANCEL_DISTANCE_PX + 2, 0); drag(-HOLD_CANCEL_DISTANCE_PX, 0); up(); await afterClickWindow();
    await hold(); await flush(200);
    expect(strip()).toHaveAttribute('data-stage', 'active'); expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('0px');
    await flush(1000); expect(strip()).toHaveAttribute('data-stage', 'active'); expect(screen.getByRole('timer')).toBeVisible();
    up(); await settleFulfil(); expect(handoffs).toHaveLength(1);
  });
});

describe('hold lock gesture (WEB-AUDIO-02)', () => {
  const strip = () => document.querySelector<HTMLElement>('.chat-hold-strip');
  const lockedRow = () => document.querySelector('.chat-recording-locked');
  const lockAffordance = () => strip()?.querySelector('.chat-hold-lock') ?? null;
  async function lock() { await hold(); await flush(200); drag(0, -30); drag(0, -HOLD_LOCK_DISTANCE_PX); }
  it('the lock affordance appears with the active recording, not while permission is pending', async () => {
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    mount(); await hold();
    expect(lockAffordance()).toBeNull();
    await act(async () => { grant?.(stream()); }); await flush();
    expect(lockAffordance()).not.toBeNull(); expect(strip()).toHaveAttribute('data-stage', 'active');
    up(); await settle();
  });
  it('a partial upward drag follows the finger and is reversible before the threshold', async () => {
    mount(); await hold(); await flush(1200);
    drag(0, -30);
    expect(strip()!.style.getPropertyValue('--hold-dy')).toBe('-30px'); expect(strip()!.style.getPropertyValue('--hold-lock')).toBe('0.375');
    expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('0px'); expect(lockAffordance()).not.toHaveAttribute('data-near');
    drag(0, -HOLD_LOCK_DISTANCE_PX + 2); expect(lockAffordance()).toHaveAttribute('data-near');
    drag(0, -20); expect(strip()!.style.getPropertyValue('--hold-dy')).toBe('-20px'); expect(lockAffordance()).not.toHaveAttribute('data-near');
    drag(0, 0); expect(strip()!.style.getPropertyValue('--hold-dy')).toBe('0px');
    expect(lockedRow()).toBeNull(); up(); await settleFulfil();
    // Back at rest the release sends as usual.
    expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1);
  });
  it('the threshold locks exactly once, keeping the same recorder, stream and timer; the release neither sends nor stops', async () => {
    mount(); await lock();
    expect(lockedRow()).not.toBeNull(); expect(strip()).toBeNull(); expect(announced()).toBe(HOLD_COPY.locked);
    expect(screen.getByRole('button', { name: 'Detener' })).toBeVisible(); expect(screen.getByRole('button', { name: 'Enviar audio' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cancelar grabación' })).toBeVisible();
    // Further movement of the same press neither cancels nor locks again.
    drag(0, -200); drag(-200, -200); drag(-200, 0);
    expect(lockedRow()).not.toBeNull(); expect(Recorder.instances).toHaveLength(1); expect(Recorder.instances[0]!.state).toBe('recording');
    up(-200); compatibilityClick(); await flush(2000);
    expect(getUserMedia).toHaveBeenCalledTimes(1); expect(trackStop).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
    // The timer continues from the press: no reset at the lock or the release.
    expect(screen.getByRole('timer')).toHaveTextContent('0:02');
  });
  it.each(['Enviar audio', 'Detener', 'Cancelar grabación'])('the compatibility click of the locking press does not activate %s', async name => {
    mount(); await lock(); up();
    // The click a browser derives from the press may land on a control that appeared under the finger.
    fireEvent.click(screen.getByRole('button', { name }), { detail: 1 }); await settle();
    expect(lockedRow()).not.toBeNull(); expect(reserve).not.toHaveBeenCalled(); expect(trackStop).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
    // A later deliberate click is the person's: it works.
    await afterClickWindow(); fireEvent.click(screen.getByRole('button', { name }), { detail: 1 }); await settle();
    expect(lockedRow()).toBeNull();
  });
  it('a deliberate tap right after the locking release is not swallowed as its compatibility click', async () => {
    mount(); await lock(); up(); await flush(200);
    const button = screen.getByRole('button', { name: 'Enviar audio' });
    fireEvent.pointerDown(button, { ...pointer, pointerId: 7 }); fireEvent.pointerUp(button, { ...pointer, pointerId: 7 }); fireEvent.click(button, { detail: 1 });
    await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(lockedRow()).toBeNull();
  });
  it('explicit discard after the lock releases the microphone and sends nothing', async () => {
    mount(); await lock(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar grabación' }), { detail: 1 }); await settle();
    expect(lockedRow()).toBeNull(); expect(trackStop).toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Vista previa del audio')).toBeNull(); expect(announced()).toBe(HOLD_COPY.discarded); expect(mic()).toBeEnabled();
  });
  it('explicit send after the lock reserves and fulfils exactly once', async () => {
    mount(); await lock(); up(); await flush(1500);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }), { detail: 1 }); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 1500);
    expect(lockedRow()).toBeNull(); expect(mic()).toBeInTheDocument();
  });
  it('stop and review after the lock produces the validated preview', async () => {
    mount(); await lock(); up(); await flush(1500);
    fireEvent.click(screen.getByRole('button', { name: 'Detener' }), { detail: 1 }); await settle();
    expect(screen.getByLabelText('Vista previa del audio')).toBeVisible(); expect(reserve).not.toHaveBeenCalled(); expect(lockedRow()).toBeNull();
  });
  it.each(['Enviar audio', 'Detener'])('a short locked recording cannot bypass the hold minimum through %s', async name => {
    Recorder.output = admittedAudioFixture(HOLD_MINIMUM_MS - 100);
    mount(); await lock(); up(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name }), { detail: 1 }); await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.tooShort); expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
    if (name === 'Enviar audio') { expect(handoffs[0]!.abandon).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).not.toHaveBeenCalled(); }
  });
  it('the duration limit sends a locked recording once after its press was released', async () => {
    Recorder.output = admittedAudioFixture(2500);
    mount({ policy: policy({ maxDurationMillis: 3000 }) }); await lock(); up(); compatibilityClick();
    await flush(2600); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1); expect(lockedRow()).toBeNull();
    await flush(500); expect(reserve).toHaveBeenCalledTimes(1); expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
  it('the duration limit sends a locked recording once while its press is still down; the later release does nothing', async () => {
    Recorder.output = admittedAudioFixture(2500);
    mount({ policy: policy({ maxDurationMillis: 3000 }) }); await lock();
    await flush(2600); await settleFulfil();
    expect(reserve).toHaveBeenCalledTimes(1); expect(handoffs[0]!.fulfil).toHaveBeenCalledTimes(1); expect(lockedRow()).toBeNull();
    up(); compatibilityClick(); await flush(100);
    expect(reserve).toHaveBeenCalledTimes(1); expect(getUserMedia).toHaveBeenCalledTimes(1); expect(Recorder.instances).toHaveLength(1);
  });
  it('a diagonal press committed to cancelling never locks, and one committed to locking never cancels', async () => {
    mount(); await hold(); await flush(1200);
    drag(-30, -10); drag(-30, -HOLD_LOCK_DISTANCE_PX - 20);
    expect(lockedRow()).toBeNull(); expect(strip()!.style.getPropertyValue('--hold-dy')).toBe('0px');
    drag(-HOLD_CANCEL_DISTANCE_PX, -HOLD_LOCK_DISTANCE_PX - 20);
    expect(screen.queryByRole('timer')).toBeNull(); expect(lockedRow()).toBeNull(); up(); await afterClickWindow();
    await hold(); await flush(1200);
    drag(-5, -30); drag(-HOLD_CANCEL_DISTANCE_PX - 20, -40);
    expect(screen.getByRole('timer')).toBeVisible(); expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('0px');
    drag(-HOLD_CANCEL_DISTANCE_PX - 20, -HOLD_LOCK_DISTANCE_PX);
    expect(lockedRow()).not.toBeNull(); drag(-HOLD_CANCEL_DISTANCE_PX - 40, 0); expect(lockedRow()).not.toBeNull();
    up(); await flush(100); expect(reserve).not.toHaveBeenCalled(); expect(Recorder.instances).toHaveLength(2);
  });
  it('returning inside the dead zone allows choosing the other direction', async () => {
    mount(); await hold(); await flush(1200);
    drag(0, -40); drag(2, -2); drag(-40, 0);
    expect(strip()!.style.getPropertyValue('--hold-dx')).toBe('-40px'); expect(strip()!.style.getPropertyValue('--hold-dy')).toBe('0px');
    up(); await settleFulfil(); expect(handoffs).toHaveLength(1);
  });
});

describe('locked recording ownership (WEB-AUDIO-02)', () => {
  const lockedRow = () => document.querySelector('.chat-recording-locked');
  async function lockAndRelease() { await hold(); await flush(200); drag(0, -HOLD_LOCK_DISTANCE_PX); up(); await flush(); expect(lockedRow()).not.toBeNull(); }
  it('a pending permission cannot be locked; a late grant under the finger is an ordinary active hold', async () => {
    let grant: ((value: unknown) => void) | undefined;
    getUserMedia.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    mount(); await hold(); drag(0, -HOLD_LOCK_DISTANCE_PX - 30);
    expect(lockedRow()).toBeNull();
    await act(async () => { grant?.(stream()); }); await flush();
    expect(lockedRow()).toBeNull(); expect(document.querySelector('.chat-hold-strip')).toHaveAttribute('data-stage', 'active');
    up(); await settle(); expect(lockedRow()).toBeNull();
  });
  it('a recorder that stops on its own after the lock is an interruption, never a preview or a send', async () => {
    mount(); await lockAndRelease(); await flush(1500);
    await act(async () => { Recorder.instances[0]!.end(); }); await settle();
    expect(lockedRow()).toBeNull(); expect(screen.getByRole('alert')).toHaveTextContent(HOLD_COPY.interrupted);
    expect(screen.queryByLabelText('Vista previa del audio')).toBeNull(); expect(reserve).not.toHaveBeenCalled(); expect(trackStop).toHaveBeenCalled();
  });
  it.each([
    ['a hidden document', () => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'); fireEvent(document, new Event('visibilitychange')); }],
    ['pagehide', () => { fireEvent(window, new Event('pagehide')); }],
  ])('%s after the pointer was released cancels the locked recording', async (_name, leave) => {
    mount(); await lockAndRelease(); await flush(1500);
    act(() => { leave(); }); await settle();
    expect(lockedRow()).toBeNull(); expect(screen.queryByRole('timer')).toBeNull(); expect(trackStop).toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled(); expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
  });
  it('unmount after the pointer was released releases the microphone', async () => {
    const view = mount(); await lockAndRelease(); await flush(1500);
    view.unmount(); await settle();
    expect(trackStop).toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
  });
  it.each([
    ['policy withdrawal', { policy: policy({ enabled: false }) }],
    ['a zero quota', { policy: policy({ remainingMessages: 0 }) }],
    ['identity replacement or a restricted chat (disabled)', { disabled: true }],
  ])('%s while locked cancels the recording', async (_name, next) => {
    const view = mount(); await lockAndRelease(); await flush(1500);
    view.update(next); await settle();
    expect(lockedRow()).toBeNull(); expect(trackStop).toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
  it('without queue capacity a locked send keeps the recoverable preview', async () => {
    const view = mount(); await lockAndRelease(); await flush(1500);
    view.update({ capacity: false }); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }), { detail: 1 }); await settle();
    expect(reserve).not.toHaveBeenCalled(); expect(screen.getByLabelText('Vista previa del audio')).toBeVisible(); expect(lockedRow()).toBeNull();
  });
  it('a locked recording leaves an earlier detached preparation to finish on its own', async () => {
    let finish: (() => void) | undefined; const native = Blob.prototype.arrayBuffer;
    Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: function (this: Blob) { const pending = native.call(this); return new Promise(resolve => { finish = () => resolve(pending); }); } });
    mount(); await hold(); await flush(1600); up(); await flush();
    expect(reserve).toHaveBeenCalledTimes(1);
    Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: native });
    await afterClickWindow(); await lockAndRelease(); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar grabación' }), { detail: 1 }); await settle();
    await act(async () => { finish?.(); }); await flush(20);
    expect(handoffs[0]!.fulfil).toHaveBeenCalledWith(expect.any(Blob), 1500); expect(handoffs[0]!.abandon).not.toHaveBeenCalled();
    expect(reserve).toHaveBeenCalledTimes(1);
  });
  it.each(['Cancelar grabación', 'Enviar audio', 'Detener'])('after a locked recording ends through %s, a later tap recording is ordinary, not locked', async name => {
    mount(); await lockAndRelease(); await flush(1500); await afterClickWindow();
    fireEvent.click(screen.getByRole('button', { name }), { detail: 1 }); await settle();
    if (name === 'Detener') fireEvent.click(screen.getByRole('button', { name: 'Eliminar grabación' }));
    expect(lockedRow()).toBeNull();
    fireEvent.click(mic(), { detail: 0 }); await flush();
    expect(screen.getByRole('timer')).toHaveTextContent(/^Grabando: 0 s/); expect(lockedRow()).toBeNull();
  });
  it('locking never moves focus to the text draft', async () => {
    mount(); const draft = screen.getByRole('textbox', { name: 'Mensaje' });
    await lockAndRelease(); await flush(1500);
    expect(draft).not.toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }), { detail: 0 }); await settleFulfil();
    expect(draft).not.toHaveFocus();
  });
});
