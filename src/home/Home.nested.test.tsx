import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Home } from './Home';
import { emptyHome, homeStatus } from './fixtures';
import { secondHarness } from '../chat/secondFixtures';

function harness(status: 'DRAFT' | 'ACTIVE') {
  const h = secondHarness(), home = { ...emptyHome(), profileStatus: status, pendingActions: [{ type: 'VISUAL_REVIEW', matchId: 'm', chatId: null }] }, base = h.request.getMockImplementation()!;
  const profile = () => ({ id: 'p', userId: h.controller.snapshot.account?.id, status, displayName: 'Usuario' });
  h.request.mockImplementation(async (...args) => {
    const path = args[0];
    if (path === '/me/home/snapshot') return { home: structuredClone(home), profile: profile(), statusBefore: homeStatus(), nextRefreshAt: null, reconciled: true };
    if (path === '/me/home') return structuredClone(home);
    if (path === '/me/home/status') return homeStatus();
    if (path === '/me/profile') return profile();
    return base(...args);
  });
  return h;
}

it('the nested setup Home lists interactions without duplicating setup status or offering an unusable search', async () => {
  const h = harness('DRAFT');
  render(<Home delegateProfileQuestions controller={h.controller}/>);
  expect(await screen.findByRole('button', { name: 'Ver Actividad' })).toBeVisible();
  expect(screen.queryByText('Tu perfil está en borrador')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Buscar chat' })).toBeNull();
});

it('an ordinary non-active Home keeps its status banner and disabled search', async () => {
  const h = harness('DRAFT');
  render(<Home controller={h.controller}/>);
  expect(await screen.findByText('Tu perfil está en borrador')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Buscar chat' })).toBeDisabled();
});
