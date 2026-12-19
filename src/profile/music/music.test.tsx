import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../../auth/api';
import type { SessionController } from '../../auth/session';
import { setup } from '../../scheduling/fixtures';
import { visualProfile } from '../../visual/fixtures';
import { parseVisualProfile } from '../../visual/contracts';
import { FavoriteSongEditor } from './FavoriteSongEditor';
import { lookupMode, parseSong, type Song } from './api';
import { PreviewSlot, SongPlayer, SongRow } from './SongRow';
import { retryAfter, retryMoment } from './retryTime';
import { musicMessage } from './useFavoriteSong';
import { useFavoriteSong } from './useFavoriteSong';

const song: Song = { videoId: 'abcdefghijk', title: 'Tema', channelTitle: 'Canal', watchUrl: 'https://www.youtube.com/watch?v=abcdefghijk', thumbnailUrl: null, embeddable: true };
const other: Song = { ...song, videoId: 'bcdefghijkl', title: 'Otro', watchUrl: 'https://www.youtube.com/watch?v=bcdefghijkl' };
const path = '/me/profile/favorite-song';
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const removalDialog = () => screen.getByRole('dialog', { name: '¿Quitar la canción favorita?' });
/** Removal always asks first: open the shared confirmation and confirm it explicitly. */
const removeSong = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar' }));
  fireEvent.click(within(removalDialog()).getByRole('button', { name: 'Quitar canción' }));
};
/** A resolved link shows its metadata apart from the one full-width save below it. */
const findResolvedSave = async () => within(await screen.findByRole('group', { name: 'Canción encontrada' })).getByRole('button', { name: 'Guardar canción' });
/** Pointer convention used for the desktop scroll reserve. */
const pointer = (desktop: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: desktop && query === '(hover: hover) and (pointer: fine)' }));
const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const deferred = <T,>() => { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const visibility = (state: 'visible' | 'hidden') => {
  const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  fireEvent(document, new Event('visibilitychange')); spy.mockRestore();
};

function Harness({ controller, foreground = true }: { controller: SessionController; foreground?: boolean }) {
  const model = useFavoriteSong(controller, { enabled: true, foreground });
  return <>{model.initialPending && <p>Cargando perfil…</p>}{foreground && <FavoriteSongEditor model={model}/>}</>;
}

it('validates optional metadata and links independently of profile access', () => {
  for (const raw of [undefined, null, {}, { ...song, watchUrl: 'https://other.test' }]) {
    expect(parseVisualProfile(visualProfile({ favoriteSong: raw })).favoriteSong).toBeNull();
  }
  expect(parseSong({ ...song, thumbnailUrl: 'https://other.test/a' })).toEqual(song);
  for (const input of ['https://evil.test', song.watchUrl + '&v=abcdefghijk', 'https://youtube.com:443/watch?v=abcdefghijk', 'https://user@youtu.be/abcdefghijk']) expect(lookupMode(input)).toBe('invalid');
  for (const input of [song.watchUrl, 'https://music.youtube.com/watch?v=abcdefghijk', 'https://youtu.be/abcdefghijk', 'https://youtube.com/shorts/abcdefghijk']) expect(lookupMode(input)).toBe('resolve');
});
it('opens the official player only on request and disposes it on hide and pagehide', () => {
  render(<SongPlayer song={song}/>);
  expect(document.querySelector('iframe')).toBeNull();
  click('Ver vista previa');
  const frame = screen.getByTitle('Vista previa de YouTube: Tema');
  expect(frame).toHaveAttribute('src', 'https://www.youtube.com/embed/abcdefghijk?end=30&playsinline=1');
  expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  expect(frame.getAttribute('src')).not.toContain('autoplay');
  expect(screen.getByText(/no un clip de audio/)).toBeVisible();
  visibility('hidden');
  expect(document.querySelector('iframe')).toBeNull();
  click('Ver vista previa'); fireEvent(window, new Event('pagehide'));
  expect(document.querySelector('iframe')).toBeNull();
  visibility('visible');
  expect(document.querySelector('iframe')).toBeNull();
});
it('keeps the external link and offers no player when playback is not authorized or embeddable', () => {
  const view = render(<SongRow song={song} playable={false}/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByRole('link', { name: 'Abrir en YouTube' })).toHaveAttribute('href', song.watchUrl);
  view.rerender(<SongRow song={{ ...song, embeddable: false }} playable/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText(/vista previa no está disponible/)).toBeVisible();
  expect(screen.getByRole('link')).toHaveAttribute('href', song.watchUrl);
});
it('previews text search selections and reconciles the explicit save by GET', async () => {
  const { controller, request } = setup();
  let favoriteSong: Song | null = null;
  request.mockImplementation(async (url, _, method) => {
    if (url.endsWith('/search')) return { results: [song, other] };
    if (method === 'PUT' || method === 'DELETE') { favoriteSong = method === 'PUT' ? song : null; return undefined; }
    return { enabled: true, searchAvailable: true, favoriteSong };
  });
  render(<Harness controller={controller}/>);
  click(await screen.findByText('Agregar canción').then(b => b.textContent!));
  const input = 'tema';
  type(input); expect(request).toHaveBeenCalledTimes(1);
  click('Buscar');
  const row = await screen.findByRole('button', { name: 'Tema Canal' });
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(row).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('button', { name: 'Guardar canción' })).toBeNull();
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-pressed', 'true');
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.slice(2)).toEqual(['POST', { query: input }]);
  const candidate = screen.getByRole('group', { name: 'Canción seleccionada' });
  // The selected row already identifies the song; Preview holds only the heading, player, link and save.
  expect(within(candidate).getByRole('heading', { name: 'Preview' })).toBeVisible();
  expect(candidate.querySelector('.song-identity')).toBeNull();
  expect(candidate).not.toHaveTextContent(/Tema|Canal/);
  expect(within(candidate).getByRole('link', { name: 'Abrir en YouTube' })).toHaveAttribute('href', song.watchUrl);
  expect(within(candidate).getByRole('button', { name: 'Guardar canción' })).toBeEnabled();
  // Selecting is the explicit preview request: the one slot shows the embed without autoplay.
  const frame = screen.getByTitle('Vista previa de YouTube: Tema');
  expect(frame).toHaveAttribute('src', 'https://www.youtube.com/embed/abcdefghijk?end=30&playsinline=1');
  expect(document.querySelectorAll('iframe')).toHaveLength(1);
  expect(screen.getByRole('list').querySelector('iframe')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Otro Canal' }));
  expect(screen.getByRole('group', { name: 'Canción seleccionada' })).toBe(candidate);
  expect(document.querySelectorAll('iframe')).toHaveLength(1);
  // The frame stays, but each song gets a fresh iframe: changing a live iframe's src adds a joint history
  // entry that Back and the app's history.go would consume, leaving the owner unable to return Home.
  expect(frame).not.toBeInTheDocument();
  const swapped = screen.getByTitle('Vista previa de YouTube: Otro');
  expect(swapped).toHaveAttribute('src', 'https://www.youtube.com/embed/bcdefghijkl?end=30&playsinline=1');
  expect(swapped.closest('.song-frame')).toBe(candidate.querySelector('.song-frame'));
  fireEvent.click(row);
  click('Guardar canción');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Canción favorita' })).toHaveFocus());
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/Canción guardada/)).toBeNull();
  expect(request.mock.calls[2]?.slice(2)).toEqual(['PUT', { videoId: song.videoId }]);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
  expect(screen.queryByText('Ver vista previa')).toBeNull();
  await removeSong(); await screen.findByText('Agregar canción');
  expect(request.mock.calls.map(c => c[0])).toEqual([path, path + '/search', path, path, path, path]);
});
it('keeps one stable removal phase until the reconciling GET installs the empty state', async () => {
  const { controller, request } = setup();
  const write = deferred<undefined>(), read = deferred<unknown>();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song })
    .mockReturnValueOnce(write.promise).mockReturnValueOnce(read.promise);
  render(<Harness controller={controller}/>);
  await removeSong();
  const phase = () => {
    expect(screen.getByText('Tema')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Quitando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reemplazar' })).toBeDisabled();
    expect(screen.queryByText('Agregar canción')).toBeNull();
    expect(screen.queryByText(/Guardando/)).toBeNull();
  };
  phase();
  await act(async () => write.resolve(undefined));
  phase();
  fireEvent.click(screen.getByRole('button', { name: 'Quitando…' }));
  await act(async () => read.resolve({ enabled: true, searchAvailable: true, favoriteSong: null }));
  expect(screen.queryByText('Tema')).toBeNull();
  expect(screen.getByText('Agregar canción')).toBeEnabled();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/Canción quitada/)).toBeNull();
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(1);
});
it('keeps the confirmed song and draft when a save fails definitively', async () => {
  const { controller, request } = setup();
  const owner = { enabled: true, searchAvailable: true, favoriteSong: song };
  request.mockResolvedValueOnce(owner).mockResolvedValueOnce({ results: [other] })
    .mockRejectedValueOnce(new ApiError('backend', 422, 'SONG_UNAVAILABLE')).mockResolvedValueOnce(owner);
  render(<Harness controller={controller}/>);
  click((await screen.findByText('Reemplazar')).textContent!);
  type('otro'); click('Buscar');
  fireEvent.click(await screen.findByRole('button', { name: 'Otro Canal' }));
  click('Guardar canción');
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos una canción disponible');
  expect(screen.getByText('Tema')).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('otro');
  expect(screen.getByRole('button', { name: 'Otro Canal' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Guardar canción' })).toBeEnabled();
  expect(request.mock.calls.filter(c => c[2] === 'PUT')).toHaveLength(1);
});
it('keeps disabled owner access delete-only and fences uncertain writes until GET succeeds', async () => {
  const { controller, request } = setup();
  const owner = { enabled: false, searchAvailable: false, favoriteSong: song };
  request.mockResolvedValueOnce(owner).mockRejectedValueOnce(new ApiError('network')).mockRejectedValueOnce(new ApiError('network')).mockResolvedValueOnce(owner);
  render(<Harness controller={controller}/>);
  await removeSong();
  await screen.findByText(/No pudimos confirmar el resultado/);
  expect(screen.getByText('Tema')).toBeVisible();
  expect(screen.getByText('Quitar')).toBeDisabled();
  expect(screen.queryByText('Reemplazar')).toBeNull();
  expect(screen.queryByText('Ver vista previa')).toBeNull();
  click('Actualizar canción');
  await waitFor(() => expect(screen.getByText('Quitar')).toBeEnabled());
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(1);
});
it('revalidates silently on a healthy tab return, retaining DOM, drafts, selection and enabled controls', async () => {
  const { controller, request } = setup();
  const owner = { enabled: true, searchAvailable: true, favoriteSong: song };
  const resume = deferred<unknown>();
  request.mockResolvedValueOnce(owner).mockResolvedValueOnce({ results: [song, other] }).mockReturnValueOnce(resume.promise);
  render(<Harness controller={controller}/>);
  click((await screen.findByText('Reemplazar')).textContent!);
  type('tema'); click('Buscar');
  fireEvent.click(await screen.findByRole('button', { name: 'Otro Canal' }));
  const input = screen.getByRole('textbox'); input.focus();
  const save = screen.getByRole('button', { name: 'Guardar canción' });
  visibility('hidden'); visibility('visible');
  expect(request).toHaveBeenCalledTimes(3);
  const check = () => {
    expect(screen.getByRole('textbox')).toBe(input);
    expect(input).toHaveFocus(); expect(input).toHaveValue('tema'); expect(input).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Guardar canción' })).toBe(save);
    expect(save).toBeEnabled(); expect(screen.getByText('Quitar')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Otro Canal' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('status')).toBeNull(); expect(screen.queryByText('Cargando perfil…')).toBeNull();
  };
  check();
  visibility('visible');
  expect(request).toHaveBeenCalledTimes(3);
  await act(async () => resume.resolve(owner));
  check();
});
it('retains the snapshot on failed revalidation and blocks writes until a GET succeeds', async () => {
  const { controller, request } = setup();
  const owner = { enabled: true, searchAvailable: true, favoriteSong: song };
  request.mockResolvedValueOnce(owner).mockRejectedValueOnce(new ApiError('network')).mockResolvedValueOnce(owner);
  render(<Harness controller={controller}/>);
  await screen.findByText('Tema');
  visibility('visible');
  expect(await screen.findByRole('alert')).toHaveTextContent('Se muestra la última versión confirmada');
  expect(screen.getByText('Tema')).toBeVisible();
  expect(screen.getByText('Quitar')).toBeDisabled();
  click('Actualizar canción');
  await waitFor(() => expect(screen.getByText('Quitar')).toBeEnabled());
  expect(screen.queryByRole('alert')).toBeNull();
});
it('rejects an older background GET once a removal supersedes it', async () => {
  const { controller, request } = setup();
  const background = deferred<unknown>();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song })
    .mockReturnValueOnce(background.promise).mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: null });
  render(<Harness controller={controller}/>);
  await screen.findByText('Tema');
  visibility('visible');
  await removeSong();
  expect(request.mock.calls[1]?.[1].aborted).toBe(true);
  await screen.findByText('Agregar canción');
  await act(async () => background.resolve({ enabled: true, searchAvailable: true, favoriteSong: song }));
  expect(screen.queryByText('Tema')).toBeNull();
});
it('reads nothing while not foreground and keeps the boundary pending until the first GET settles', async () => {
  const { controller, request } = setup();
  const initial = deferred<unknown>();
  request.mockReturnValueOnce(initial.promise);
  const view = render(<Harness controller={controller} foreground={false}/>);
  expect(request).not.toHaveBeenCalled();
  view.rerender(<Harness controller={controller}/>);
  expect(screen.getByText('Cargando perfil…')).toBeVisible();
  expect(screen.queryByText('Canción favorita')).toBeNull();
  await act(async () => initial.reject(new ApiError('backend', 500)));
  expect(screen.queryByText('Cargando perfil…')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar tu canción favorita.');
  expect(request).toHaveBeenCalledTimes(1);
});
it('retires a lookup on surface exit and ignores its late response while keeping the draft', async () => {
  const { controller, request } = setup();
  const owner = { enabled: true, searchAvailable: true, favoriteSong: null };
  const lookup = deferred<unknown>();
  request.mockResolvedValueOnce(owner).mockReturnValueOnce(lookup.promise).mockResolvedValue(owner);
  const view = render(<Harness controller={controller}/>);
  click((await screen.findByText('Agregar canción')).textContent!); type('draft'); click('Buscar');
  view.rerender(<Harness controller={controller} foreground={false}/>);
  expect(request.mock.calls[1]?.[1].aborted).toBe(true);
  await act(async () => lookup.resolve({ results: [song] }));
  view.rerender(<Harness controller={controller}/>);
  expect(await screen.findByRole('textbox')).toHaveValue('draft');
  expect(screen.queryByRole('button', { name: 'Tema Canal' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Buscar' })).toBeEnabled();
});
it.each([429, 503])('isolates lookup failure %i and leaves direct lookup available', async status => {
  const { controller, request } = setup();
  const owner = { enabled: true, searchAvailable: true, favoriteSong: song };
  request.mockResolvedValueOnce(owner).mockRejectedValueOnce(new ApiError('backend', status))
    .mockResolvedValueOnce({ ...owner, searchAvailable: false }).mockResolvedValueOnce(song);
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar'));
  type('búsqueda'); click('Buscar');
  expect(await screen.findByRole('alert')).toHaveTextContent(status === 429 ? 'muchas solicitudes seguidas' : 'YouTube no está disponible');
  await waitFor(() => expect(screen.getByText('Buscar')).toBeDisabled());
  type(song.watchUrl); click('Consultar enlace');
  expect(await findResolvedSave()).toBeEnabled();
  expect(request.mock.calls.filter(c => c[0].endsWith('/search'))).toHaveLength(1);
});
it('shows an actionable empty result without changing the saved song', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song }).mockResolvedValueOnce({ results: [] });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar'));
  type('otra'); click('Buscar');
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos resultados');
  expect(screen.getByText('Tema')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
});
it.each(['account', 'profile', 'generation', 'inactive'])('retires the owner and its pending write on %s change', async change => {
  const { controller, request } = setup();
  const original = controller.snapshot;
  const generation = vi.spyOn(controller, 'sessionGeneration', 'get').mockReturnValue(1);
  let notify = () => {};
  vi.spyOn(controller, 'subscribe').mockImplementation(listener => { notify = listener; return () => {}; });
  let resolve!: () => void;
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song })
    .mockReturnValueOnce(new Promise<void>(done => { resolve = done; }))
    .mockResolvedValue({ enabled: true, searchAvailable: true, favoriteSong: null });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar')); type('borrador privado');
  await removeSong();
  act(() => {
    if (change === 'generation') generation.mockReturnValue(2);
    controller.snapshot = { ...original, account: { id: change === 'account' ? 'other' : 'me', status: 'ACTIVE' },
      profile: { id: change === 'profile' ? 'other' : 'profile', userId: change === 'account' ? 'other' : 'me', status: change === 'inactive' ? 'INACTIVE' : 'ACTIVE' } };
    notify();
  });
  expect(request.mock.calls[1]?.[1].aborted).toBe(true);
  await act(async () => resolve());
  expect(request).toHaveBeenCalledTimes(change === 'inactive' ? 2 : 3);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('Tema')).toBeNull();
});
it.each(['MUSIC_DAILY_LIMIT', 'UNRECOGNIZED_REASON'])('localizes search availability reason %s', async reason => {
  const { controller, request } = setup();
  request.mockResolvedValue({ enabled: true, searchAvailable: false, searchUnavailableReason: reason, favoriteSong: null });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  expect(screen.getByText(reason === 'MUSIC_DAILY_LIMIT' ? /límite diario/ : /no está disponible en este momento/)).toBeVisible();
  expect(document.body).not.toHaveTextContent(reason);
});
it.each(['hit', 'miss'])('permits explicit cache-only search on a cache %s', async outcome => {
  const { controller, request } = setup();
  const owner = { enabled: true, searchAvailable: true, searchUnavailableReason: 'MUSIC_DAILY_LIMIT', favoriteSong: null };
  request.mockResolvedValueOnce(owner);
  if (outcome === 'hit') request.mockResolvedValueOnce({ results: [song] });
  else request.mockRejectedValueOnce(new ApiError('backend', 429, 'MUSIC_DAILY_LIMIT')).mockResolvedValueOnce(owner).mockResolvedValueOnce(song);
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  expect(screen.getByText(/límite diario de búsquedas nuevas\. Las búsquedas recientes pueden seguir disponibles/)).toBeVisible();
  type('tema'); expect(request).toHaveBeenCalledTimes(1); click('Buscar');
  if (outcome === 'miss') {
    expect(await screen.findByRole('alert')).toHaveTextContent('pegá el enlace de YouTube');
    await waitFor(() => expect(screen.getByText('Buscar')).toBeEnabled());
    type(song.watchUrl); click('Consultar enlace');
  }
  expect(await (outcome === 'miss' ? findResolvedSave() : screen.findByRole('button', { name: 'Tema Canal' }))).toBeVisible();
  expect(request.mock.calls.filter(call => call[0].endsWith('/search'))).toHaveLength(1);
});
it('clears an existing song while disabled and reconciles the empty 204 by GET', async () => {
  const { controller, request } = setup();
  const owner = { enabled: false, searchAvailable: false, favoriteSong: song };
  request.mockResolvedValueOnce(owner).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ...owner, favoriteSong: null });
  render(<Harness controller={controller}/>);
  await removeSong();
  await waitFor(() => expect(screen.queryByText('Tema')).toBeNull());
  expect(request.mock.calls.map(([url, , method]) => [url, method ?? 'GET'])).toEqual([[path, 'GET'], [path, 'DELETE'], [path, 'GET']]);
});
it('closes the editor deliberately, discarding only the unsaved draft', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song }).mockResolvedValueOnce({ results: [other] });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar'));
  type('otro'); click('Buscar');
  fireEvent.click(await screen.findByRole('button', { name: 'Otro Canal' }));
  click('Cancelar');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByText('Tema')).toBeVisible();
  fireEvent.click(screen.getByText('Reemplazar'));
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(request).toHaveBeenCalledTimes(2);
});
it('completes a save reconciliation after the surface is left and shows the result on return', async () => {
  const { controller, request } = setup();
  const reconcile = deferred<unknown>();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: null }).mockResolvedValueOnce({ results: [song] })
    .mockResolvedValueOnce(undefined).mockReturnValueOnce(reconcile.promise).mockResolvedValue({ enabled: true, searchAvailable: true, favoriteSong: song });
  const view = render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  type('tema'); click('Buscar');
  fireEvent.click(await screen.findByRole('button', { name: 'Tema Canal' }));
  click('Guardar canción');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  view.rerender(<Harness controller={controller} foreground={false}/>);
  expect(request.mock.calls[3]?.[1].aborted).toBe(false);
  await act(async () => reconcile.resolve({ enabled: true, searchAvailable: true, favoriteSong: song }));
  view.rerender(<Harness controller={controller}/>);
  expect(screen.getByText('Tema')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Quitar' })).toBeEnabled();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(request.mock.calls.filter(c => c[2] === 'PUT')).toHaveLength(1);
});
it('keeps results and selection while typing and replaces them only with a new lookup', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: null })
    .mockResolvedValueOnce({ results: [song] }).mockResolvedValueOnce({ results: [other] });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  type('tema'); click('Buscar');
  fireEvent.click(await screen.findByRole('button', { name: 'Tema Canal' }));
  type('otro');
  expect(screen.getByRole('button', { name: 'Tema Canal' })).toHaveAttribute('aria-pressed', 'true');
  expect(within(screen.getByRole('group', { name: 'Canción seleccionada' })).getByTitle('Vista previa de YouTube: Tema')).toBeInTheDocument();
  click('Buscar');
  expect(screen.queryByRole('button', { name: 'Tema Canal' })).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
  expect(await screen.findByRole('button', { name: 'Otro Canal' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('button', { name: 'Tema Canal' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Canción seleccionada' })).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
});
it('disposes the slot embed on hide and pagehide without restarting it, keeping the frame', () => {
  const poster = "https://i.ytimg.com/vi/abcdefghijk/default.jpg";
  const view = render(<PreviewSlot song={{...song, thumbnailUrl:poster}}/>);
  expect(document.querySelector('iframe')).not.toBeNull();
  visibility('hidden'); visibility('visible');
  expect(document.querySelector('iframe')).toBeNull();
  expect(document.querySelector('.song-frame')).not.toBeNull();
  expect(screen.getByRole('button', {name:'Ver vista previa'}).querySelector('img')).toHaveAttribute('src',poster);
  click('Ver vista previa');
  fireEvent(window, new Event('pagehide'));
  expect(document.querySelector('iframe')).toBeNull();
  view.rerender(<PreviewSlot song={other}/>);
  expect(screen.getByTitle('Vista previa de YouTube: Otro')).toBeInTheDocument();
  view.rerender(<PreviewSlot song={{ ...other, embeddable: false }}/>);
  expect(document.querySelector('iframe')).toBeNull();
  expect(screen.getByText(/vista previa no está disponible/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Abrir en YouTube' })).toHaveAttribute('href', other.watchUrl);
});
it('shows long waits as a local time and short ones in seconds', () => {
  const now = new Date(2026, 11, 18, 21, 40, 10).getTime();
  expect(retryAfter(20, now)).toBe('en 20 segundos');
  expect(retryAfter(undefined, now)).toBe('más tarde');
  expect(retryMoment(new Date(2026, 11, 18, 23, 5, 1).getTime(), now)).toBe('a partir de las 23:06');
  expect(retryMoment(new Date(2026, 11, 19, 5, 0, 0).getTime(), now)).toBe('mañana a partir de las 05:00');
  expect(retryMoment(new Date(2026, 11, 21, 5, 0, 0).getTime(), now)).toBe('a partir del 21/12 a las 05:00');
  const daily = musicMessage(new ApiError('backend', 429, 'MUSIC_DAILY_LIMIT', {}, 26436), 'search');
  expect(daily).toMatch(/^Se alcanzó el límite diario de búsquedas .* Podés volver a buscar (mañana )?a partir de las \d\d:\d\d\. Mientras tanto, pegá el enlace de YouTube de la canción\.$/);
  expect(daily).not.toContain('26436');
  expect(musicMessage(new ApiError('backend', 429, 'MUSIC_DAILY_LIMIT', {}, 26436), 'resolve')).not.toContain('pegá el enlace');
});
it('shows the reset time from GET when search is unavailable', async () => {
  const { controller, request } = setup();
  request.mockResolvedValue({ enabled: true, searchAvailable: false, searchUnavailableReason: 'MUSIC_DAILY_LIMIT', retryAt: '2099-01-02T08:00:00Z', favoriteSong: null });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  expect(screen.getByText(/Podés volver a buscar a partir del 2\/1 a las \d\d:\d\d\. Mientras tanto, pegá el enlace/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Buscar' })).toBeDisabled();
});

it('retires an edited link and saves a freshly resolved card exactly once without preview', async () => {
  const {controller, request} = setup();
  const owner = {enabled:true, searchAvailable:false, favoriteSong:other};
  request.mockResolvedValueOnce(owner).mockResolvedValueOnce(song).mockResolvedValueOnce(song)
    .mockResolvedValueOnce(undefined).mockResolvedValueOnce({...owner, favoriteSong:song});
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar'));
  type(song.watchUrl); click('Consultar enlace');
  const first = await findResolvedSave();
  // Metadata stands apart from the full-width primary save below it; nothing else is actionable.
  const card = screen.getByRole('group', { name: 'Canción encontrada' });
  expect(card.firstElementChild).toHaveClass('song-identity');
  expect(card.lastElementChild).toBe(first);
  expect(first).toHaveClass('login-button', 'login-primary');
  expect(first.querySelector('.song-identity')).toBeNull();
  expect(within(card).getAllByRole('button')).toEqual([first]);
  type(other.watchUrl); expect(first).not.toBeInTheDocument();
  type(song.watchUrl); click('Consultar enlace');
  const save = await findResolvedSave();
  expect(request.mock.calls.map(c => c[2])).toEqual([undefined,'POST','POST']);
  expect(document.querySelector('iframe')).toBeNull();
  fireEvent.click(save); fireEvent.click(save);
  await screen.findByText('Reemplazar');
  expect(request.mock.calls.slice(3).map(c => c.slice(2))).toEqual([['PUT',{videoId:song.videoId}],[]]);
});

it('scrolls once to results and preview on explicit actions only', async () => {
  const scroll = vi.fn(), previous = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  vi.stubGlobal('matchMedia', () => ({matches:true}));
  try {
    const {controller,request} = setup();
    const owner = {enabled:true, searchAvailable:true, favoriteSong:null};
    request.mockResolvedValue(owner).mockResolvedValueOnce(owner).mockResolvedValueOnce({results:[song]});
    const view = render(<Harness controller={controller}/>);
    fireEvent.click(await screen.findByText('Agregar canción'));
    type('tema'); expect(scroll).not.toHaveBeenCalled(); click('Buscar');
    const row = await screen.findByRole('button',{name:'Tema Canal'});
    expect(scroll.mock.contexts).toEqual([row.closest('.song-results-block')]);
    fireEvent.click(row);
    expect(scroll.mock.contexts[1]).toBe(screen.getByRole('group',{name:'Canción seleccionada'}));
    expect(scroll).toHaveBeenLastCalledWith({behavior:'instant',block:'start'});
    type('nuevo'); visibility('visible');
    view.rerender(<Harness controller={controller} foreground={false}/>);
    view.rerender(<Harness controller={controller}/>);
    await screen.findByText('Preview');
    expect(scroll).toHaveBeenCalledTimes(2);
  } finally { HTMLElement.prototype.scrollIntoView = previous; vi.unstubAllGlobals(); }
});

it('orders the saved card as metadata, the YouTube link and two equal management actions', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song });
  render(<Harness controller={controller}/>);
  const replace = await screen.findByRole('button', { name: 'Reemplazar' });
  const card = replace.closest('.song-saved')!;
  expect([...card.children].map(child => child.className)).toEqual(['song-identity', 'song-link', 'song-manage']);
  expect([...card.querySelector('.song-manage')!.children]).toEqual([replace, screen.getByRole('button', { name: 'Quitar' })]);
  fireEvent.click(replace);
  // While editing, Quitar keeps its column and Reemplazar is not offered.
  expect(within(card as HTMLElement).getAllByRole('button').map(button => button.textContent)).toEqual(['Quitar']);
});
it('asks before removing and sends DELETE only after explicit confirmation', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: { ...song, channelTitle: 'Canal - Topic' } })
    .mockResolvedValueOnce(undefined).mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: null });
  render(<Harness controller={controller}/>);
  // Original channel metadata, including the YouTube Topic suffix, is shown unchanged.
  expect(await screen.findByText('Canal - Topic')).toBeVisible();
  const trigger = screen.getByRole('button', { name: 'Quitar' });
  fireEvent.click(trigger);
  expect(removalDialog()).toHaveAttribute('open');
  expect(within(removalDialog()).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  fireEvent.click(within(removalDialog()).getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent(removalDialog(), new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(trigger);
  act(() => { window.dispatchEvent(new PopStateEvent('popstate')); });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(0);
  expect(screen.getByText('Tema')).toBeVisible();
  await removeSong();
  expect(screen.queryByRole('dialog')).toBeNull();
  await screen.findByText('Agregar canción');
  expect(request.mock.calls.map(([url, , method]) => [url, method ?? 'GET'])).toEqual([[path, 'GET'], [path, 'DELETE'], [path, 'GET']]);
});
it('retires an open removal confirmation when the saved song disappears and never reopens it', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: song })
    .mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: null })
    .mockResolvedValueOnce({ enabled: true, searchAvailable: true, favoriteSong: other });
  render(<Harness controller={controller}/>);
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar' }));
  expect(removalDialog()).toBeInTheDocument();
  visibility('visible');
  await screen.findByText('Agregar canción');
  expect(screen.queryByRole('dialog')).toBeNull();
  visibility('visible');
  await screen.findByText('Otro');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(0);
});
it.each([true, false])('reserves trailing room only on desktop (%s), at the end of the document', async desktop => {
  const scroll = vi.fn(), previous = HTMLElement.prototype.scrollIntoView;
  pointer(desktop);
  HTMLElement.prototype.scrollIntoView = scroll;
  const height = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(1500);
  vi.stubGlobal('innerHeight', 1000); vi.stubGlobal('scrollY', 400);
  try {
    const { controller, request } = setup();
    const owner = { enabled: true, searchAvailable: true, favoriteSong: null };
    request.mockResolvedValueOnce(owner).mockResolvedValueOnce({ results: [song] });
    render(<Harness controller={controller}/>);
    fireEvent.click(await screen.findByText('Agregar canción'));
    const room = () => document.querySelector<HTMLElement>('.song-scroll-room');
    // Never between profile cards: the reserve is the last element of the scrollable document.
    expect(document.body.lastElementChild).toBe(room());
    expect(room()?.style.height).toBe('');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { top: this.classList.contains('song-results-block') ? 300 : 0 } as DOMRect;
    });
    type('tema'); click('Buscar');
    await screen.findByRole('button', { name: 'Tema Canal' });
    // The block starts at 700; the page can scroll only to 500, so a desktop reserves 200px before scrolling.
    // Touch layouts scroll naturally and never add blank space.
    expect(room()?.style.height).toBe(desktop ? '200px' : '');
    expect(scroll).toHaveBeenCalledTimes(1);
    click('Cancelar');
    expect(room()).toBeNull();
  } finally { HTMLElement.prototype.scrollIntoView = previous; height.mockRestore(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
});
