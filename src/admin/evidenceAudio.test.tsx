import { bootstrapSample } from '../test/startupSamples';
import { withEmptyLegalCatalog } from '../test/emptyLegalCatalog';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OperationalApp } from '../App';
import { ApiClient } from '../auth/api';
import type { AuthService, Identity } from '../auth/firebase';
import { appeal, audioMessage, diag, photo, reportDetail, summary, textMessage } from './fixtures';

// Synthetic metadata and mocked media events only: real codecs, signed storage URLs and
// physical devices are not exercised here.
let observer: (user: Identity | null) => void;
const user: Identity = { uid: 'admin', emailVerified: true, getIdToken: async () => 'synthetic', reload: async () => {} };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const original = audioMessage.audio.url, renewed = 'https://example.invalid/evidence.m4a?X-Amz-Signature=a%2Fb~c&X-Amz-Expires=600';
const second = { ...audioMessage, id: 'message-audio-2', sentAt: '2026-01-02T15:06:00Z', audio: { ...audioMessage.audio, url: 'https://example.invalid/second.m4a?signature=synthetic' } };
let detailResponses: (() => Promise<Response>)[], allowed: boolean;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>, play: ReturnType<typeof vi.spyOn>;
const detailReads = () => fetcher.mock.calls.filter(([path]) => String(path) === '/api/admin/safety-reports/report');
const listReads = () => fetcher.mock.calls.filter(([path]) => String(path).startsWith('/api/admin/safety-reports/pending'));
const withUrl = (url: string, extra: Record<string, unknown> = {}) => ({ ...reportDetail, messages: [textMessage, { ...audioMessage, audio: { ...audioMessage.audio, url } }], ...extra });
const media = () => document.querySelector<HTMLAudioElement>('.chat-playback audio');
const fail = (audio: HTMLAudioElement, code: number) => { Object.defineProperty(audio, 'error', { configurable: true, value: { code } }); fireEvent.error(audio); };

async function mount() {
  const service: AuthService = { googleContext: async () => ({ provider: 'google.com', authTime: Date.now() }), observe: next => { observer = next; queueMicrotask(() => next(user)); return () => {}; }, signOut: async () => { observer(null); }, signIn: async () => user, signUp: async () => user, google: async () => user, verify: async () => {} };
  render(<OperationalApp firebase={{ service, localVerification: false }} api={new ApiClient(withEmptyLegalCatalog(fetcher))} />);
  fireEvent.change(await screen.findByLabelText('Código de seis dígitos'), { target: { value: '012345' } });
  await screen.findByText('Lucía');
  fireEvent.click(screen.getByRole('button', { name: 'Reportes' }));
  fireEvent.click(await screen.findByRole('button', { name: /Prioritario/ }));
  const detail = within(await screen.findByRole('region', { name: 'Detalle del reporte' }));
  const group = detail.getAllByRole('group', { name: 'Audio de evidencia' })[0]!;
  return { detail, group, player: within(group) };
}
// Returns the media element owned by this player's group.
const start = async (group: HTMLElement) => { fireEvent.click(within(group).getByRole('button', { name: 'Reproducir audio' })); await act(async () => {}); return group.querySelector('audio')!; };
const draft = (detail: ReturnType<typeof within>) => {
  fireEvent.change(detail.getByLabelText(/Notas/), { target: { value: 'Notas sin guardar' } });
  fireEvent.change(detail.getByLabelText('Motivo de la sanción'), { target: { value: 'Motivo sin guardar' } });
  fireEvent.change(detail.getByLabelText(/Duración temporal/), { target: { value: '72' } });
};
const expectDraft = () => {
  const detail = within(screen.getByRole('region', { name: 'Detalle del reporte' }));
  expect(detail.getByLabelText(/Notas/)).toHaveValue('Notas sin guardar');
  expect(detail.getByLabelText('Motivo de la sanción')).toHaveValue('Motivo sin guardar');
  expect(detail.getByLabelText(/Duración temporal/)).toHaveValue('72');
};

