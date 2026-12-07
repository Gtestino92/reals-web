import { StrictMode, useRef } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { useTapDraftFocus } from './ChatControls';
import { ReplySwipe } from './ReplySwipe';
import { SecondChat } from './SecondChat';
import { SecondChatSession } from './SecondChatSession';
import { secondHarness } from './secondFixtures';

// jsdom never moves focus on mousedown, so a retained focus alone proves nothing: every tap below also
// asserts whether its mousedown default (the browser's focus transfer) was actually cancelled.
function pointer(target: Element, type: string, x = 0, y = 0, pointerType = 'touch', { primary = true, button = 0, id = 1 } = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button });
  Object.defineProperties(event, { pointerId: { value: id }, isPrimary: { value: primary }, pointerType: { value: pointerType } });
  fireEvent(target, event);
  return event;
}
/** A touch tap as Chrome dispatches it: pointer events, then the compatibility mousedown. Returns whether it kept its default. */
const tap = (target: Element, pointerType = 'touch', button = 0) => {
  pointer(target, 'pointerdown', 0, 0, pointerType, { button }); pointer(target, 'pointerup', 0, 0, pointerType, { button });
  return fireEvent.mouseDown(target, { button });
};
const dialogDescriptors = { showModal: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'), close: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close') };
beforeEach(() => {
  localStorage.clear();
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  // Native modal focusing steps: showModal() moves focus to the dialog's first focusable control.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.open = true; this.querySelector<HTMLElement>('button:not(:disabled)')?.focus(); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
});
afterEach(() => {
  for (const [name, descriptor] of Object.entries(dialogDescriptors)) if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

function Surface({ reply, react }: { reply: () => void; react: () => void }) {
  const draft = useRef<HTMLTextAreaElement>(null), tapFocus = useTapDraftFocus(draft);
  return <>
    <ol aria-label="Mensajes" {...tapFocus}><li><ReplySwipe enabled label="Responder prueba" onReply={reply}>
      <article><p>Texto del mensaje</p><input type="range" aria-label="Posición del audio"/></article>
    </ReplySwipe><button type="button" aria-label="Reaccionar con corazón" onClick={react}/></li></ol>
    <textarea aria-label="Mensaje" ref={draft}/>
    <textarea aria-label="Detalle ajeno"/>
  </>;
}
const surface = () => {
  const reply = vi.fn(), react = vi.fn();
  render(<StrictMode><Surface reply={reply} react={react}/></StrictMode>);
  return { reply, react, text: screen.getByText('Texto del mensaje'), draft: screen.getByRole('textbox', { name: 'Mensaje' }) };
};

it('keeps the owned, focused draft on an ordinary touch tap and never focuses it otherwise', () => {
  const { text, draft, react } = surface();
  draft.focus();
  expect(tap(text)).toBe(false);
  expect(draft).toHaveFocus();
  // Controls inside the surface still activate; only their focus transfer is withheld.
  const heart = screen.getByRole('button', { name: 'Reaccionar con corazón' });
  expect(tap(heart)).toBe(false); fireEvent.click(heart);
  expect(react).toHaveBeenCalledTimes(1); expect(draft).toHaveFocus();
  draft.blur();
  expect(tap(text)).toBe(true);
  expect(document.body).toHaveFocus();
});

it('never preserves an unrelated textarea', () => {
  const { text, draft } = surface();
  const other = screen.getByRole('textbox', { name: 'Detalle ajeno' });
  other.focus();
  expect(tap(text)).toBe(true);
  expect(other).toHaveFocus(); expect(draft).not.toHaveFocus();
});

it('keeps mouse, pen, secondary buttons, native fields and visible selections native', () => {
  const { text, draft } = surface();
  draft.focus();
  // Desktop text selection and Shift-drag start from an uncancelled mouse mousedown.
  expect(tap(text, 'mouse')).toBe(true);
  expect(tap(text, 'pen')).toBe(true);
  expect(tap(text, 'touch', 2)).toBe(true);
  expect(tap(screen.getByRole('slider', { name: 'Posición del audio' }))).toBe(true);
  // A tap that dismisses a long-press selection inside the timeline stays native.
  const range = document.createRange(); range.selectNodeContents(text);
  window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
  expect(window.getSelection()!.isCollapsed).toBe(false);
  expect(tap(text)).toBe(true);
  window.getSelection()!.removeAllRanges();
  // A mouse mousedown is never mistaken for a preceding touch.
  pointer(text, 'pointerdown', 0, 0, 'touch'); pointer(text, 'pointercancel', 0, 40, 'touch');
  pointer(text, 'pointerdown', 0, 0, 'mouse');
  expect(fireEvent.mouseDown(text, { button: 0 })).toBe(true);
});

it('leaves scrolling, multi-touch and swipe-to-reply pointer streams uncancelled', () => {
  const { text, draft, reply } = surface();
  draft.focus();
  // Vertical scroll: the browser cancels the pointer and dispatches no compatibility mousedown.
  const streams = [pointer(text, 'pointerdown', 0, 0), pointer(text, 'pointermove', 0, 40), pointer(text, 'pointercancel', 0, 40)];
  // A second finger (pinch) never changes the owner's input type.
  streams.push(pointer(text, 'pointerdown', 0, 0, 'touch', { id: 1 }), pointer(text, 'pointerdown', 30, 30, 'touch', { id: 2, primary: false }),
    pointer(text, 'pointercancel', 0, 0, 'touch', { id: 1 }), pointer(text, 'pointercancel', 30, 30, 'touch', { id: 2, primary: false }));
  expect(streams.map(event => event.defaultPrevented)).toEqual(Array(streams.length).fill(false));
  // Swipe-to-reply keeps its capture and threshold arbitration.
  const start = pointer(text, 'pointerdown', 0, 0);
  pointer(text, 'pointermove', 70, 0); pointer(text, 'pointerup', 70, 0);
  expect(start.defaultPrevented).toBe(false);
  expect(Element.prototype.setPointerCapture).toHaveBeenCalled();
  expect(reply).toHaveBeenCalledTimes(1);
  expect(draft).toHaveFocus();
});

// Second Chat: incoming requests, decisions and the local resolution dialog.
type Harness = ReturnType<typeof secondHarness>;
function mountSecond(h: Harness) {
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me', 'María');
  const view = render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="María" restoredSession={session} onHome={vi.fn()}/>);
  return { session, view };
}
function delay() {
  let release!: () => void;
  const until = new Promise<void>(resolve => { release = resolve; });
  return { until, release };
}
const completion = (h: Harness, mine: boolean) => ({
  id: mine ? 'created' : 'r', type: 'MUTUAL_COMPLETION' as const, status: 'PENDING' as const, requesterUserId: mine ? 'me' : 'them', responderUserId: mine ? 'them' : 'me',
  referenceMessageId: null, createdAt: h.status.serverTime, expiresAt: new Date(Date.parse(h.status.serverTime) + 60000).toISOString(),
});
const composing = async () => {
  const input = await screen.findByRole('textbox', { name: 'Mensaje' });
  fireEvent.change(input, { target: { value: 'Borrador en curso' } });
  input.focus();
  return input;
};
/** Opens the completion dialog from the menu as a tap does: neither the trigger nor the item takes focus. */
const openCompletion = async (owned = true) => {
  const trigger = await screen.findByRole('button', { name: 'Opciones del chat' });
  expect(fireEvent.mouseDown(trigger, { button: 0 })).toBe(!owned); fireEvent.click(trigger);
  const item = screen.getByRole('menuitem', { name: 'Finalizar de común acuerdo' });
  expect(fireEvent.mouseDown(item, { button: 0 })).toBe(false); fireEvent.click(item);
  const dialog = screen.getByRole('dialog');
  // Accessible containment: the modal owns focus while open.
  expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  return dialog;
};
const pendingCompletion = (h: Harness, settle: () => void) => {
  const pending = delay(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) { await pending.until; settle(); }
    return base(...args);
  });
  return pending;
};

