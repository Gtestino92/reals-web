import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import Contacts from './Contacts';
import { ApiClient, ApiError } from '../auth/api';
import { controllerFixture } from '../chat/fixtures';
import { additionResult, contactStatus, importResult, ownerPath } from './contracts';
import { ContactInvitation } from './ContactInvitation';
import { providers, type ContactRow } from './providers';

const initial = { mutationRevision: crypto.randomUUID(), requiredConsentVersion: 3, acceptedConsentVersion: null,
  acceptedAt: null, state: 'NOT_CONFIGURED', syncedAt: null, importAvailable: true };
const accepted = { ...initial, acceptedAt: new Date().toISOString(), acceptedConsentVersion: 3, mutationRevision: crypto.randomUUID() };
const synced = { ...accepted, syncedAt: accepted.acceptedAt, state: 'SYNCED' };
const rows = [{ name: 'Ejemplo', number: '+12025550100' }, { name: 'Ejemplo', number: '+12025550101' }];
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
it('sends the captured revision on protected PUTs and no contact header on other requests', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
  const api = new ApiClient(fetcher);
  for (const [path, method] of [[ownerPath + '/consent', 'PUT'], [ownerPath + '/selection/additions', 'PUT'], [ownerPath + '/selection/additions?extra', 'PUT'], [ownerPath + '/selection/additions', 'POST'], [ownerPath + '/selection', 'DELETE'], ['/me', 'PUT']] as const) {
    await api.request(path, new AbortController().signal, undefined, method, undefined, undefined, true, undefined, undefined, initial.mutationRevision);
  }
  expect(fetcher.mock.calls.map(([, options]) => new Headers(options?.headers).get('X-Contact-Revision'))).toEqual([initial.mutationRevision, initial.mutationRevision, null, null, null, null]);
});
it.each([{ mutationRevision: 'unknown' }, { syncedAt: 32 }, { acceptedAt: 'invalid' }, { state: 'OTHER' }, { importAvailable: null }])('rejects invalid owner data %o', patch => {
  expect(() => contactStatus({ ...initial, ...patch })).toThrow();
});
it('accepts omitted nullable status fields', () => {
  expect(contactStatus({ mutationRevision: initial.mutationRevision, requiredConsentVersion: 1, state: 'NOT_CONFIGURED', importAvailable: false }).acceptedAt).toBeNull();
});
it.each([
  [synced, -1], [synced, 1.5], [synced, Number.MAX_SAFE_INTEGER + 1], [synced, null], [synced, '6'],
  [initial, 1], [initial, null], [{ ...synced, state: 'RESYNC_REQUIRED' }, 0],
] as const)('rejects counts incompatible with owner status', (status, totalDistinctCount) => {
  expect(() => contactStatus({ ...status, totalDistinctCount })).toThrow();
});

it('validates both mutation totals against the nested owner snapshot when supplied', () => {
  const result = { status: { ...synced, totalDistinctCount: 5 }, submittedCount: 2 };
  expect(() => importResult({ ...result, distinctCount: 2 }, 2)).toThrow();
  expect(() => additionResult({ ...result, addedDistinctCount: 1, totalDistinctCount: 4 }, 2)).toThrow();
  expect(contactStatus(initial).totalDistinctCount).toBeUndefined();
  expect(contactStatus({ ...initial, totalDistinctCount: 0 }).totalDistinctCount).toBe(0);
});

it('installs the current total on entry, foreground reconciliation and remount', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue({ ...synced, importAvailable: false, totalDistinctCount: 0 });
  const mount = () => render(<Contacts controller={controller} onBack={vi.fn()} sources={{}}/>);
  const view = mount();
  const count = await screen.findByText('0 teléfonos');
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent(window, new Event('pageshow'));
  expect(count).toBeVisible();
  await act(async () => finish({ ...synced, mutationRevision: crypto.randomUUID(), totalDistinctCount: 6 }));
  expect(screen.getByText('6 teléfonos')).toBe(count);
  request.mockResolvedValueOnce({ ...synced, state: 'RESYNC_REQUIRED', totalDistinctCount: null });
  await act(async () => window.dispatchEvent(new Event('pageshow')));
  expect(count).not.toBeInTheDocument();
  view.unmount();
  request.mockResolvedValueOnce({ ...synced, totalDistinctCount: 8 });
  mount();
  expect(await screen.findByText('8 teléfonos')).toBeVisible();
  request.mockResolvedValueOnce(synced);
  await act(async () => window.dispatchEvent(new Event('pageshow')));
  expect(screen.queryByText(/^\d+ teléfonos?$/)).toBeNull();
  expect(request.mock.calls.map(c => c[0])).toEqual(Array(5).fill(ownerPath));
});
it.each(['Borrar contactos', 'Deshabilitar'])('removes the synchronized total after %s', async confirm => {
  const controller = controllerFixture(), back = vi.fn();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce({ ...synced, totalDistinctCount: 6 })
    .mockResolvedValueOnce(undefined).mockResolvedValue({ ...(confirm === 'Deshabilitar' ? initial : accepted), totalDistinctCount: 0 });
  render(<Contacts controller={controller} onBack={back} sources={{}}/>);
  expect(await screen.findByText('6 teléfonos')).toBeVisible();
  await click(confirm === 'Deshabilitar' ? 'Deshabilitar contactos en común' : 'Borrar contactos compartidos');
  await click(confirm);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(screen.queryByText(/^\d+ teléfonos?$/)).toBeNull();
  expect(back).toHaveBeenCalledTimes(confirm === 'Deshabilitar' ? 1 : 0);
});