beforeEach(() => {
  window.history.replaceState(null, '', '/admin');
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  allowed = true;
  detailResponses = [async () => json(reportDetail)];
  fetcher = vi.fn(async (input, options) => {
    const path = String(input);
    if (path === '/api/me/bootstrap') return json(bootstrapSample({ id: 'u', status: 'ACTIVE' }, { id: 'p', userId: 'u', status: 'DRAFT' }));
    if (path === '/api/me') return json({ id: 'u', status: 'ACTIVE' });
    if (path === '/api/me/profile') return json({ id: 'p', userId: 'u', status: 'DRAFT' });
    if (path.startsWith('/api/admin-auth/')) { if (path.endsWith('/verify')) return json({ grant: 'A'.repeat(43), expiresAt: new Date(Date.now() + 60000).toISOString() }); return json({ configured: true, grantValid: !!options?.headers && new Headers(options.headers).has('X-Reals-Admin-Grant') }); }
    if (path.startsWith('/api/admin/') && !allowed) return json({ code: 'ACCESS_DENIED' }, 403);
    if (path === '/api/admin/diagnostics/matchmaking') return json(diag);
    if (path === '/api/admin/profile-photos/review') return json([photo]);
    if (path === '/api/admin/penalty-appeals/pending') return json([appeal]);
    if (path === '/api/admin/safety-reports/pending') return json([summary, { ...summary, id: 'other', priorityReview: false, reason: 'HARASSMENT' }]);
    if (path === '/api/admin/safety-reports/other') return json({ ...reportDetail, report: { ...summary, id: 'other', priorityReview: false, reason: 'HARASSMENT' }, details: 'Otro reporte', messages: [] });
    if (path === '/api/admin/safety-reports/report') return (detailResponses.length > 1 ? detailResponses.shift()! : detailResponses[0]!)();
    return json({ code: 'NOT_FOUND' }, 404);
  });
});
afterEach(() => { window.history.replaceState(null, '', '/'); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('creates no media until one explicit play, then plays once without admin or participant requests', async () => {
  const { group, player } = await mount();
  const requests = fetcher.mock.calls.length;
  expect(media()).toBeNull();
  expect(player.getByLabelText('Tiempo de audio')).toHaveTextContent('0:00 / 1:05');
  const audio = await start(group);
  expect(audio.getAttribute('src')).toBe(original);
  expect(audio.preload).toBe('none');
  expect(play).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls).toHaveLength(requests);
  expect(fetcher.mock.calls.every(([path]) => !/\/api\/(chats|matches|connections|me\/chat)/.test(String(path)))).toBe(true);
  expect(document.querySelector('meta[name="referrer"][content="no-referrer"]')).not.toBeNull();
  expect(screen.getByRole('region', { name: 'Detalle del reporte' })).not.toHaveTextContent('signature=synthetic');
  fireEvent.click(player.getByRole('button', { name: 'Cancelar carga de audio' }));
  expect(media()).toBeNull();
  const again = await start(group);
  fireEvent.playing(again);
  fireEvent.click(player.getByRole('button', { name: 'Pausar audio' }));
  expect(player.getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  const resumed = await start(group);
  Object.defineProperty(resumed, 'duration', { configurable: true, value: 65 }); fireEvent.loadedMetadata(resumed); fireEvent.playing(resumed);
  fireEvent.change(player.getByRole('slider', { name: 'Posición del audio' }), { target: { value: '30' } });
  expect(resumed.currentTime).toBe(30);
  fireEvent.ended(resumed);
  expect(player.getByRole('button', { name: 'Reproducir audio de nuevo' })).toBeVisible();
});

it('renews a recoverable failure through the same report detail and keeps the moderation draft', async () => {
  const { detail, group } = await mount();
  draft(detail);
  detailResponses = [async () => json(withUrl(renewed))];
  const lists = listReads().length, reads = detailReads().length;
  const audio = await start(group);
  fail(audio, 4);
  await waitFor(() => expect(media()).not.toBe(audio));
  const renewedAudio = media()!;
  expect(renewedAudio.getAttribute('src')).toBe(renewed);
  expect(play).toHaveBeenCalledTimes(2);
  expect(detailReads()).toHaveLength(reads + 1);
  expect(listReads()).toHaveLength(lists);
  fireEvent.playing(renewedAudio);
  expect(screen.getByRole('button', { name: 'Pausar audio' })).toBeVisible();
  expectDraft();
  expect(screen.getByRole('button', { name: /Prioritario/ })).toHaveAttribute('aria-current', 'true');
});

it('reports a failed renewal once, without a loop, and keeps the draft', async () => {
  const { detail, group, player } = await mount();
  draft(detail);
  detailResponses = [async () => json({ code: 'UNAVAILABLE' }, 503)];
  const reads = detailReads().length;
  fail(await start(group), 2);
  expect(await player.findByRole('alert')).toHaveTextContent('No pudimos cargar este audio');
  expect(detailReads()).toHaveLength(reads + 1);
  expect(play).toHaveBeenCalledTimes(1);
  expectDraft();
  expect(screen.queryByText(/No se pudo obtener el estado/)).toBeNull();
});

it('distinguishes unsupported audio after a successful renewal from decode and permission failures', async () => {
  const { group, player } = await mount();
  detailResponses = [async () => json(withUrl(renewed))];
  fail(await start(group), 4);
  await waitFor(() => expect(media()?.getAttribute('src')).toBe(renewed));
  fail(media()!, 4);
  expect(await player.findByRole('alert')).toHaveTextContent('El navegador no puede reproducir este audio');
  const reads = detailReads().length;
  fail(await start(group), 3);
  expect(player.getByRole('alert')).toHaveTextContent('decodificar');
  play.mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
  await start(group);
  expect(await player.findByRole('alert')).toHaveTextContent('bloqueó');
  expect(detailReads()).toHaveLength(reads);
});

it.each([
  ['the message was removed', withUrl(renewed, { messages: [textMessage] })],
  ['the refreshed URL is unsafe', withUrl('javascript:alert(1)')],
])('fails closed when %s', async (_name, response) => {
  const { group } = await mount();
  detailResponses = [async () => json(response)];
  fail(await start(group), 4);
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Audio de evidencia' })).toBeNull());
  expect(media()).toBeNull();
  expect(play).toHaveBeenCalledTimes(1);
});

it('retires an open confirmation when renewal reveals a resolved report', async () => {
  const { detail, group } = await mount();
  let finish!: (response: Response) => void;
  detailResponses = [() => new Promise(resolve => { finish = resolve; })];
  fail(await start(group), 4);
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.click(detail.getByRole('button', { name: 'Desestimar reporte' }));
  expect(screen.getByRole('dialog')).toBeVisible();
  await act(async () => finish(json(withUrl(renewed, { report: { ...summary, status: 'DISMISSED' } }))));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(detail.getByText('Este reporte ya fue resuelto y no admite nuevas decisiones.')).toBeVisible();
  expect(fetcher.mock.calls.filter(([path, options]) => options?.method === 'POST' && String(path).startsWith('/api/admin/safety-reports/'))).toHaveLength(0);
});

it('cannot restart retired evidence after a report switch during renewal', async () => {
  const { group } = await mount();
  let finish!: (response: Response) => void;
  detailResponses = [() => new Promise(resolve => { finish = resolve; })];
  fail(await start(group), 4);
  await waitFor(() => expect(finish).toBeDefined());
  fireEvent.click(screen.getByRole('button', { name: /Acoso/ }));
  await screen.findByText('Otro reporte');
  await act(async () => finish(json(withUrl(renewed))));
  expect(media()).toBeNull();
  expect(play).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('region', { name: 'Detalle del reporte' })).toHaveTextContent('Otro reporte');
});

it('treats renewal denial like any administrative denial', async () => {
  const { group } = await mount();
  allowed = false;
  fail(await start(group), 4);
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Detalle del reporte' })).toBeNull());
  expect(media()).toBeNull();
  expect(play).toHaveBeenCalledTimes(1);
});

it('releases playing evidence on concealment and pagehide', async () => {
  const { group } = await mount();
  const audio = await start(group); fireEvent.playing(audio);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  expect(media()).toBeNull();
  expect(audio.getAttribute('src')).toBeNull();
  visibility.mockRestore();
  const next = await start(group); fireEvent.playing(next);
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect(next.getAttribute('src')).toBeNull();
  expect(screen.queryByRole('group', { name: 'Audio de evidencia' })).toBeNull();
});

it('plays one evidence audio at a time and coalesces simultaneous renewals', async () => {
  detailResponses = [async () => json({ ...reportDetail, messages: [textMessage, audioMessage, second] })];
  const { detail } = await mount();
  const [first, other] = detail.getAllByRole('group', { name: 'Audio de evidencia' });
  const a = await start(first!); fireEvent.playing(a);
  const b = await start(other!); fireEvent.play(b); fireEvent.playing(b);
  expect(within(first!).getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  expect(within(other!).getByRole('button', { name: 'Pausar audio' })).toBeVisible();
  let finish!: (response: Response) => void;
  detailResponses = [() => new Promise(resolve => { finish = resolve; })];
  const reads = detailReads().length;
  fail(b, 4);
  const c = await start(first!);
  fail(c, 4);
  await waitFor(() => expect(finish).toBeDefined());
  expect(detailReads()).toHaveLength(reads + 1);
  await act(async () => finish(json({ ...reportDetail, messages: [textMessage, { ...audioMessage, audio: { ...audioMessage.audio, url: renewed } }, second] })));
  expect(detailReads()).toHaveLength(reads + 1);
  // Ownership, not only coalescing: the abandoned renewal of the second player must not restart it.
  expect(first!.querySelector('audio')?.getAttribute('src')).toBe(renewed);
  expect(other!.querySelector('audio')).toBeNull();
  expect(within(other!).getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  expect(play).toHaveBeenCalledTimes(4);
});

const narrow = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(max-width: 700px)', addEventListener: () => {}, removeEventListener: () => {} })));
const backToList = () => fireEvent.click(screen.getByRole('button', { name: 'Volver a la lista de reportes' }));
const reopen = () => { fireEvent.click(screen.getByRole('button', { name: /Prioritario/ })); return within(screen.getByRole('region', { name: 'Detalle del reporte' })); };

it('stops playing evidence when returning to the narrow list and never autoplays on reopening', async () => {
  narrow();
  const { detail, group } = await mount();
  draft(detail);
  const audio = await start(group); fireEvent.playing(audio);
  const reads = detailReads().length;
  backToList();
  expect(media()).toBeNull();
  expect(audio.getAttribute('src')).toBeNull();
  const reopened = reopen();
  expect(media()).toBeNull();
  expect(play).toHaveBeenCalledTimes(1);
  expect(reopened.getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  expect(detailReads()).toHaveLength(reads);
  expectDraft();
});

it('cannot restart retired evidence when a delayed renewal completes after returning to the narrow list', async () => {
  narrow();
  const { detail, group } = await mount();
  draft(detail);
  let finish!: (response: Response) => void;
  detailResponses = [() => new Promise(resolve => { finish = resolve; })];
  fail(await start(group), 4);
  await waitFor(() => expect(finish).toBeDefined());
  backToList();
  expect(media()).toBeNull();
  await act(async () => finish(json(withUrl(renewed))));
  expect(media()).toBeNull();
  expect(play).toHaveBeenCalledTimes(1);
  const reopened = reopen();
  expect(media()).toBeNull();
  expect(reopened.getByRole('button', { name: 'Reproducir audio' })).toBeVisible();
  expectDraft();
  // The same report's authoritative detail was installed; a new explicit play uses the renewed URL.
  expect((await start(reopened.getByRole('group', { name: 'Audio de evidencia' }))).getAttribute('src')).toBe(renewed);
});

it('plays and renews audio inside an appeal source report', async () => {
  detailResponses = [async () => json(reportDetail), async () => json(withUrl(renewed))];
  const service: AuthService = { googleContext: async () => ({ provider: 'google.com', authTime: Date.now() }), observe: next => { observer = next; queueMicrotask(() => next(user)); return () => {}; }, signOut: async () => { observer(null); }, signIn: async () => user, signUp: async () => user, google: async () => user, verify: async () => {} };
  render(<OperationalApp firebase={{ service, localVerification: false }} api={new ApiClient(withEmptyLegalCatalog(fetcher))} />);
  fireEvent.change(await screen.findByLabelText('Código de seis dígitos'), { target: { value: '012345' } });
  await screen.findByText('Lucía');
  fireEvent.click(screen.getByRole('button', { name: 'Apelaciones' }));
  fireEvent.click(await screen.findByRole('button', { name: 'penalty' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ver reporte de origen' }));
  const detail = within(await screen.findByRole('region', { name: 'Detalle del reporte' }));
  fail(await start(detail.getByRole('group', { name: 'Audio de evidencia' })), 4);
  await waitFor(() => expect(media()?.getAttribute('src')).toBe(renewed));
  expect(screen.getByRole('heading', { name: 'Reporte de origen de la apelación' })).toBeVisible();
  expect(listReads()).toHaveLength(0);
});