it('keeps the same composer, draft and focus when a completion request arrives and while answering it', async () => {
  const h = secondHarness(), { session } = mountSecond(h);
  const input = await composing();
  h.status.activeResolutionRequest = completion(h, false);
  await act(async () => { await session.refresh(); });
  expect(screen.getByRole('heading', { name: 'Te propusieron finalizar' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toHaveValue('Borrador en curso'); expect(input).toHaveFocus();
  // Touching the request panel or its non-terminal decision keeps the keyboard's owner.
  const panel = screen.getByRole('heading', { name: 'Te propusieron finalizar' }).closest('aside')!;
  expect(tap(within(panel).getByText(/Pueden seguir conversando/))).toBe(false);
  const keep = screen.getByRole('button', { name: 'Seguir conversando' });
  expect(fireEvent.mouseDown(keep, { button: 0 })).toBe(false);
  expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Finalizar el chat' }), { button: 0 })).toBe(false);
  fireEvent.click(keep);
  await waitFor(() => expect(h.request.mock.calls.some(c => c[0].endsWith('/r/decision') && JSON.stringify(c[3]).includes('REJECTED'))).toBe(true));
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toHaveValue('Borrador en curso'); expect(input).toHaveFocus();
});

it('does not hold focus on decisions when the composer was not focused', async () => {
  const h = secondHarness();
  h.status.activeResolutionRequest = completion(h, false);
  mountSecond(h);
  const keep = await screen.findByRole('button', { name: 'Seguir conversando' });
  expect(fireEvent.mouseDown(keep, { button: 0 })).toBe(true);
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).not.toHaveFocus();
});

it.each(['Cancelar', 'Escape'] as const)('returns focus to the owning composer once after %s', async how => {
  const h = secondHarness(), { session } = mountSecond(h);
  const input = await composing();
  const dialog = await openCompletion();
  if (how === 'Escape') fireEvent(dialog, new Event('cancel', { cancelable: true }));
  else fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toHaveFocus(); expect(input).toHaveValue('Borrador en curso');
  // One-shot: later polling never reopens the keyboard.
  input.blur();
  await act(async () => { await session.poll(); });
  expect(document.body).toHaveFocus();
});

it('does not focus a composer that did not own focus when the dialog opened', async () => {
  const h = secondHarness();
  mountSecond(h);
  await screen.findByRole('textbox', { name: 'Mensaje' });
  const dialog = await openCompletion(false);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).not.toHaveFocus();
});

it('returns focus after the reconciled non-terminal request, not while it is pending', async () => {
  const h = secondHarness(), { session } = mountSecond(h);
  const pending = pendingCompletion(h, () => { h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = completion(h, true); });
  const input = await composing();
  const dialog = await openCompletion();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar solicitud' }));
  expect(within(dialog).getByRole('status')).toHaveTextContent('Enviando solicitud…');
  expect(input).not.toHaveFocus();
  await act(async () => pending.release());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Cierre propuesto' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toHaveFocus(); expect(input).toHaveValue('Borrador en curso');
  input.blur();
  await act(async () => { await session.poll(); });
  expect(input).not.toHaveFocus();
});

it('keeps a failed request inside its dialog without restoring focus', async () => {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) throw new ApiError('backend', 409, 'SECOND_CHAT_COMPLETION_NOT_AVAILABLE');
    return base(...args);
  });
  mountSecond(h);
  const input = await composing();
  const dialog = await openCompletion();
  const send = within(dialog).getByRole('button', { name: 'Enviar solicitud' });
  send.focus(); fireEvent.click(send);
  expect(await within(dialog).findByRole('alert')).toBeVisible();
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(input).not.toHaveFocus();
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
});