it('replaces the displayed total with the confirmed replacement size', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValueOnce({ ...synced, totalDistinctCount: 6 }).mockResolvedValueOnce({
    status: { ...synced, mutationRevision: crypto.randomUUID(), totalDistinctCount: 2 }, submittedCount: 2, distinctCount: 2,
  });
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Reemplazar selección');
  await screen.findByRole('checkbox', { name: /Deseleccionar todos/ });
  await click('Reemplazar selección');
  expect(await screen.findByText('2 teléfonos')).toBeVisible();
  expect(screen.queryByText('6 teléfonos')).toBeNull();
});
it('accepts confirmed empty selection and validates counts', () => {
  expect(importResult({ status: synced, submittedCount: 0, distinctCount: 0 }, 0).distinctCount).toBe(0);
  expect(() => importResult({ status: synced, submittedCount: 1, distinctCount: 2 }, 1)).toThrow();
});
it('requires separate consent and selection, advances the revision and submits only selected numbers', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockResolvedValueOnce(accepted)
    .mockResolvedValueOnce({ status: { ...synced, totalDistinctCount: 1 }, submittedCount: 1, distinctCount: 1 });
  const pick = vi.fn(async () => rows);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => pick }}/>);
  await click('Acepto participar');
  expect(request.mock.calls[1]?.slice(2)).toEqual(['PUT', { version: 3 }, undefined, initial.mutationRevision]);
  expect(pick).not.toHaveBeenCalled();
  await click('Elegir del dispositivo');
  fireEvent.click((await screen.findAllByRole('checkbox'))[2]!);
  await click('Importar contactos');
  expect(await screen.findByText('Sincronizaste 1 teléfono.')).toBeVisible();
  expect(screen.getByText('1 teléfono')).toBeVisible();
  expect(request.mock.calls[2]?.slice(2)).toEqual(['PUT', { numbers: [rows[0]!.number] }, undefined, accepted.mutationRevision]);
  expect(JSON.stringify(localStorage)).not.toContain(rows[0]!.number);
});
it.each(['CONTACT_MUTATION_STALE', 'CONTACT_REVISION_REQUIRED', 'CONTACT_REPLACEMENT_LIMIT', 'INVALID_CONTACT_SELECTION', 'CONTACT_BODY_LIMIT', 'CONTACT_CONSENT_REQUIRED', 'CONTACT_IMPORT_DISABLED', 'LEGAL_ACTION_REQUIRED', 'network'])('retires failed writes and reconciles without replay (%s)', async code => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(accepted)
    .mockRejectedValueOnce(new ApiError(code === 'network' ? 'network' : 'backend', 409, code)).mockResolvedValue(synced);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Elegir del dispositivo'); await click('Importar contactos');
  expect(await screen.findByRole('heading', { name: 'Contactos sincronizados' })).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(request.mock.calls.map(c => c[2] ?? 'GET')).toEqual(['GET', 'PUT', 'GET']);
});
it('reconciles a selection rejected by Fetch redirect policy without replay', async () => {
  const controller = controllerFixture();
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(accepted))
    .mockRejectedValueOnce(new TypeError('Redirect rejected')).mockResolvedValue(Response.json(accepted));
  const api = new ApiClient(fetcher);
  vi.spyOn(controller, 'request').mockImplementation((path, signal, method, body, access, revision) =>
    api.request(path, signal, undefined, method, body, undefined, true, undefined, access, revision));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Elegir del dispositivo'); await click('Importar contactos');
  await screen.findByText(/No pudimos confirmar el resultado/);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method, init?.redirect])).toEqual([
    ['/api' + ownerPath, 'GET', 'error'],
    ['/api' + ownerPath + '/selection', 'PUT', 'error'],
    ['/api' + ownerPath, 'GET', 'error'],
  ]);
});
it('discards stale consent and requires a fresh decision', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockRejectedValueOnce(new ApiError('backend', 409, 'CONTACT_MUTATION_STALE')).mockResolvedValue(initial);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Acepto participar');
  expect(await screen.findByText(/El estado de tus contactos cambió/)).toBeVisible();
  expect(request).toHaveBeenCalledTimes(3);
});
it.each([['Borrar contactos compartidos', 'selection'], ['Deshabilitar contactos en común', 'consent']])('allows unconditional %s with imports disabled', async (button, path) => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce({ ...synced, state: 'RESYNC_REQUIRED', importAvailable: false }).mockResolvedValueOnce(undefined).mockResolvedValue(initial);
  const onBack = vi.fn();
  render(<Contacts controller={controller} onBack={onBack} sources={{}}/>);
  expect(await screen.findByText('Necesitás volver a sincronizar')).toBeVisible();
  await click(button);
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  await click('Cancelar');
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: button })).toHaveFocus();
  await click(button);
  await click(path === 'selection' ? 'Borrar contactos' : 'Deshabilitar');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(onBack).toHaveBeenCalledTimes(path === 'consent' ? 1 : 0);
  expect(request.mock.calls[1]?.[0]).toBe(ownerPath + '/' + path);
  expect(request.mock.calls[1]?.slice(2)).toEqual(['DELETE', undefined, undefined, undefined]);
});
it.each(['cancel', 'pagehide', 'session', 'unmount'])('ignores late picker after %s', async reason => {
  const controller = controllerFixture(), lease = new AbortController();
  vi.spyOn(controller, 'sessionSignal', 'get').mockReturnValue(lease.signal);
  vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  let resolve!: (rows: ContactRow[]) => void;
  const pending = new Promise<ContactRow[]>(done => { resolve = done; });
  const view = render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => () => pending }}/>);
  await click('Elegir del dispositivo');
  if (reason === 'cancel') await click('Volver a Cuenta');
  if (reason === 'unmount') view.unmount();
  if (reason === 'pagehide') fireEvent(window, new Event('pagehide'));
  if (reason === 'session') act(() => lease.abort());
  await act(async () => resolve(rows));
  expect(screen.queryByRole('checkbox')).toBeNull();
});



