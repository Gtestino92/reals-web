import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { controllerFixture } from '../chat/fixtures';
import { parseSearchPreference, SearchPreference } from './SearchPreference';

const state = (preferVerifiedPhone: boolean, verifiedPhonePreferenceAvailable = true) => ({ ownerPhoneVerified: true, verifiedPhonePreferenceAvailable, preferVerifiedPhone });
const path = '/me/matchmaking-preferences';
const title = 'Priorizar personas con teléfono verificado';
const toggle = () => screen.findByRole('switch', { name: title });
function fixture() {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request');
  const mount = () => render(<SearchPreference controller={controller}/>);
  return { request, mount };
}
function deferred() {
  let resolve!: (raw: unknown) => void;
  const promise = new Promise<unknown>(done => { resolve = done; });
  return { promise, resolve };
}

it('requires both booleans independently', () => {
  for (const available of [false, true]) for (const saved of [false, true]) {
    expect(parseSearchPreference(state(saved, available))).toEqual(state(saved, available));
  }
  for (const raw of [[], null, {}, undefined, 'false', 1]) expect(() => parseSearchPreference(raw)).toThrow();
  for (const field of ['verifiedPhonePreferenceAvailable', 'preferVerifiedPhone']) for (const bad of [undefined, null, 0, 'true']) {
    expect(() => parseSearchPreference({ ...state(true), [field]: bad })).toThrow();
  }
});

it.each(['PHONE_VERIFICATION_REQUIRED', 'VERIFIED_PHONE_PREFERENCE_UNAVAILABLE'])('reconciles %s once', async code => {
  const { request, mount } = fixture();
  request.mockResolvedValueOnce(state(false)).mockRejectedValueOnce(new ApiError('backend', 409, code))
    .mockResolvedValueOnce({ ...state(true), ownerPhoneVerified: false });
  mount();
  fireEvent.click(await toggle());
  await screen.findByText(/Tu preferencia está guardada/);
  expect(screen.queryByRole('button', { name: 'Descartar preferencia guardada' })).toBeNull();
  expect(await toggle()).toBeDisabled();
  expect(await toggle()).not.toBeChecked();
  fireEvent.click(await toggle());
  expect(request.mock.calls.map(([, , method]) => method ?? 'GET')).toEqual(['GET', 'PUT', 'GET']);
  request.mockResolvedValueOnce(state(true));
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
  expect(request.mock.calls.filter(([, , method]) => method === 'PUT')).toHaveLength(1);
});

it('holds enable until the return read confirms eligibility', async () => {
  const controller = controllerFixture(), pending = deferred();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(state(false)).mockReturnValueOnce(pending.promise);
  const renderSurface = (active: boolean) => <SearchPreference controller={controller} active={active}/>;
  const view = render(renderSurface(true));
  expect(await toggle()).toBeEnabled();
  view.rerender(renderSurface(false));
  view.rerender(renderSurface(true));
  expect(await toggle()).toBeDisabled();
  fireEvent.click(await toggle());
  await act(() => pending.resolve({ ...state(false), ownerPhoneVerified: false }));
  expect(await toggle()).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(2);
});

it('keeps eligibility unknown for a legacy response', async () => {
  const { request, mount } = fixture();
  request.mockResolvedValue({ verifiedPhonePreferenceAvailable: true, preferVerifiedPhone: false });
  mount();
  expect(await toggle()).toBeDisabled();
  expect(screen.getByText(/No pudimos confirmar si podés/)).toBeVisible();
  expect(screen.queryByText(/Verificá tu número/)).toBeNull();
});

it('waits for GET, submits one exact PUT and reconciles both response fields', async () => {
  const { mount, request } = fixture(), initial = deferred(), write = deferred();
  request.mockReturnValueOnce(initial.promise).mockReturnValueOnce(write.promise).mockResolvedValueOnce(state(false, false));
  mount();
  expect(screen.queryByText('Cargando preferencia…')).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
  await act(() => initial.resolve(state(false)));
  const control = await toggle();
  expect(control).toHaveAccessibleDescription(/También podrás coincidir/);
  expect(control).not.toBeChecked();
  fireEvent.click(control);
  expect(control).toBeDisabled();
  fireEvent.click(control);
  expect(request.mock.calls).toEqual([[path, expect.any(AbortSignal)], [path, expect.any(AbortSignal), 'PUT', { preferVerifiedPhone: true }]]);
  await act(() => write.resolve(state(true, false)));
  expect(control).toBeChecked();
  expect(control).toHaveAccessibleDescription(/actualmente no se aplica/);
  fireEvent.click(control);
  await waitFor(() => expect(screen.queryByRole('switch')).toBeNull());
  expect(request.mock.calls[2]).toEqual([path, expect.any(AbortSignal), 'PUT', { preferVerifiedPhone: false }]);
});