it('never restores focus after a terminal outcome or when focus already moved elsewhere', async () => {
  const h = secondHarness();
  const pending = pendingCompletion(h, () => Object.assign(h.status, { chatStatus: 'FINISHED', readOnlyUntil: h.status.absoluteExpiresAt, endedReason: 'SECOND_CHAT_ABSOLUTE_TIMEOUT', canRequestMutualCompletion: false }));
  mountSecond(h);
  await composing();
  fireEvent.click(within(await openCompletion()).getByRole('button', { name: 'Enviar solicitud' }));
  await act(async () => pending.release());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(document.body).toHaveFocus();
});

it('respects a focus move made while the request was pending', async () => {
  const h = secondHarness();
  const pending = pendingCompletion(h, () => { h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = completion(h, true); });
  mountSecond(h);
  const input = await composing();
  fireEvent.click(within(await openCompletion()).getByRole('button', { name: 'Enviar solicitud' }));
  const heading = screen.getByRole('heading', { name: 'María', level: 2 });
  heading.focus();
  await act(async () => pending.release());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(heading).toHaveFocus(); expect(input).not.toHaveFocus();
});

it('does not restore obsolete focus after an unmount with a pending request', async () => {
  const h = secondHarness();
  const pending = pendingCompletion(h, () => { h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = completion(h, true); });
  const { view } = mountSecond(h);
  await composing();
  fireEvent.click(within(await openCompletion()).getByRole('button', { name: 'Enviar solicitud' }));
  view.unmount();
  await act(async () => pending.release());
  expect(document.body).toHaveFocus();
  expect(document.querySelector('textarea')).toBeNull();
});

