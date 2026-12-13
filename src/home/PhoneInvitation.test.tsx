import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { controllerFixture } from '../chat/fixtures';
import { parseStatus } from '../phone/contracts';
import { recordPhoneBenefits } from '../phone/invitationBenefits';
import { PhoneInvitation } from './PhoneInvitation';

const status = { available:true, verified:false, supportedCountries:['AR'], recentAuthenticationRequired:false,
  recentAuthenticationMaxAgeSeconds:300, attemptTtlSeconds:600, publicBadgeEnabled:true };
const verified = { ...status, verified:true, provider:'FIREBASE', verifiedAt:'2026-01-01T00:00:00Z', countryCode:'AR', lastDigits:'12' };
const title = 'Verificá tu número';
function fixture(account: string) {
  const controller = controllerFixture();
  controller.snapshot.account = { id:account, status:'ACTIVE' };
  const request = vi.spyOn(controller, 'request').mockResolvedValue(status);
  const mount = () => render(<PhoneInvitation controller={controller} account={account} disabled={false} open={vi.fn()}/>);
  return { controller, request, mount };
}

it.each([true,false])('isolates explicit dismissal across remounts with storage available=%s', async available => {
  const owner = 'dismiss-' + available;
  const { mount, request } = fixture(owner);
  if (!available) vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('denied'); });
  try {
    const view = mount();
    fireEvent.click(await screen.findByRole('button', {name:'Ahora no'}));
    if (available) expect(localStorage.getItem('reals:phone-invitation:v1:' + owner)).toBe('dismissed');
    view.unmount();
    mount();
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(title)).toBeNull();
    fixture(owner + '-other').mount();
    expect(await screen.findByText(title)).toBeVisible();
  } finally { vi.restoreAllMocks(); }
});

it('skips the status read for a dismissal loaded from storage', async () => {
  localStorage.setItem('reals:phone-invitation:v1:restart', 'dismissed');
  const { request, mount } = fixture('restart');
  await act(async () => { mount(); });
  expect(request).not.toHaveBeenCalled();
});

it.each([verified, { ...status, available:false }, { ...status, publicBadgeEnabled:false }, {}])('withdraws an ineligible or malformed status', async raw => {
  const { request, mount } = fixture('absent');
  request.mockResolvedValue(raw);
  await act(async () => { mount(); });
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(title)).toBeNull();
});

it('coalesces pending reads and ignores a delayed response after identity replacement', async () => {
  const { request, mount, controller } = fixture('late');
  let resolve!: (value: unknown) => void;
  request.mockReturnValue(new Promise(done => { resolve = done; }));
  mount();
  fireEvent(document, new Event('visibilitychange'));
  expect(request).toHaveBeenCalledTimes(1);
  controller.snapshot.account = { id:'next', status:'ACTIVE' };
  await act(async () => resolve(status));
  expect(screen.queryByText(title)).toBeNull();
});

it('uses confirmed completion and removal, and advertises only enabled benefits', async () => {
  const { mount, request, controller } = fixture('changes');
  recordPhoneBenefits(controller, controller.sessionGeneration, parseStatus(verified));
  const completed = await act(async () => mount());
  expect(screen.queryByText(title)).toBeNull();
  completed.unmount();
  recordPhoneBenefits(controller, controller.sessionGeneration, parseStatus({ ...status, publicBadgeEnabled:false, activeMatchBonusMax:2, verifiedPhoneRankingBenefitAvailable:true }));
  mount();
  expect(await screen.findByText(/límite de confiabilidad.*priorizar/)).toBeVisible();
  expect(screen.queryByText(/distintivo/)).toBeNull();
  expect(request).not.toHaveBeenCalled();
  request.mockRejectedValueOnce(Error('unavailable'));
  await act(async () => fireEvent(document, new Event('visibilitychange')));
  expect(screen.queryByText(title)).toBeNull();
});

it('waits for a visible Home, skips polling and retires in-flight work when hidden', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  vi.useFakeTimers();
  try {
    const { mount, request } = fixture('visibility');
    request.mockReturnValue(new Promise(() => {}));
    await act(async () => { mount(); });
    expect(request).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(request).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(request.mock.calls[0]?.[1]?.aborted).toBe(true);
  } finally { visibility.mockRestore(); vi.useRealTimers(); }
});