it('preserves review on compatible resume and discards it on an external revision', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Elegir del dispositivo');
  const box = (await screen.findAllByRole('checkbox'))[0]!;
  fireEvent.click(box);
  await act(async () => { window.dispatchEvent(new Event('pageshow')); });
  expect(screen.getAllByRole('checkbox')[0]).toBe(box);
  expect(box).not.toBeChecked();
  request.mockRejectedValueOnce(new ApiError('network'));
  await act(async () => { window.dispatchEvent(new Event('pageshow')); });
  expect(screen.getByRole('button', { name: 'Importar contactos' })).toBeDisabled();
  expect(screen.getAllByRole('checkbox')[0]).toBe(box);
  request.mockResolvedValue({ ...accepted, mutationRevision: crypto.randomUUID() });
  await click('Reintentar');
  await screen.findByText(/El estado de tus contactos cambió/);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(request.mock.calls.every(call => call[2] === undefined)).toBe(true);
});
it('describes import and privacy operations without changing their actions', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(synced);
  const picker = vi.fn(async () => rows);

  render(<Contacts controller={controller} onBack={vi.fn()}
    sources={{ google: async () => picker }}/>);

  const add = await screen.findByRole('button', { name: 'Agregar contactos' });
  expect(add).toHaveAccessibleDescription('Conservá los contactos sincronizados y agregá otros.');
  expect(screen.getByRole('button', { name: 'Reemplazar selección' }))
    .toHaveAccessibleDescription('Se quitarán los teléfonos que no incluyas en la nueva selección.');
  expect(screen.getByRole('button', { name: 'Borrar contactos compartidos' }))
    .toHaveAccessibleDescription('Elimina la selección, pero conserva tu consentimiento.');
  expect(screen.getByRole('button', { name: 'Deshabilitar contactos en común' }))
    .toHaveAccessibleDescription('Elimina la selección y retira tu consentimiento.');

  fireEvent.click(add);
  expect(screen.getByRole('heading', { name: 'Origen de los contactos' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Importar desde Google (elegir cuenta)' }))
    .toHaveAccessibleDescription(/cuenta de Google/);

  await click('Volver a elegir operación');
  expect(screen.getByRole('button', { name: 'Agregar contactos' })).toBeEnabled();
  expect(picker).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});

it('preloads Google without opening OAuth or blocking mode selection', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(synced);

  const select = vi.fn(async () => rows);
  let finish!: (value: typeof select) => void;
  const prepare = vi.fn(() => new Promise<typeof select>(resolve => {
    finish = resolve;
  }));

  render(<Contacts controller={controller} onBack={vi.fn()}
    sources={{ google: prepare }}/>);

  await waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
  expect(select).not.toHaveBeenCalled();

  await click('Agregar contactos');

  const button = screen.getByRole('button', {
    name: 'Importar desde Google (elegir cuenta)',
  });

  expect(button).toBeDisabled();
  expect(screen.getByRole('button', {
    name: 'Volver a elegir operación',
  })).toBeEnabled();

  await act(async () => finish(select));

  expect(button).toBeEnabled();
  expect(select).not.toHaveBeenCalled();

  fireEvent.click(button);
  await screen.findAllByRole('checkbox');

  expect(select).toHaveBeenCalledTimes(1);
});

it('recovers failed Google preparation without opening OAuth automatically', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(synced);

  const select = vi.fn(async () => rows);
  const prepare = vi.fn<() => Promise<typeof select>>()
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce(select);

  render(<Contacts controller={controller} onBack={vi.fn()}
    sources={{ google: prepare }}/>);

  await click('Agregar contactos');
  await click('Reintentar conexión con Google');

  await waitFor(() => expect(screen.getByRole('button', {
    name: 'Importar desde Google (elegir cuenta)',
  })).toBeEnabled());

  expect(prepare).toHaveBeenCalledTimes(2);
  expect(select).not.toHaveBeenCalled();

  await click('Importar desde Google (elegir cuenta)');
  await screen.findAllByRole('checkbox');
  expect(select).toHaveBeenCalledTimes(1);
});

