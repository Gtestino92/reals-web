import { StrictMode, useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MessageText } from './MessageText';
import { ReplySwipe } from './ReplySwipe';
import { useTapDraftFocus } from './ChatControls';

const id = 'dQw4w9WgXcQ', thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
/** Dispatches a click as the browser would and reports whether the app let it navigate. jsdom itself never navigates. */
function opens(target: Element, detail = 1) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
  let reached = false, prevented = false;
  const observe = (seen: Event) => { reached = true; prevented = seen.defaultPrevented; seen.preventDefault(); };
  window.addEventListener('click', observe);
  try { fireEvent(target, event); } finally { window.removeEventListener('click', observe); }
  return !(reached ? prevented : event.defaultPrevented);
}
beforeEach(() => {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
});
afterEach(() => { vi.restoreAllMocks(); });

function pointer(target: Element, type: string, x = 0, y = 0, pointerType = 'touch') {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: pointerType } });
  fireEvent(target, event);
  return event;
}

it('renders validated anchors with external, no-opener and no-referrer navigation, and the exact text', () => {
  const content = 'Mirá <b>esto</b> https://example.com/a?q=1#x, y www.example.org.\nChau';
  const { container } = render(<MessageText content={content}/>);
  const paragraph = container.querySelector('p')!;
  expect(paragraph.textContent).toBe(content);
  expect(paragraph.querySelector('b')).toBeNull();
  const links = screen.getAllByRole('link');
  expect(links.map(link => [link.textContent, link.getAttribute('href')])).toEqual([
    ['https://example.com/a?q=1#x', 'https://example.com/a?q=1#x'], ['www.example.org', 'https://www.example.org/'],
  ]);
  for (const link of links) {
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
  }
  expect(container.querySelector('img')).toBeNull();
});

it('renders dangerous schemes and markup literally', () => {
  const content = 'javascript:alert(1) <img src=x onerror=alert(1)> <a href="javascript:x">y</a>';
  const { container } = render(<MessageText content={content}/>);
  expect(container.querySelector('p')!.textContent).toBe(content);
  expect(container.querySelector('a, img, script')).toBeNull();
});

it('shows one lazy, no-referrer YouTube preview from the validated ID and keeps the textual URL', () => {
  const { container } = render(<MessageText content={`https://youtu.be/${id}?t=3 y https://www.youtube.com/watch?v=aaaaaaaaaaa`}/>);
  const images = container.querySelectorAll('img');
  expect(images).toHaveLength(1);
  const image = images[0]!;
  expect(image).toHaveAttribute('src', thumbnail);
  expect(image).toHaveAttribute('loading', 'lazy');
  expect(image).toHaveAttribute('decoding', 'async');
  expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(image).toHaveAttribute('alt', '');
  expect(image).not.toHaveAttribute('crossorigin');
  const preview = screen.getByRole('link', { name: 'Abrir video en YouTube' });
  expect(preview).toHaveAttribute('href', `https://youtu.be/${id}?t=3`);
  expect(preview).toHaveAttribute('target', '_blank');
  expect(preview).toHaveAttribute('rel', 'noopener noreferrer');
  expect(preview).toHaveTextContent('YouTube');
  expect(screen.getByRole('link', { name: `https://youtu.be/${id}?t=3` })).toBeVisible();
});

it('requests no image for arbitrary or image-looking URLs', () => {
  const { container } = render(<MessageText content="https://example.com/foto.jpg https://i.ytimg.com/vi/x/hqdefault.jpg https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"/>);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Abrir video en YouTube' })).toBeNull();
});

it('replaces a failed or placeholder thumbnail once, keeping the preview frame and link, and never retries', () => {
  const view = render(<MessageText content={`https://www.youtube.com/shorts/${id}`}/>);
  const frame = view.container.querySelector('.chat-link-preview-media')!;
  fireEvent.error(view.container.querySelector('img')!);
  expect(view.container.querySelector('img')).toBeNull();
  expect(frame).toHaveAttribute('data-failed');
  expect(view.container.querySelector('.chat-link-preview-media')).toBe(frame);
  view.rerender(<MessageText content={`https://www.youtube.com/shorts/${id}`}/>);
  expect(view.container.querySelector('img')).toBeNull();
  expect(screen.getByRole('link', { name: 'Abrir video en YouTube' })).toBeVisible();

  const placeholder = render(<MessageText content={`https://youtu.be/${id}`}/>);
  const image = placeholder.container.querySelector('img')!;
  Object.defineProperty(image, 'naturalWidth', { value: 120 });
  fireEvent.load(image);
  expect(placeholder.container.querySelector('img')).toBeNull();
});

it('keeps the same thumbnail element across unrelated renders', () => {
  const view = render(<StrictMode><MessageText content={`https://youtu.be/${id}`}/></StrictMode>);
  const image = view.container.querySelector('img');
  view.rerender(<StrictMode><MessageText content={`https://youtu.be/${id}`}/></StrictMode>);
  expect(view.container.querySelector('img')).toBe(image);
});

