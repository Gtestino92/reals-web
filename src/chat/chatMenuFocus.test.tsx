import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatMenu } from './ChatControls';
import { messageFixture } from './fixtures';
import { SecondChat } from './SecondChat';
import { SecondChatSession } from './SecondChatSession';
import { secondHarness } from './secondFixtures';

// jsdom never moves focus on mousedown. Each tap below asserts whether pointerdown and the compatibility
// mousedown were cancelled and, when they were not, applies Chrome's native default (a tapped button takes
// focus) before click. fireEvent.click alone is not treated as evidence of native pointer behavior.
function pointer(target: Element, type: string, pointerType: string) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: pointerType } });
  fireEvent(target, event);
  return event;
}
/** A tap as Chrome dispatches it. `nativeFocus: false` models a browser that never focuses tapped buttons. */
function tap(target: HTMLElement, { pointerType = 'touch', nativeFocus = true } = {}) {
  const down = pointer(target, 'pointerdown', pointerType);
  pointer(target, 'pointerup', pointerType);
  const mouse = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  fireEvent(target, mouse);
  const cancelled = { pointerdown: down.defaultPrevented, mousedown: mouse.defaultPrevented };
  if (!down.defaultPrevented && !mouse.defaultPrevented && nativeFocus) act(() => target.focus());
  fireEvent.click(target);
  return cancelled;
}
const kept = { pointerdown: false, mousedown: false }, withheld = { pointerdown: true, mousedown: true };