it.each([new ApiError('backend', 409), new ApiError('network')])('recovers from a failed write (%s)', async failure => {
  const { mount, request } = fixture();
  request.mockResolvedValueOnce(state(false)).mockRejectedValueOnce(failure).mockResolvedValue(state(true));
  mount();
  const control = await toggle();
  fireEvent.click(control);
  await waitFor(() => expect(control).toBeEnabled());
  if (failure.status) {
    expect(control).not.toBeChecked();
    expect(screen.getByText(/No pudimos guardar/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
  } else {
    expect(control).toBeChecked();
    expect(request.mock.calls[2]).toEqual([path, expect.any(AbortSignal)]);
  }
});

it('keeps focus on resume, supersedes a delayed read and ignores a retired write on re-entry', async () => {
  const { mount, request } = fixture(), read = deferred(), write = deferred();
  request.mockResolvedValueOnce(state(true)).mockReturnValueOnce(read.promise).mockResolvedValueOnce(state(false))
    .mockReturnValueOnce(write.promise).mockResolvedValueOnce(state(false));
  const first = mount(), control = await toggle();
  control.focus();
  fireEvent(document, new Event('visibilitychange'));
  expect(control).toHaveFocus();
  fireEvent.click(control);
  await waitFor(() => expect(control).not.toBeChecked());
  await act(() => read.resolve(state(true)));
  expect(control).not.toBeChecked();
  fireEvent.click(control);
  first.unmount();
  mount();
  const next = await toggle();
  await act(() => write.resolve(state(true)));
  expect(next).not.toBeChecked();
  expect(request).toHaveBeenCalledTimes(5);
});

it('hides an absent endpoint and unavailable opt-in', async () => {
  const { request, mount } = fixture();
  request.mockRejectedValueOnce(new ApiError('invalid', 404)).mockResolvedValueOnce(state(false, false));
  const first = mount();
  await waitFor(() => expect(first.container).toBeEmptyDOMElement());
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(first.container).toBeEmptyDOMElement();
});

it('retains usable data after transient resume failure and fails closed on invalid data', async () => {
  const { request, mount } = fixture();
  request.mockResolvedValueOnce(state(true)).mockRejectedValueOnce(new ApiError('network')).mockResolvedValueOnce({});
  mount();
  const control = await toggle();
  fireEvent(document, new Event('visibilitychange'));
  fireEvent.click(await screen.findByRole('button', { name: 'Consultar preferencia' }));
  await waitFor(() => expect(control).not.toBeInTheDocument());
  expect(screen.getByRole('button')).toBeEnabled();
});

it('blocks further writes after lost acknowledgement and failed recovery until manual GET succeeds', async () => {
  const { request, mount } = fixture();
  request.mockResolvedValueOnce(state(true)).mockRejectedValueOnce(new ApiError('network'))
    .mockRejectedValueOnce(new ApiError('network')).mockResolvedValueOnce(state(false));
  mount();
  fireEvent.click(await toggle());
  const retry = await screen.findByRole('button', { name: 'Consultar preferencia' });
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.click(retry);
  expect(await toggle()).not.toBeChecked();
  expect(request.mock.calls.map(([, , method]) => method ?? 'GET')).toEqual(['GET', 'PUT', 'GET', 'GET']);
});

it.each(['read', 'write'])('discards a late %s across account and session replacement', async operation => {
  const old = controllerFixture(), next = controllerFixture(), pending = deferred();
  const oldRequest = vi.spyOn(old, 'request');
  if (operation === 'write') oldRequest.mockResolvedValueOnce(state(false));
  oldRequest.mockReturnValueOnce(pending.promise);
  vi.spyOn(next, 'sessionGeneration', 'get').mockReturnValue(2);
  next.snapshot = { ...next.snapshot, account: { id: 'replacement', status: 'ACTIVE' } };
  vi.spyOn(next, 'request').mockResolvedValue(state(false));
  const surface = (controller: typeof old) => <SearchPreference key={JSON.stringify([controller.snapshot.account?.id, controller.sessionGeneration])} controller={controller}/>;
  const view = render(surface(old));
  if (operation === 'write') fireEvent.click(await toggle());
  view.rerender(surface(next));
  const control = await toggle();
  await act(() => pending.resolve(state(true)));
  expect(control).not.toBeChecked();
  expect(oldRequest.mock.calls.at(-1)?.[1].aborted).toBe(true);
});
