import { expect, it, vi } from 'vitest';
import { bootstrapSample } from '../test/startupSamples';
import { withEmptyLegalCatalog } from '../test/emptyLegalCatalog';
import { ApiClient } from './api';
import type { AuthService, Identity } from './firebase';
import { SessionController } from './session';

it('refuses primary reauthentication while a password change is pending, and allows it afterwards', async () => {
  let observer!: (user: Identity | null) => void;
  const user: Identity = { uid: 'f', emailVerified: true, reload: vi.fn(), getIdToken: vi.fn().mockResolvedValue('synthetic'), providerData: [{ providerId: 'password', uid: 'f', displayName: null, email: null, phoneNumber: null, photoURL: null }] };
  let finish!: () => void;
  const auth: AuthService = {
    observe: vi.fn(next => { observer = next; return () => {}; }), signIn: vi.fn(), signUp: vi.fn(), google: vi.fn(), verify: vi.fn(), signOut: vi.fn().mockResolvedValue(undefined),
    changePassword: vi.fn(() => new Promise<void>(resolve => { finish = resolve; })),
    reauthenticatePassword: vi.fn().mockResolvedValue(undefined), reauthenticateGoogle: vi.fn().mockResolvedValue(undefined),
  };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify(bootstrapSample({ id: 'u', status: 'ACTIVE' }, { id: 'p', userId: 'u', status: 'ACTIVE' }))));
  const controller = new SessionController(auth, new ApiClient(withEmptyLegalCatalog(fetcher)), false);
  const unsubscribe = controller.subscribe(() => {});
  observer(user);
  await vi.waitFor(() => expect(controller.snapshot.phase).toBe('ready'));
  const change = controller.changePassword('fixture-current', 'fixture-next');
  await expect(controller.reauthenticatePrimary({ method: 'password', password: 'fixture-secret' })).rejects.toThrow('Hay otra operación de la cuenta en curso.');
  await expect(controller.reauthenticatePrimary({ method: 'google' })).rejects.toThrow();
  expect(auth.reauthenticatePassword).not.toHaveBeenCalled(); expect(auth.reauthenticateGoogle).not.toHaveBeenCalled();
  finish(); await change;
  await controller.reauthenticatePrimary({ method: 'password', password: 'fixture-secret' });
  expect(auth.reauthenticatePassword).toHaveBeenCalledExactlyOnceWith(user, 'fixture-secret');
  unsubscribe();
});