it('preselects Google numbers and prevents an empty update', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(synced);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ google: async () => async () => rows }}/>);
  await click('Agregar contactos');
  await waitFor(() => expect(screen.getByRole('button', {
    name: 'Importar desde Google (elegir cuenta)',
  })).toBeEnabled());
  await click('Importar desde Google (elegir cuenta)');
  expect((await screen.findAllByRole('checkbox'))[0]).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: /Deseleccionar todos/ }));
  expect(screen.getByRole('button', { name: 'Agregar contactos' })).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  [false, {}, 'Las importaciones están pausadas por el momento.'],
  [true, {}, 'Por ahora no hay fuentes de contactos habilitadas.'],
  [true, { picker: async (): Promise<null> => null }, 'Este navegador no ofrece el selector de contactos del dispositivo.'],
  [true, { picker: async (): Promise<never> => { throw Error(); } }, 'No pudimos comprobar el selector. Volvé a entrar en Contactos para reintentar.'],
] as const)('explains availability when imports=%s and sources=%o', async (importAvailable, sources, message) => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue({ ...synced, importAvailable });
  render(<Contacts controller={controller} onBack={vi.fn()} sources={sources}/>);
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Deshabilitar contactos en común' })).toBeEnabled();
});

it('uses the same loading presentation through discovery, then keeps consent progress on the action', async () => {
  const controller = controllerFixture();
  let finishRead!: (value: unknown) => void, finishWrite!: (value: unknown) => void;
  let ready!: () => void;
  const request = vi.spyOn(controller, 'request')
    .mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishWrite = resolve; }));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => {
    await new Promise<void>(resolve => { ready = resolve; }); return async () => rows;
  } }}/>);
  const skeleton = screen.getByRole('status', { name: 'Cargando contactos' });
  await act(async () => finishRead(initial));
  expect(skeleton).toBeVisible();
  await act(async () => ready());
  const button = screen.getByRole('button', { name: 'Acepto participar' });
  fireEvent.click(button); fireEvent.click(button);
  expect(button).toHaveAttribute('aria-busy', 'true'); expect(button).toBeDisabled();
  expect(screen.queryByText('Actualizando…')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => finishWrite(accepted));
  expect(await screen.findByRole('button', { name: 'Elegir del dispositivo' })).toBeEnabled();
});
it('recovers an initial status failure and keeps a synced set through empty and rejected picks', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockRejectedValueOnce(new Error()).mockResolvedValue(synced);
  const source = vi.fn().mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError')).mockResolvedValueOnce([]);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => source }}/>);
  await click('Reintentar'); await click('Agregar contactos');
  await screen.findByText(/no permitió/); await click('Agregar contactos');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Agregar contactos' })).toBeEnabled());
  expect(screen.queryByText(/No se eligieron teléfonos/)).toBeNull();
  expect(screen.getByRole('heading', { name: 'Contactos sincronizados' })).toBeVisible();
  expect(request.mock.calls.every(call => call[2] === undefined)).toBe(true);
});

it('keeps privacy controls available during slow capability discovery and shows withdrawal progress in place', async () => {
  const controller = controllerFixture();
  let finish!: (value: unknown) => void;
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(initial);
  const onBack = vi.fn();
  render(<Contacts controller={controller} onBack={onBack} sources={{ picker: () => new Promise(() => {}) }}/>);
  const button = await screen.findByRole('button', { name: 'Deshabilitar contactos en común' });
  expect(screen.getByRole('status', { name: 'Cargando contactos' })).toBeVisible();
  fireEvent.click(button);
  await click('Deshabilitar');
  expect(onBack).not.toHaveBeenCalled();
  expect(button).toHaveAttribute('aria-busy', 'true');
  expect(button).toBeDisabled();
  await act(async () => finish(undefined));
  expect(request.mock.calls[1]?.slice(2)).toEqual(['DELETE', undefined, undefined, undefined]);
});
it('keeps the management shell with local progress, never the deleted data, during post-delete reconciliation', async () => {
  const controller = controllerFixture();
  let finish!: (value: unknown) => void;
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce({ ...synced, totalDistinctCount: 4 }).mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  expect(await screen.findByText('4 teléfonos')).toBeVisible();
  await click('Borrar contactos compartidos');
  await click('Borrar contactos');
  // No initial-load skeleton; the confirmed count and the deleted selection's actions are withdrawn.
  expect(await screen.findByRole('heading', { name: 'Actualizando tus contactos' })).toBeVisible();
  expect(screen.getByText('Confirmando el estado actualizado…')).toBeVisible();
  expect(screen.queryByRole('status', { name: 'Cargando contactos' })).toBeNull();
  expect(screen.queryByText('4 teléfonos')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Contactos sincronizados' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Agregar contactos|Reemplazar selección|Borrar contactos compartidos/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Deshabilitar contactos en común' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /Consultar estado|Reintentar/ })).toBeNull();
  // The outcome stays beside the privacy actions that caused it.
  const outcome = screen.getByText('Borraste los contactos compartidos. Tu consentimiento sigue vigente.');
  expect(outcome.closest('.contact-privacy')).not.toBeNull();
  // The removed delete button hands focus to the region holding the outcome.
  expect(screen.getByRole('heading', { name: 'Privacidad' })).toHaveFocus();
  await act(async () => finish(accepted));
  expect(screen.getByRole('heading', { name: 'Todavía no importaste contactos' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Deshabilitar contactos en común' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Elegir del dispositivo' })).toBeEnabled();
  expect(outcome).toBeVisible();
  expect(request.mock.calls.map(c => c[2])).toEqual([undefined, 'DELETE', undefined]);
});

