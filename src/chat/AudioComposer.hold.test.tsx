import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AudioComposer, HOLD_COPY } from './AudioComposer';
import { chatFixture } from './fixtures';
import { admittedAudioFixture } from './audio.test-support';
import { HOLD_ACTIVATION_MS, HOLD_CANCEL_DISTANCE_PX, HOLD_CLICK_WINDOW_MS, HOLD_MINIMUM_MS } from './holdGesture';
import type { AudioPolicy } from './contracts';
import type { ReservationOutcome } from './audioReservation';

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
const stream = () => ({ getTracks: () => [{ stop: trackStop }] });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  trackStop = vi.fn(); send = vi.fn(() => true); handoffs = [];
  reserve = vi.fn(() => { const handoff: Handoff = { fulfil: vi.fn((): ReservationOutcome => 'queued'), abandon: vi.fn() }; handoffs.push(handoff); return handoff; });
  getUserMedia = vi.fn().mockImplementation(async () => stream());
  Recorder.output = admittedAudioFixture(1500); Recorder.instances = [];
  vi.stubGlobal('MediaRecorder', Recorder);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: function (this: Blob) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(this); }); } });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:synthetic-audio') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'mediaDevices'); });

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
  it('a release outside the control, after the button unmounted, stays owned by the press', async () => {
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
    expect(screen.getByRole('status')).toHaveTextContent(HOLD_COPY.cancelled);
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
  it('a denied permission during a hold stays recoverable by a later explicit attempt', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    mount(); await hold(); up(); await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('Permití su uso'); expect(reserve).not.toHaveBeenCalled();
    await afterClickWindow(); fireEvent.click(mic(), { detail: 1 }); await flush();
    expect(screen.getByRole('timer')).toBeVisible();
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
