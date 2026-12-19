import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SecondChat } from './SecondChat';
import { secondHarness } from './secondFixtures';
import { visualProfile } from '../visual/fixtures';
import { admittedAudioFixture } from './audio.test-support';

// Simulated DOM (jsdom) coverage only. jsdom has no layout engine and forces `display:none` for
// [hidden] even against an author `display:flex`, so it cannot prove effective visibility; the
// `.first-chat[hidden]` rule was verified in headless Chrome (see android-parity-matrix W2).
function harness() {
  const h = secondHarness(), base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => args[0] === '/matches/m/visual-profile' ? visualProfile({ displayName: 'Ana' }) : base(...args));
  return h;
}
async function mount(h: ReturnType<typeof secondHarness>) {
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName="Ana" onHome={() => {}}/>);
  await screen.findByRole('textbox', { name: 'Mensaje' });
  return document.querySelector<HTMLElement>('section.second-chat')!;
}
const openProfile = async () => { fireEvent.click(screen.getByRole('button', { name: 'Opciones del chat' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Ver perfil' })); await screen.findByRole('heading', { name: 'Ana, 29' }); };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'mediaDevices'); });

it('conceals the whole chat surface as hidden and inert while the profile is shown', async () => {
  const h = harness(); const chat = await mount(h);
  await openProfile();
  expect(chat).toHaveAttribute('hidden');
  // Inert as well: no focus, pointer or keyboard interaction with concealed controls.
  expect(chat).toHaveAttribute('inert');
  expect(screen.queryByRole('textbox', { name: 'Mensaje' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(chat).not.toHaveAttribute('hidden');
  expect(chat).not.toHaveAttribute('inert');
});

it('keeps the stylesheet override that lets [hidden] beat the chat surface display:flex', () => {
  // Static guard for the rule verified in Chrome; Vitest does not process CSS imports.
  const css = readFileSync(join(process.cwd(), 'src/chat/chat.css'), 'utf8');
  expect(css).toMatch(/\.first-chat\s*\{[^}]*display:flex/);
  expect(css).toMatch(/\.first-chat\[hidden\]\s*\{\s*display:none;\s*\}/);
});

it('hidden-timeline geometry cannot overwrite a historical reading position; return re-measures the viewport', async () => {
  const h = harness(); const chat = await mount(h);
  const list = screen.getByRole('list', { name: 'Mensajes' });
  let top = 0;
  const shown = () => !chat.hidden;
  Object.defineProperties(list, {
    clientHeight: { configurable: true, get: () => shown() ? 300 : 0 },
    scrollHeight: { configurable: true, get: () => shown() ? 2000 : 0 },
    scrollTop: { configurable: true, get: () => shown() ? top : 0, set: (v: number) => { top = shown() ? v : 0; } },
  });
  list.scrollTop = 500; fireEvent.scroll(list);
  await openProfile();
  // A concealed timeline reports zero geometry (and browsers drop its offset); events must not
  // reinterpret that as "at bottom", nor treat viewport changes as reading-geometry changes.
  fireEvent.scroll(list);
  const height = window.innerHeight;
  try {
    act(() => { window.innerHeight = 600; window.dispatchEvent(new Event('resize')); });
    expect(chat.style.getPropertyValue('--chat-viewport')).toBe(`${height}px`);
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(list.scrollTop).toBe(500);
    expect(chat.style.getPropertyValue('--chat-viewport')).toBe('600px');
  } finally { window.innerHeight = height; }
});

class Recorder {
  static isTypeSupported = () => true;
  static output: BlobPart = new Uint8Array();
  state = 'inactive'; mimeType = 'audio/mp4';
  onstop: (() => void) | null = null; onerror: (() => void) | null = null; ondataavailable: ((e: { data: Blob }) => void) | null = null;
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([Recorder.output]) }); queueMicrotask(() => this.onstop?.()); }
}
function media() {
  const stop = vi.fn();
  vi.stubGlobal('MediaRecorder', Recorder);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] }) } });
  vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) { return new Promise<ArrayBuffer>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(this); }); });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:synthetic-audio');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  return stop;
}
const audioPosts = (h: ReturnType<typeof secondHarness>) => h.request.mock.calls.filter(c => c[2] === 'POST' && String(c[0]).includes('audio')).length;

it('opening the profile releases an in-progress recording without a late direct send', async () => {
  const stop = media(); Recorder.output = admittedAudioFixture();
  const h = harness(); await mount(h);
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  await openProfile();
  expect(stop).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.queryByText('Audio listo para enviar')).toBeNull();
  expect(audioPosts(h)).toBe(0);
});

it('a validated audio draft survives opening and closing the profile, unsent', async () => {
  media(); Recorder.output = admittedAudioFixture();
  const h = harness(); await mount(h);
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
  expect(await screen.findByText('Audio listo para enviar')).toBeInTheDocument();
  await openProfile();
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
  expect(screen.getByText('Audio listo para enviar')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Vista previa del audio' })).toBeInTheDocument();
  expect(audioPosts(h)).toBe(0);
});

it('disposes the counterpart player on song replacement and retained chat deactivation', async () => {
  const h = harness(), base = h.request.getMockImplementation()!;
  let videoId = 'abcdefghijk';
  h.request.mockImplementation(async (...args) => args[0] === '/matches/m/visual-profile'
    ? visualProfile({displayName:'Ana', favoriteSong:{videoId, title:videoId, channelTitle:'Canal', embeddable:true,
      thumbnailUrl:null, watchUrl:'https://www.youtube.com/watch?v=' + videoId}}) : base(...args));
  const chat = (active:boolean) => <SecondChat active={active} controller={h.controller} connectionId="connection" matchId="m" partnerName="Ana" onHome={()=>{}}/>;
  const view = render(chat(true));
  await screen.findByRole('textbox', {name:'Mensaje'}); await openProfile();
  fireEvent.click(screen.getByText('Ver vista previa'));
  const first = screen.getByTitle('Vista previa de YouTube: ' + videoId);
  videoId = 'lmnopqrstuv';
  fireEvent(document,new Event('visibilitychange'));
  await screen.findByText(videoId);
  expect(first).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Ver vista previa'));
  const second = screen.getByTitle('Vista previa de YouTube: ' + videoId);
  view.rerender(chat(false));
  expect(second).not.toBeInTheDocument();
  view.rerender(chat(true));
  expect(await screen.findByText('Ver vista previa')).toBeVisible();
  expect(document.querySelector('iframe')).toBeNull();
});