function Bubble({ enabled = true, reply }: { enabled?: boolean; reply: () => void }) {
  const draft = useRef<HTMLTextAreaElement>(null), tapFocus = useTapDraftFocus(draft);
  return <>
    <ol aria-label="Mensajes" {...tapFocus}><li><ReplySwipe enabled={enabled} label="Responder prueba" onReply={reply}>
      <article><MessageText content={`Texto https://example.com/a y https://youtu.be/${id}`}/></article>
    </ReplySwipe></li></ol>
    <textarea aria-label="Mensaje" ref={draft} defaultValue="Borrador"/>
  </>;
}
const bubble = (enabled = true) => {
  const reply = vi.fn();
  render(<StrictMode><Bubble enabled={enabled} reply={reply}/></StrictMode>);
  return { reply, link: screen.getByRole('link', { name: 'https://example.com/a' }), preview: screen.getByRole('link', { name: 'Abrir video en YouTube' }), draft: screen.getByRole('textbox', { name: 'Mensaje' }) };
};

it('opens a tapped link without capturing the pointer or selecting a reply', () => {
  const { reply, link } = bubble();
  pointer(link, 'pointerdown', 10, 10); pointer(link, 'pointerup', 11, 10);
  expect(opens(link)).toBe(true);
  expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
  expect(reply).not.toHaveBeenCalled();
});

it('replies to a horizontal swipe that starts on a link or preview, capturing only once horizontal, and never opens it', () => {
  const { reply, link, preview } = bubble();
  const opened: boolean[] = [];
  for (const target of [link, preview.querySelector('img')!]) {
    vi.mocked(Element.prototype.setPointerCapture).mockClear();
    pointer(target, 'pointerdown', 10, 10);
    pointer(target, 'pointermove', 14, 10);
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
    pointer(target, 'pointermove', 40, 11); pointer(target, 'pointermove', 90, 12);
    expect(Element.prototype.setPointerCapture).toHaveBeenCalledTimes(1);
    pointer(target, 'pointerup', 90, 12);
    opened.push(opens(target));
  }
  expect(reply).toHaveBeenCalledTimes(2);
  expect(opened).toEqual([false, false]);
});

it('a cancelled horizontal swipe neither replies nor opens the link; the next tap and keyboard activation do', () => {
  const { reply, link } = bubble();
  pointer(link, 'pointerdown', 10, 10); pointer(link, 'pointermove', 40, 10); pointer(link, 'pointerup', 40, 10);
  expect(opens(link)).toBe(false);
  expect(reply).not.toHaveBeenCalled();
  pointer(link, 'pointerdown', 10, 10); pointer(link, 'pointerup', 10, 10);
  expect(opens(link)).toBe(true);
  // A touch swipe produces no click; the keyboard's later activation (detail 0) is never suppressed.
  pointer(link, 'pointerdown', 10, 10); pointer(link, 'pointermove', 90, 10); pointer(link, 'pointerup', 90, 10);
  expect(opens(link, 0)).toBe(true);
  expect(reply).toHaveBeenCalledTimes(1);
});

it('vertical scrolling from a link releases the gesture without a reply', () => {
  const { reply, link } = bubble();
  pointer(link, 'pointerdown', 10, 10); pointer(link, 'pointermove', 12, 40); pointer(link, 'pointermove', 80, 45); pointer(link, 'pointerup', 80, 45);
  expect(reply).not.toHaveBeenCalled();
  expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
});

it('leaves links native while replies are disabled', () => {
  const { reply, link } = bubble(false);
  pointer(link, 'pointerdown', 10, 10); pointer(link, 'pointermove', 90, 10); pointer(link, 'pointerup', 90, 10);
  expect(opens(link)).toBe(true);
  expect(reply).not.toHaveBeenCalled();
});

it('text swipes still capture immediately', () => {
  const reply = vi.fn();
  render(<Bubble reply={reply}/>);
  pointer(screen.getByText(/^Texto/), 'pointerdown', 10, 10);
  expect(Element.prototype.setPointerCapture).toHaveBeenCalledTimes(1);
});

it('a link tap leaves draft focus to the browser and keeps the draft text, unlike a text tap', () => {
  const { link, draft } = bubble();
  draft.focus();
  pointer(link, 'pointerdown'); pointer(link, 'pointerup');
  expect(fireEvent.mouseDown(link, { button: 0 })).toBe(true);
  pointer(screen.getByText(/^Texto/), 'pointerdown'); pointer(screen.getByText(/^Texto/), 'pointerup');
  expect(fireEvent.mouseDown(screen.getByText(/^Texto/), { button: 0 })).toBe(false);
  expect(draft).toHaveValue('Borrador');
});