it('keeps the withdrawn shell and offers a retry when post-delete reconciliation fails', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced).mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new ApiError('network', 0, 'NETWORK')).mockResolvedValue(accepted);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Borrar contactos compartidos');
  await click('Borrar contactos');
  expect(await screen.findByText('No pudimos consultar el estado. Reintentá la consulta.')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Actualizando tus contactos' })).toBeVisible();
  expect(screen.queryByText('Confirmando el estado actualizado…')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Contactos sincronizados' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Deshabilitar contactos en común' })).toBeDisabled();
  await click('Reintentar');
  expect(await screen.findByRole('heading', { name: 'Todavía no importaste contactos' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(1);
});

it('places a failed delete beside the privacy actions and keeps the confirmed selection', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced)
    .mockRejectedValueOnce(new ApiError('backend', 409, 'CONTACT_MUTATION_STALE')).mockResolvedValue(synced);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Borrar contactos compartidos');
  await click('Borrar contactos');
  const outcome = await screen.findByText(/El estado de tus contactos cambió/);
  expect(outcome.closest('.contact-privacy')).not.toBeNull();
  expect(screen.getAllByText(/El estado de tus contactos cambió/)).toHaveLength(1);
  expect(await screen.findByRole('button', { name: 'Borrar contactos compartidos' })).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Contactos sincronizados' })).toBeVisible();
  expect(request.mock.calls.filter(c => c[2] === 'DELETE')).toHaveLength(1);
});

it('keeps the confirmation button and its label while the selection write settles', async () => {
  const controller = controllerFixture();
  let finish!: (value: unknown) => void;
  vi.spyOn(controller, 'request').mockResolvedValueOnce(accepted)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Elegir del dispositivo');
  const button = await screen.findByRole('button', { name: 'Importar contactos' });
  button.focus();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-busy', 'true'); expect(button).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancelar selección' })).toBeDisabled();
  await act(async () => finish({ status: synced, submittedCount: 2, distinctCount: 2 }));
  expect(await screen.findByText('Sincronizaste 2 teléfonos.')).toBeVisible();
  // The review unmounted with its focused button; focus returns to the Contacts heading above the outcome.
  expect(screen.getByRole('heading', { name: 'Contactos' })).toHaveFocus();
});

it.each(['empty', 'cancel', 'success', 'revision'])('preserves the native launch surface during resume and handles %s settlement', async outcome => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockResolvedValue(accepted);
  let finish!: (rows: ContactRow[]) => void, fail!: (error: Error) => void;
  const source = vi.fn(() => new Promise<ContactRow[]>((resolve, reject) => { finish = resolve; fail = reject; }));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => source }}/>);
  await click('Acepto participar');
  const notice = await screen.findByText(/Consentimiento registrado/);
  const trigger = screen.getByRole('button', { name: 'Elegir del dispositivo' });
  fireEvent.click(trigger);
  fireEvent.click(trigger);
  expect(source).toHaveBeenCalledOnce();
  expect(trigger).toBeDisabled();
  expect(notice).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();
  if (outcome === 'revision') request.mockResolvedValueOnce({ ...accepted, mutationRevision: crypto.randomUUID() });
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => {
    if (outcome === 'cancel') fail(new DOMException('', 'AbortError'));
    else finish(outcome === 'empty' ? [] : rows);
  });
  if (outcome === 'success') {
    expect(screen.getByText('Revisá tus contactos')).toBeVisible();
    expect(trigger).not.toBeInTheDocument();
  } else {
    expect(trigger).toBeEnabled();
    expect(screen.queryByRole('checkbox')).toBeNull();
    if (outcome === 'revision') expect(screen.getByText(/El estado de tus contactos cambió/)).toBeVisible();
    else expect(notice).toHaveTextContent('Consentimiento registrado');
  }
});

it.each([true, false])('settles the picker before the foreground read (same revision: %s)', async compatible => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(synced);
  let settlePicker!: (rows: ContactRow[]) => void;
  let settleRead!: (status: typeof synced) => void;
  const pick = () => new Promise<ContactRow[]>(resolve => { settlePicker = resolve; });
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => pick }}/>);
  await click('Agregar contactos');
  request.mockImplementationOnce(() => new Promise(resolve => { settleRead = resolve; }));
  fireEvent(document, new Event('visibilitychange'));
  await act(async () => settlePicker(rows));
  const review = screen.getByRole('heading', { name: 'Agregar contactos' });
  expect(review).toBeVisible();
  await act(async () => settleRead(compatible ? synced : { ...synced, mutationRevision: crypto.randomUUID() }));
  if (compatible) expect(screen.getByRole('heading', { name: 'Agregar contactos' })).toBe(review);
  else {
    expect(review).not.toBeInTheDocument();
    expect(screen.getByText(/El estado de tus contactos cambió/)).toBeVisible();
  }
});

it('stays in Contacts when the server cannot confirm withdrawal', async () => {
  const controller = controllerFixture(), onBack = vi.fn();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced)
    .mockRejectedValueOnce(new Error()).mockResolvedValue(synced);
  render(<Contacts controller={controller} onBack={onBack} sources={{}}/>);
  await click('Deshabilitar contactos en común');
  await click('Deshabilitar');
  expect(await screen.findByText(/No pudimos confirmar el resultado/)).toBeVisible();
  expect(request.mock.calls.filter(call => call[2] === 'DELETE')).toHaveLength(1);
  expect(onBack).not.toHaveBeenCalled();
});

