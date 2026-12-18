import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../../auth/api';
import { setup } from '../../scheduling/fixtures';
import { visualProfile } from '../../visual/fixtures';
import { parseVisualProfile } from '../../visual/contracts';
import { FavoriteSongEditor } from './FavoriteSongEditor';
import { lookupMode, parseSong, type Song } from './api';
import { SongRow } from './SongRow';

const song: Song = { videoId: 'abcdefghijk', title: 'Tema', channelTitle: 'Canal', watchUrl: 'https://www.youtube.com/watch?v=abcdefghijk', thumbnailUrl: null, embeddable: true };
const path = '/me/profile/favorite-song';
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });

it('validates optional metadata and links independently of profile access', () => {
  for (const raw of [undefined, null, {}, { ...song, watchUrl: 'https://other.test' }]) {
    expect(parseVisualProfile(visualProfile({ favoriteSong: raw })).favoriteSong).toBeNull();
  }
  expect(parseSong({ ...song, thumbnailUrl: 'https://other.test/a' })).toEqual(song);
  for (const input of ['https://evil.test', song.watchUrl + '&v=abcdefghijk', 'https://youtube.com:443/watch?v=abcdefghijk', 'https://user@youtu.be/abcdefghijk']) expect(lookupMode(input)).toBe('invalid');
  for (const input of [song.watchUrl, 'https://music.youtube.com/watch?v=abcdefghijk', 'https://youtu.be/abcdefghijk', 'https://youtube.com/shorts/abcdefghijk']) expect(lookupMode(input)).toBe('resolve');
});
it('loads the player on demand and disposes it on hide, preserving the external link', () => {
  const view = render(<SongRow song={song}/>);
  expect(document.querySelector('iframe')).toBeNull();
  click('Ver reproductor');
  expect(screen.getByTitle('YouTube · Tema')).toHaveAttribute('src', 'https://www.youtube.com/embed/abcdefghijk?end=30');
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange')); hidden.mockRestore();
  expect(document.querySelector('iframe')).toBeNull();
  view.rerender(<SongRow song={{ ...song, embeddable: false }}/>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByRole('link')).toHaveAttribute('href', song.watchUrl);
});
it.each(['search','resolve'])('requires explicit %s, selection and save and reconciles writes by GET', async mode => {
  const { controller, request } = setup();
  let favoriteSong: Song | null = null;
  request.mockImplementation(async (url, _, method) => {
    if (url.endsWith('/search')) return { results: [song] };
    if (url.endsWith('/resolve')) return song;
    if (method === 'PUT' || method === 'DELETE') { favoriteSong = method === 'PUT' ? song : null; return undefined; }
    return { enabled: true, searchAvailable: mode === 'search', favoriteSong };
  });
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  const input = mode === 'search' ? 'tema' : song.watchUrl;
  type(input); expect(request).toHaveBeenCalledTimes(1);
  click(mode === 'search' ? 'Buscar' : 'Consultar enlace');
  fireEvent.click(await screen.findByText('Elegir Tema'));
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.slice(2)).toEqual(['POST', mode === 'search' ? {query:input} : {url:input}]);
  click('Guardar canción');
  await screen.findByText('Reemplazar canción');
  expect(request.mock.calls[2]?.slice(2)).toEqual(['PUT', { videoId: song.videoId }]);
  click('Quitar canción'); await screen.findByText('Agregar canción');
  expect(request.mock.calls.map(c => c[0])).toEqual([path, path + '/' + mode, path, path, path, path]);
});
it('keeps disabled owner access delete-only and fences uncertain writes until GET succeeds', async () => {
  const {controller, request} = setup();
  const owner = {enabled:false, searchAvailable:false, favoriteSong:song};
  request.mockResolvedValueOnce(owner).mockRejectedValueOnce(new ApiError('network')).mockRejectedValueOnce(new ApiError('network')).mockResolvedValueOnce(owner);
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Quitar canción'));
  await screen.findByRole('alert');
  expect(screen.getByText('Quitar canción')).toBeDisabled();
  expect(screen.queryByText('Ver reproductor')).toBeNull();
  click('Actualizar canción');
  await waitFor(() => expect(screen.getByText('Quitar canción')).toBeEnabled());
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(1);
});
it('ignores a late provider response after resume and keeps the draft', async () => {
  const {controller, request} = setup();
  const owner = {enabled:true, searchAvailable:true, favoriteSong:null};
  let complete!: (value:unknown) => void;
  request.mockResolvedValue(owner).mockResolvedValueOnce(owner).mockReturnValueOnce(new Promise(resolve => {complete = resolve;}));
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción')); type('draft'); click('Buscar');
  fireEvent(document, new Event('visibilitychange'));
  expect(request.mock.calls[1]?.[1].aborted).toBe(true);
  await act(async () => complete({results:[song]}));
  expect(screen.getByRole('textbox')).toHaveValue('draft');
  expect(screen.queryByText('Elegir Tema')).toBeNull();
});


