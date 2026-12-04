import { ApiClient, ApiError, DeletedAccountError, object, parseProfile, parseUser } from './api';
import type { Identity } from './firebase';
import { legal } from '../onboarding/contracts';

export async function bootstrap(api: ApiClient, user: Identity, signal: AbortSignal, localVerification: boolean) {
  let raw: unknown;
  try { raw = await api.request('/me/bootstrap', signal, user); }
  catch (error) {
    if (!(error instanceof ApiError) || error.kind === 'invalid') throw error;
    const unprovisioned = (error.status === 403 && error.code === 'ACCESS_DENIED') ||
      (error.status === 404 && error.code === 'USER_NOT_FOUND');
    if (!unprovisioned) throw error;
    signal.throwIfAborted();
    parseUser(await api.request('/me/provision', signal, user, 'POST'));
    raw = await api.request('/me/bootstrap', signal, user);
  }
  if (!object(raw)) throw new ApiError('invalid');
  const account = parseUser(raw.account);
  if (account.status === 'DELETED') {
    if (raw.profile !== null || raw.legalStatus !== null || raw.currentDocuments !== null) throw new ApiError('invalid');
    throw new DeletedAccountError(account);
  }
  if (raw.profile !== null && (!object(raw.profile) || typeof raw.profile.countryCode !== 'string')) throw new ApiError('invalid');
  const profile = raw.profile === null ? null : parseProfile(raw.profile, account.id);
  const legalSample = legal(raw.legalStatus, raw.currentDocuments);
  signal.throwIfAborted();
  if (localVerification && !user.emailVerified) {
    await api.request('/me/local-dev/email-verification', signal, user, 'POST', undefined, 204);
    signal.throwIfAborted();
    await user.reload();
    signal.throwIfAborted();
    await user.getIdToken(true);
    signal.throwIfAborted();
    if (!user.emailVerified) throw new ApiError('backend', 0, 'LOCAL_VERIFICATION_FAILED');
  }
  return { account, profile, legalSample };
}