it.each([
  { submittedCount: 3 }, { submittedCount: -1 }, { addedDistinctCount: -1 }, { addedDistinctCount: 1.5 },
  { addedDistinctCount: 3 }, { totalDistinctCount: 0 }, { totalDistinctCount: Number.MAX_SAFE_INTEGER + 1 },
  { status: accepted }, { status: { ...synced, requiredConsentVersion: 4 } },
])('rejects inconsistent addition results %o', patch => {
  expect(() => additionResult({ status: synced, submittedCount: 2, addedDistinctCount: 1, totalDistinctCount: 5, ...patch }, 2)).toThrow();
});

it.each([
  [0, 'Todos los contactos seleccionados ya estaban sincronizados.'],
  [1, 'Agregaste 1 teléfono. Tenés 83 sincronizados.'],
  [2, 'Agregaste 2 teléfonos. Tenés 83 sincronizados.'],
] as const)('uses authoritative counts for %i new numbers', async (addedDistinctCount, message) => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced).mockResolvedValue({
    status: { ...synced, totalDistinctCount: 83, mutationRevision: addedDistinctCount ? crypto.randomUUID() : synced.mutationRevision },
    submittedCount: 2, addedDistinctCount, totalDistinctCount: 83,
  });
  const source = vi.fn(async () => rows);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => source }}/>);
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar contactos' }));
  expect(source).toHaveBeenCalledOnce();
  await screen.findByRole('heading', { name: 'Agregar contactos' });
  await click('Agregar contactos');
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByText('83 teléfonos')).toBeVisible();
  expect(request.mock.calls[1]?.[0]).toBe(ownerPath + '/selection/additions');
  expect(request.mock.calls[1]?.slice(2)).toEqual(['PUT', { numbers: rows.map(r => r.number) }, undefined, synced.mutationRevision]);
});

it.each(['Agregar contactos', 'Reemplazar selección'])('retains %s in the provider chooser and review', async action => {
  const controller = controllerFixture(), picker = vi.fn(async () => rows);
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced).mockResolvedValue({
    status: synced, submittedCount: 2, distinctCount: 2, addedDistinctCount: 0, totalDistinctCount: 3,
  });
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => picker, google: async () => picker }}/>);
  await click(action);
  expect(await screen.findByRole('heading', { name: action })).toBeVisible();
  expect(picker).not.toHaveBeenCalled();
  await click('Elegir del dispositivo');
  await screen.findByRole('checkbox', { name: /Deseleccionar todos/ });
  await click(action);
  expect(request.mock.calls[1]?.[0]).toBe(ownerPath + (action === 'Agregar contactos' ? '/selection/additions' : '/selection'));
  expect(request.mock.calls[1]?.[5]).toBe(synced.mutationRevision);
});

it.each([
  ['CONTACT_SET_LIMIT', 'INVALID_CONTACT_SELECTION'] as const,
])('keeps the review and places a validation rejection beside its confirmation (%s)', async code => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced)
    .mockRejectedValueOnce(new ApiError('backend', code === 'CONTACT_SET_LIMIT' ? 413 : 400, code)).mockResolvedValue(synced);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Agregar contactos');
  const bulk = await screen.findByRole('checkbox', { name: /Deseleccionar todos/ });
  fireEvent.click(screen.getByRole('checkbox', { name: /\+12025550101/ }));
  await click('Agregar contactos');
  const error = await screen.findByRole('alert');
  expect(error).toHaveTextContent(code === 'CONTACT_SET_LIMIT' ? /superaría el total permitido/ : /Revisá el país/);
  // Same review, same mode (never REPLACE), same choices; the message sits right before the confirmation.
  expect(screen.getByRole('checkbox', { name: /Seleccionar todos/ })).toBe(bulk);
  expect(screen.getByRole('checkbox', { name: /\+12025550101/ })).not.toBeChecked();
  expect(error.nextElementSibling).toHaveTextContent('Agregar contactos');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Agregar contactos' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'Reemplazar selección' })).toBeNull();
  expect(request.mock.calls.map(c => c[0])).toEqual([ownerPath, ownerPath + '/selection/additions', ownerPath]);
  // A revision change found by the reconciliation read still retires the review.
  request.mockResolvedValue({ ...synced, mutationRevision: crypto.randomUUID() });
  await act(async () => window.dispatchEvent(new Event('pageshow')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.getByText(/El estado de tus contactos cambió/)).toBeVisible();
});

it('distinguishes an import with no valid numbers and an empty first pick', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  const source = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ name: 'Ejemplo', number: '12' }]);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ google: async () => source }}/>);
  await click('Importar desde Google (elegir cuenta)');
  expect(await screen.findByText('No se eligieron teléfonos.')).toBeVisible();
  await click('Importar desde Google (elegir cuenta)');
  expect(await screen.findByText(/Ninguno de estos teléfonos es válido para sincronizar/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Importar contactos' })).toBeDisabled();
});