it.each([429, 503])('isolates lookup failure %i and leaves direct lookup available', async status => {
  const { controller, request } = setup();
  const owner = {enabled:true, searchAvailable:true, favoriteSong:song};
  request.mockResolvedValueOnce(owner).mockRejectedValueOnce(new ApiError('backend',status))
    .mockResolvedValueOnce({...owner, searchAvailable:false}).mockResolvedValueOnce(song);
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar canción'));
  type('búsqueda'); click('Buscar');
  expect(await screen.findByRole('alert')).toHaveTextContent(status === 429 ? 'límite' : 'YouTube no está disponible');
  expect(screen.getByText('Buscar')).toBeDisabled();
  type(song.watchUrl); click('Consultar enlace');
  expect(await screen.findByText('Elegir Tema')).toBeEnabled();
  expect(request.mock.calls.filter(c => c[0].endsWith('/search'))).toHaveLength(1);
});
it('shows an actionable empty result without changing the saved song', async () => {
  const { controller, request } = setup();
  request.mockResolvedValueOnce({enabled:true, searchAvailable:true, favoriteSong:song}).mockResolvedValueOnce({results:[]});
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar canción'));
  type('otra'); click('Buscar');
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos resultados');
  expect(screen.getByText('Tema')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
});

it.each(['account','profile','generation','inactive'])('retires the editor and its pending write on %s change', async change => {
  const {controller, request} = setup();
  const original = controller.snapshot;
  const generation = vi.spyOn(controller, 'sessionGeneration', 'get').mockReturnValue(1);
  let notify = () => {};
  vi.spyOn(controller,'subscribe').mockImplementation(listener => { notify = listener; return () => {}; });
  let resolve!: () => void;
  request.mockResolvedValueOnce({enabled:true, searchAvailable:true, favoriteSong:song})
    .mockReturnValueOnce(new Promise<void>(done => {resolve = done;}))
    .mockResolvedValue({enabled:true, searchAvailable:true, favoriteSong:null});
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Reemplazar canción')); type('borrador privado');
  click('Quitar canción');
  act(() => {
    if (change === 'generation') generation.mockReturnValue(2);
    controller.snapshot = {...original, account:{id:change === 'account' ? 'other' : 'me', status:'ACTIVE'},
      profile:{id:change === 'profile' ? 'other' : 'profile', userId:change === 'account' ? 'other' : 'me', status:change === 'inactive' ? 'INACTIVE' : 'ACTIVE'}};
    notify();
  });
  expect(request.mock.calls[1]?.[1].aborted).toBe(true);
  await act(async () => resolve());
  expect(request).toHaveBeenCalledTimes(change === 'inactive' ? 2 : 3);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('Tema')).toBeNull();
});
it.each(['MUSIC_DAILY_LIMIT','UNRECOGNIZED_REASON'])('localizes search availability reason %s', async reason => {
  const {controller, request} = setup();
  request.mockResolvedValue({enabled:true, searchAvailable:false, searchUnavailableReason:reason, favoriteSong:null});
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  expect(screen.getByText(reason === 'MUSIC_DAILY_LIMIT' ? /límite diario/ : /no está disponible en este momento/)).toBeVisible();
  expect(document.body).not.toHaveTextContent(reason);
});

it.each(['hit','miss'])('permits explicit cache-only search on a cache %s', async outcome => {
  const {controller, request} = setup();
  const owner = {enabled:true, searchAvailable:true, searchUnavailableReason:'MUSIC_DAILY_LIMIT', favoriteSong:null};
  request.mockResolvedValueOnce(owner);
  if (outcome === 'hit') request.mockResolvedValueOnce({results:[song]});
  else request.mockRejectedValueOnce(new ApiError('backend',429,'MUSIC_DAILY_LIMIT')).mockResolvedValueOnce(owner).mockResolvedValueOnce(song);
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Agregar canción'));
  expect(screen.getByText('Se alcanzó el límite diario de búsquedas. Es posible que algunos resultados sigan disponibles. También podés pegar un enlace de YouTube.')).toBeVisible();
  type('tema'); expect(request).toHaveBeenCalledTimes(1); click('Buscar');
  if (outcome === 'miss') {
    expect(await screen.findByRole('alert')).toHaveTextContent('límite');
    expect(screen.getByText('Buscar')).toBeEnabled();
    type(song.watchUrl); click('Consultar enlace');
  }
  expect(await screen.findByText('Elegir Tema')).toBeVisible();
  expect(request.mock.calls.filter(call => call[0].endsWith('/search'))).toHaveLength(1);
});
it('clears an existing song while disabled and reconciles the empty 204 by GET', async () => {
  const {controller,request} = setup();
  const owner = {enabled:false, searchAvailable:false, favoriteSong:song};
  request.mockResolvedValueOnce(owner).mockResolvedValueOnce(undefined).mockResolvedValueOnce({...owner,favoriteSong:null});
  render(<FavoriteSongEditor controller={controller}/>);
  fireEvent.click(await screen.findByText('Quitar canción'));
  await waitFor(()=>expect(screen.queryByText('Tema')).toBeNull());
  expect(request.mock.calls.map(([url,,method])=>[url,method ?? 'GET'])).toEqual([[path,'GET'],[path,'DELETE'],[path,'GET']]);
});
