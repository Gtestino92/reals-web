import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Contacts from './Contacts';
import { ApiError } from '../auth/api';
import { controllerFixture } from '../chat/fixtures';
import { ContactInvitation } from './ContactInvitation';
import { recordInvitation } from './invitationVisibility';
import { providers } from './providers';

const initial = { mutationRevision: crypto.randomUUID(), requiredConsentVersion: 3, acceptedConsentVersion: null,
  acceptedAt: null, state: 'NOT_CONFIGURED', syncedAt: null, importAvailable: true };
const accepted = { ...initial, acceptedAt: new Date().toISOString(), acceptedConsentVersion: 3, mutationRevision: crypto.randomUUID() };
afterEach(() => { delete providers.vcard; recordInvitation('me', null); vi.restoreAllMocks(); });
const invitation = () => screen.queryByRole('button', { name: 'Importar mis contactos' });

it('renders a confirmed invitation immediately on remount and revalidates silently', async () => {
  providers.vcard = true;
  const controller = controllerFixture();
  let finish!: (value: unknown) => void;
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const first = render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(await screen.findByRole('button', { name: 'Importar mis contactos' })).toBeVisible();
  first.unmount();
  // Home return: the new instance shows the confirmed card before its own read settles.
  render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(invitation()).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => finish(accepted));
  expect(invitation()).toBeNull();
});

it('keeps a confirmed invitation through a transient failure and withdraws it on denied access', async () => {
  providers.vcard = true;
  const controller = controllerFixture();
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockRejectedValueOnce(new ApiError('network'))
    .mockRejectedValueOnce(new ApiError('authorization', 403));
  render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(await screen.findByRole('button', { name: 'Importar mis contactos' })).toBeVisible();
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(invitation()).toBeVisible();
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(invitation()).toBeNull());
  visible.mockRestore();
});

it('does not resurrect the invitation after consent is accepted in Contacts', async () => {
  providers.vcard = true;
  const controller = controllerFixture();
  vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockResolvedValueOnce(accepted).mockImplementation(() => new Promise(() => {}));
  const home = render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(await screen.findByRole('button', { name: 'Importar mis contactos' })).toBeVisible();
  home.unmount();
  const contacts = render(<Contacts controller={controller} onBack={vi.fn()} sources={{ vcard: true }}/>);
  expect(await screen.findByRole('heading', { name: 'Todavía no importaste contactos' })).toBeVisible();
  contacts.unmount();
  // Back on Home with the next read still pending: the recorded consent hides the card.
  render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(invitation()).toBeNull();
});

it('keeps confirmed Contacts content and locks actions while reconciling a failed write', async () => {
  const controller = controllerFixture();
  let finish!: (value: unknown) => void;
  vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockRejectedValueOnce(new ApiError('network'))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<Contacts controller={controller} onBack={vi.fn()} sources={{ vcard: true }}/>);
  fireEvent.click(await screen.findByRole('button', { name: 'Acepto participar' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Ahora no' })).toBeDisabled());
  // No full-surface skeleton: the confirmed card stays while the authoritative read is pending.
  expect(screen.getByRole('heading', { name: 'Compartí tus contactos' })).toBeVisible();
  expect(screen.queryByRole('status', { name: 'Cargando contactos' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Acepto participar' })).toBeDisabled();
  await act(async () => finish(initial));
  expect(screen.getByRole('button', { name: 'Acepto participar' })).toBeEnabled();
});

it.each([
  ['Descartar invitación', 'dismissed-account'],
  ['Importar mis contactos', 'importing-account'],
])('keeps the invitation hidden after "%s" even when Contacts later confirms it is offered', async (action, account) => {
  providers.vcard = true;
  const controller = controllerFixture();
  controller.snapshot = { ...controller.snapshot, account: { id: account, status: 'ACTIVE' } };
  const request = vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockResolvedValueOnce(initial).mockImplementation(() => new Promise(() => {}));
  try {
    const home = render(<ContactInvitation controller={controller} open={vi.fn()}/>);
    fireEvent.click(await screen.findByRole('button', { name: action }));
    expect(invitation()).toBeNull();
    home.unmount();
    // Contacts installs a status that would offer the invitation again.
    const contacts = render(<Contacts controller={controller} onBack={vi.fn()} sources={{ vcard: true }}/>);
    expect(await screen.findByRole('button', { name: 'Acepto participar' })).toBeVisible();
    contacts.unmount();
    render(<ContactInvitation controller={controller} open={vi.fn()}/>);
    expect(invitation()).toBeNull();
    // The dismissal also suppresses the revalidation read.
    expect(request).toHaveBeenCalledTimes(2);
  } finally { localStorage.removeItem('reals.contacts.invitation.' + account); recordInvitation(account, null); }
});

it('withdraws the confirmed invitation on definitive denial in Contacts, never on a transient failure', async () => {
  providers.vcard = true;
  const controller = controllerFixture();
  // Reads: Home, Contacts (transient), Home revalidation (pending), Contacts (denied), later reads pending.
  vi.spyOn(controller, 'request').mockResolvedValueOnce(initial).mockRejectedValueOnce(new ApiError('network'))
    .mockImplementationOnce(() => new Promise(() => {})).mockRejectedValueOnce(new ApiError('authorization', 403))
    .mockImplementation(() => new Promise(() => {}));
  const home = render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(await screen.findByRole('button', { name: 'Importar mis contactos' })).toBeVisible();
  home.unmount();
  const transient = render(<Contacts controller={controller} onBack={vi.fn()} sources={{ vcard: true }}/>);
  expect(await screen.findByText(/No pudimos consultar el estado/)).toBeVisible();
  transient.unmount();
  const kept = render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(invitation()).toBeVisible();
  kept.unmount();
  const denied = render(<Contacts controller={controller} onBack={vi.fn()} sources={{ vcard: true }}/>);
  await waitFor(() => expect(screen.getByText(/Tu cuenta no tiene acceso a Contactos/)).toBeVisible());
  denied.unmount();
  render(<ContactInvitation controller={controller} open={vi.fn()}/>);
  expect(invitation()).toBeNull();
});