it.each([
  ['CONTACT_REPLACEMENT_LIMIT', /adiciones y reemplazos/],
  ['CONTACT_FULL_REPLACEMENT_REQUIRED', /selección completa antes de agregar/], ['network', /No pudimos confirmar/],
] as const)('reconciles rejected additions without replay or automatic replacement (%s)', async (code, message) => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced)
    .mockRejectedValueOnce(new ApiError(code === 'network' ? 'network' : 'backend', 409, code))
    .mockResolvedValue(code === 'CONTACT_FULL_REPLACEMENT_REQUIRED' ? { ...synced, state: 'RESYNC_REQUIRED' } : synced);
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Agregar contactos');
  await screen.findByRole('checkbox', { name: /Deseleccionar todos/ });
  await click('Agregar contactos');
  expect(await screen.findByText(message)).toBeVisible();
  expect(await screen.findByRole('button', { name: 'Reemplazar selección' })).toBeEnabled();
  if (code === 'CONTACT_FULL_REPLACEMENT_REQUIRED') expect(screen.queryByRole('button', { name: 'Agregar contactos' })).toBeNull();
  expect(request.mock.calls.map(c => c[0])).toEqual([ownerPath, ownerPath + '/selection/additions', ownerPath]);
});

it.each([
  { requiredConsentVersion: 4, acceptedConsentVersion: 3 },
  { requiredConsentVersion: 4, acceptedConsentVersion: 4 },
  { state: 'RESYNC_REQUIRED' },
])('retires the additive choice on incompatible status even at the same revision %o', async patch => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(synced);
  let finish!: (rows: ContactRow[]) => void;
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => () => new Promise(resolve => { finish = resolve; }) }}/>);
  await click('Agregar contactos');
  request.mockResolvedValue({ ...synced, ...patch });
  await act(async () => window.dispatchEvent(new Event('pageshow')));
  await act(async () => finish(rows));
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(await screen.findByText(/El estado de tus contactos cambió/)).toBeVisible();
  expect(request.mock.calls.every(call => call[2] === undefined)).toBe(true);
});

it('locks an additive write and rejects its late result after session retirement', async () => {
  const controller = controllerFixture(), session = new AbortController();
  vi.spyOn(controller, 'sessionSignal', 'get').mockReturnValue(session.signal);
  let finish!: (result: unknown) => void;
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(synced)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ picker: async () => async () => rows }}/>);
  await click('Agregar contactos');
  await screen.findByRole('checkbox', { name: /Deseleccionar todos/ });
  const confirm = screen.getByRole('button', { name: 'Agregar contactos' });
  fireEvent.click(confirm); fireEvent.click(confirm);
  expect(confirm).toBeDisabled();
  expect(confirm).toHaveAttribute('aria-busy', 'true');
  act(() => session.abort());
  await act(async () => finish({ status: synced, submittedCount: 2, addedDistinctCount: 2, totalDistinctCount: 3 }));
  expect(screen.queryByText(/Agregaste/)).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});