let coarse = true, orientationQuery = false;
const orientation = (type: string | undefined) => Object.defineProperty(window.screen, 'orientation', { configurable: true, value: type === undefined ? undefined : { type } });
const dialogDescriptors = { showModal: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'), close: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close') };
beforeEach(() => {
  coarse = true; orientationQuery = false;
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(pointer: coarse)' ? coarse : query === '(orientation: landscape)' ? orientationQuery : false })));
  orientation('portrait-primary');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.open = true; this.querySelector<HTMLElement>('button:not(:disabled)')?.focus(); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
});
afterEach(() => {
  for (const [name, descriptor] of Object.entries(dialogDescriptors)) if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
  Reflect.deleteProperty(window.screen, 'orientation');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function menu(actions = [{ label: 'Primera', disabled: false }, { label: 'Deshabilitada', disabled: true }, { label: 'Última', disabled: false }]) {
  const run = vi.fn();
  render(<StrictMode><section className="first-chat"><header><ChatMenu decisionOnly={false} actions={actions.map(action => ({ ...action, run: () => run(action.label) }))}/></header>
    <p>Historial</p><form className="chat-composer"><textarea aria-label="Mensaje" defaultValue="Borrador en curso"/></form></section></StrictMode>);
  return { run, trigger: screen.getByRole('button', { name: 'Opciones del chat' }), draft: screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Mensaje' }) };
}

it('portrait touch keeps an already focused composer and never focuses an unfocused one', () => {
  const { trigger, draft } = menu();
  draft.focus();
  expect(tap(trigger)).toEqual(withheld);
  expect(screen.getByRole('menu')).toBeVisible(); expect(draft).toHaveFocus();
  expect(tap(trigger)).toEqual(withheld);
  expect(screen.queryByRole('menu')).toBeNull(); expect(draft).toHaveFocus();
  draft.blur();
  expect(tap(trigger)).toEqual(kept);
  expect(screen.getByRole('menuitem', { name: 'Primera' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(trigger).toHaveFocus(); expect(draft).not.toHaveFocus();
});

it('a keyboard-shrunk portrait viewport never activates the landscape policy', () => {
  // Viewport-derived signals would read as landscape; the device orientation still says portrait.
  orientationQuery = true;
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(412); vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(300);
  const { trigger, draft } = menu();
  screen.getByRole('banner').closest('section')!.setAttribute('data-compact-viewport', '');
  draft.focus();
  expect(tap(trigger)).toEqual(withheld);
  expect(draft).toHaveFocus();
});

it('landscape touch hands composer focus to the menu, and closing or choosing never returns it', () => {
  orientation('landscape-primary');
  const { trigger, draft, run } = menu();
  draft.focus();
  expect(tap(trigger)).toEqual(kept);
  expect(screen.getByRole('menuitem', { name: 'Primera' })).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(draft); expect(draft).toHaveValue('Borrador en curso');
  // Escape returns focus to the trigger, not the composer that owned it before the menu.
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull(); expect(trigger).toHaveFocus();
  // Toggling closed with another tap.
  expect(tap(trigger)).toEqual(kept);
  expect(tap(trigger)).toEqual(kept);
  expect(screen.queryByRole('menu')).toBeNull(); expect(draft).not.toHaveFocus();
  // Choosing an action: the item still withholds its own focus transfer and the menu closes onto the trigger.
  tap(trigger);
  expect(tap(screen.getByRole('menuitem', { name: 'Última' })).mousedown).toBe(true);
  expect(run).toHaveBeenCalledWith('Última'); expect(trigger).toHaveFocus(); expect(draft).not.toHaveFocus();
  // Outside dismissal.
  tap(trigger);
  fireEvent.pointerDown(screen.getByText('Historial'));
  expect(screen.queryByRole('menu')).toBeNull(); expect(draft).not.toHaveFocus();
  expect(draft).toHaveValue('Borrador en curso');
});

it('landscape relinquishes focus once even where a tapped button does not take native focus', () => {
  orientation('landscape-secondary');
  const { trigger, draft } = menu();
  draft.focus();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  tap(trigger, { nativeFocus: false });
  expect(screen.getByRole('menuitem', { name: 'Primera' })).toHaveFocus();
  // The menu takes focus explicitly; nothing ever focuses the composer.
  expect(focus.mock.contexts).not.toContain(draft);
});

it('landscape with only disabled actions yields to the trigger, never a hidden control', () => {
  orientation('landscape-primary');
  const { trigger, draft } = menu([{ label: 'Bloquear', disabled: true }]);
  draft.focus();
  tap(trigger, { nativeFocus: false });
  expect(trigger).toHaveFocus(); expect(screen.getByRole('menuitem', { name: 'Bloquear' })).toBeDisabled();
});

it('rotating without touching the menu leaves the composer focused', () => {
  const { draft } = menu();
  draft.focus();
  orientation('landscape-primary');
  fireEvent(window, new Event('orientationchange')); fireEvent(window, new Event('resize'));
  expect(draft).toHaveFocus();
});

it.each([
  ['an unavailable Screen Orientation API', () => orientation(undefined)],
  ['an unavailable matchMedia', () => { orientation('landscape-primary'); vi.stubGlobal('matchMedia', undefined); }],
  ['a fine primary pointer (touch-capable desktop)', () => { orientation('landscape-primary'); coarse = false; }],
])('keeps the existing policy with %s', (_name, setup) => {
  setup();
  const { trigger, draft } = menu();
  draft.focus();
  expect(tap(trigger)).toEqual(withheld);
  expect(draft).toHaveFocus();
});

it('landscape mouse and keyboard navigation keep their existing behavior', () => {
  orientation('landscape-primary');
  const { trigger, draft } = menu();
  draft.focus();
  expect(tap(trigger, { pointerType: 'mouse' })).toEqual(withheld);
  expect(draft).toHaveFocus();
  tap(trigger, { pointerType: 'mouse' });
  draft.blur();
  // A cancelled touch (scroll) never leaks its landscape classification into a later keyboard activation.
  pointer(trigger, 'pointerdown', 'touch'); pointer(trigger, 'pointercancel', 'touch');
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(screen.getByRole('menuitem', { name: 'Primera' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'End' });
  expect(screen.getByRole('menuitem', { name: 'Última' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Home' });
  expect(screen.getByRole('menuitem', { name: 'Primera' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(trigger).toHaveFocus(); expect(screen.queryByRole('menu')).toBeNull();
});

// Second Chat: the shared menu, the reply selection and M9's completion return-focus ownership.
type Harness = ReturnType<typeof secondHarness>;
const completion = (h: Harness) => ({
  id: 'created', type: 'MUTUAL_COMPLETION' as const, status: 'PENDING' as const, requesterUserId: 'me', responderUserId: 'them',
  referenceMessageId: null, createdAt: h.status.serverTime, expiresAt: new Date(Date.parse(h.status.serverTime) + 60000).toISOString(),
});
async function composingInLandscape(h: Harness) {
  h.messages.push(messageFixture());
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me', 'María');
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="María" restoredSession={session} onHome={vi.fn()}/>);
  const input = await screen.findByRole('textbox', { name: 'Mensaje' });
  fireEvent.click(await screen.findByRole('button', { name: 'Responder mensaje de María' }));
  fireEvent.change(input, { target: { value: 'Borrador en curso' } });
  input.focus();
  orientation('landscape-primary');
  expect(tap(screen.getByRole('button', { name: 'Opciones del chat' }))).toEqual(kept);
  expect(input).not.toHaveFocus();
  return { input, session };
}
const continuity = (input: HTMLElement) => {
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
  expect(input).toHaveValue('Borrador en curso');
  expect(screen.getByRole('complementary', { name: 'Respuesta seleccionada' })).toBeVisible();
};

it.each(['Cancelar', 'Escape'] as const)('landscape completion %s does not restore the composer focus the menu took', async how => {
  const h = secondHarness(), { input } = await composingInLandscape(h);
  tap(screen.getByRole('menuitem', { name: 'Finalizar de común acuerdo' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  if (how === 'Escape') fireEvent(dialog, new Event('cancel', { cancelable: true }));
  else fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(input).not.toHaveFocus();
  continuity(input);
});

it('landscape completion reconciliation does not restore the composer focus the menu took', async () => {
  const h = secondHarness(), { input } = await composingInLandscape(h);
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[0].endsWith('/completion-requests')) { h.status.canRequestMutualCompletion = false; h.status.activeResolutionRequest = completion(h); }
    return base(...args);
  });
  tap(screen.getByRole('menuitem', { name: 'Finalizar de común acuerdo' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Enviar solicitud' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Cierre propuesto' })).toBeVisible();
  expect(input).not.toHaveFocus();
  continuity(input);
});

it('landscape safety action opens its dialog without the composer', async () => {
  const h = secondHarness(), { input } = await composingInLandscape(h);
  tap(screen.getByRole('menuitem', { name: 'Reportar por seguridad' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Reportar y cerrar chat' })).toBeVisible();
  expect(input).not.toHaveFocus();
  continuity(input);
});