it.each(['partner request', 'cooldown'] as const)('never restores focus when polling withdraws the open dialog (%s)', async cause => {
  const h = secondHarness(), { session } = mountSecond(h);
  const input = await composing();
  const dialog = await openCompletion();
  if (cause === 'partner request') { h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = completion(h, false); }
  else h.status.mutualCompletionCooldownUntil = new Date(Date.parse(h.status.serverTime) + 60000).toISOString();
  await act(async () => { await session.refresh(); });
  expect(dialog).not.toBeInTheDocument();
  // The chat stays writable with the same draft; focus is not reclaimed by a background read.
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toBeEnabled(); expect(input).toHaveValue('Borrador en curso');
  expect(input).not.toHaveFocus(); expect(document.body).toHaveFocus();
});

it.each(['another outcome', 'ambiguous failure'] as const)('never restores focus after a submitted request with %s', async cause => {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) {
      h.status.canRequestMutualCompletion = false;
      // The partner's request won, or ours exists although its write was not confirmed.
      h.status.activeResolutionRequest = completion(h, cause === 'ambiguous failure');
      if (cause === 'ambiguous failure') throw new ApiError('network');
    }
    return base(...args);
  });
  mountSecond(h);
  const input = await composing();
  fireEvent.click(within(await openCompletion()).getByRole('button', { name: 'Enviar solicitud' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).not.toHaveFocus();
});

it('never restores focus when the request is acknowledged while the document is hidden', async () => {
  const h = secondHarness();
  const pending = pendingCompletion(h, () => { h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = completion(h, true); });
  mountSecond(h);
  const input = await composing();
  fireEvent.click(within(await openCompletion()).getByRole('button', { name: 'Enviar solicitud' }));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(async () => pending.release());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Cierre propuesto' })).toBeVisible();
  expect(input).not.toHaveFocus();
});

it('limits focus return to completion: the inactivity claim dialog keeps native focus behavior', async () => {
  const h = secondHarness();
  h.status.canClaimPartnerInactivity = true;
  mountSecond(h);
  const input = await composing();
  fireEvent.click(await screen.findByRole('button', { name: 'María no respondió' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(input).not.toHaveFocus();
});