const fileAction = 'Importar archivo de contactos (.vcf)';
const exampleFile = () => new File(['BEGIN:VCARD\nVERSION:3.0\nFN:Ejemplo\nTEL:+12025550100\nTEL:+12025550101\nEND:VCARD'], 'example.vcf');
const selectFile = () => fireEvent.change(screen.getByLabelText('Archivo de contactos'), { target: { files: [exampleFile()] } });
it.each(['ADD', 'REPLACE'])('requires consent and reviews a local file before %s', async mode => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockResolvedValueOnce(synced)
    .mockResolvedValue({ status: synced, submittedCount: 1, addedDistinctCount: 0, totalDistinctCount: 2, distinctCount: 1 });
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ vcard: true, picker: async () => new Promise(() => {}) }}/>);
  await screen.findByRole('button', { name: 'Acepto participar' });
  expect(screen.queryByLabelText('Archivo de contactos')).toBeNull();
  await click('Acepto participar');
  const action = mode === 'ADD' ? 'Agregar contactos' : 'Reemplazar selección';
  await click(action);
  await click(fileAction);
  selectFile();
  fireEvent.click(await screen.findByRole('checkbox', { name: /12025550101/ }));
  expect(request).toHaveBeenCalledTimes(2);
  await click(action);
  expect(request.mock.calls[2]?.slice(2)).toEqual(['PUT', { numbers: ['+12025550100'] }, undefined, synced.mutationRevision]);
  expect(request.mock.calls[2]?.[0]).toBe(ownerPath + (mode === 'ADD' ? '/selection/additions' : '/selection'));
});
it.each(['cancel', 'revision', 'account'])('retires an in-flight local file after %s', async reason => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  const sources = { vcard: true };
  const view = render(<Contacts controller={controller} sources={sources} onBack={vi.fn()}/>);
  await click(fileAction);
  // Delay completion past retirement, even if the underlying reader receives abort.
  let finish!: () => void;
  const start = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function (this: FileReader) {
    finish = () => {
      Object.defineProperty(this, 'result', { value: new TextEncoder().encode('BEGIN:VCARD\nVERSION:3.0\nTEL:+12025550100\nEND:VCARD').buffer });
      this.dispatchEvent(new Event('loadend'));
    };
  });
  try {
    selectFile();
    if (reason === 'cancel') await click('Cancelar');
    if (reason === 'revision') {
      request.mockResolvedValue({ ...accepted, mutationRevision: crypto.randomUUID() });
      await act(async () => window.dispatchEvent(new Event('pageshow')));
    }
    if (reason === 'account') {
      const other = controllerFixture();
      vi.spyOn(other, 'request').mockResolvedValue(initial);
      view.rerender(<Contacts controller={other} sources={sources} onBack={vi.fn()}/>);
    }
    await act(async () => finish());
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(request.mock.calls.every(call => call[0] === ownerPath)).toBe(true);
  } finally { start.mockRestore(); }
});
it('keeps both sources available and reopens the same file after cancellation', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(synced);
  render(<Contacts controller={controller} sources={{ vcard: true, picker: async () => async () => rows }} onBack={vi.fn()}/>);
  await click('Agregar contactos');
  expect(await screen.findByRole('button', { name: 'Elegir del dispositivo' })).toBeEnabled();
  const file = exampleFile();
  for (let i = 0; i < 2; i++) {
    await click(fileAction);
    fireEvent.change(screen.getByLabelText('Archivo de contactos'), { target: { files: [file] } });
    await click('Cancelar selección');
    await click('Agregar contactos');
  }
});
const fileHelp = '¿Cómo obtengo este archivo en iPhone?';
it('offers a collapsed vCard export guide behind an evident trigger without blocking the file import', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  render(<Contacts controller={controller} sources={{ vcard: true }} onBack={vi.fn()}/>);
  const action = await screen.findByRole('button', { name: fileAction });
  const trigger = screen.getByRole('button', { name: fileHelp });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).not.toHaveAttribute('aria-controls');
  expect(screen.queryByRole('list')).toBeNull();
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
  expect(panel).toBeVisible();
  expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
    'Abrí la app Contactos y tocá «Listas».',
    'Mantené presionada la lista que querés compartir y elegí «Exportar».',
    'Elegí solo los campos necesarios: nombre y teléfono.',
    'Guardá el archivo en Archivos.',
    'Volvé a Reals, tocá «Importar archivo de contactos (.vcf)» y elegí el archivo.',
  ]);
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('list')).toBeNull();
  // Escape closes an open guide and keeps focus on its trigger.
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getAllByRole('listitem')[0]!, { key: 'Escape' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveFocus();
  // The guide is presentation only: the import action and its description are unchanged and still open the review.
  expect(action).toBeEnabled();
  expect(action).toHaveAccessibleDescription('Usá un archivo vCard exportado desde iCloud o la agenda de tu dispositivo.');
  fireEvent.click(trigger);
  await click(fileAction);
  selectFile();
  expect(await screen.findByRole('checkbox', { name: /12025550101/ })).toBeVisible();
  expect(request.mock.calls.every(call => call[0] === ownerPath)).toBe(true);
});
it('separates each contact source into its own labelled group', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  render(<Contacts controller={controller} onBack={vi.fn()}
    sources={{ vcard: true, picker: async () => async () => rows, google: async () => async () => rows }}/>);
  const google = await screen.findByRole('button', { name: 'Importar desde Google (elegir cuenta)' });
  const file = screen.getByRole('group', { name: 'Desde un archivo (vCard)' });
  const googleGroup = screen.getByRole('group', { name: 'Desde Google Contactos' });
  expect(within(file).getByRole('button', { name: fileAction })).toBeEnabled();
  expect(within(file).getByRole('button', { name: fileHelp })).toBeEnabled();
  expect(within(file).queryByRole('button', { name: /Google/ })).toBeNull();
  expect(within(googleGroup).getByRole('button', { name: /Google/ })).toBe(google);
  expect(within(googleGroup).queryByRole('button', { name: fileHelp })).toBeNull();
  // The device picker probe settles asynchronously after the Google source renders.
  const device = await screen.findByRole('group', { name: 'Desde este dispositivo' });
  expect(within(device).getByRole('button', { name: 'Elegir del dispositivo' })).toBeEnabled();
});
it('shows no vCard export help when the local file source is disabled', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(accepted);
  render(<Contacts controller={controller} sources={{ picker: async () => async () => rows }} onBack={vi.fn()}/>);
  expect(await screen.findByRole('button', { name: 'Elegir del dispositivo' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: fileAction })).toBeNull();
  expect(screen.queryByText(fileHelp)).toBeNull();
});
it('offers the Home invitation when only local file import is configured', async () => {
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValue(initial);
  providers.vcard = true;
  try {
    render(<ContactInvitation controller={controller} open={vi.fn()}/>);
    expect(await screen.findByRole('button', { name: 'Importar mis contactos' })).toBeEnabled();
  } finally { delete providers.vcard; }
});
it('reports a duplicate-only file addition after importing from the device', async () => {
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(accepted)
    .mockResolvedValueOnce({ status: synced, submittedCount: 2, distinctCount: 2 })
    .mockResolvedValueOnce({ status: synced, submittedCount: 2, addedDistinctCount: 0, totalDistinctCount: 2 });
  render(<Contacts controller={controller} sources={{ vcard: true, picker: async () => async () => rows }} onBack={vi.fn()}/>);
  await click('Elegir del dispositivo');
  await click('Importar contactos');
  await click('Agregar contactos');
  selectFile();
  await screen.findByRole('checkbox', { name: /12025550101/ });
  await click('Agregar contactos');
  expect(await screen.findByText('Todos los contactos seleccionados ya estaban sincronizados.')).toBeVisible();
  expect(request.mock.calls[2]?.[3]).toEqual(request.mock.calls[1]?.[3]);
});
