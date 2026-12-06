import type { ContactStatus } from './contracts';

/**
 * Last authoritatively confirmed Home invitation visibility per account, in memory only. It lets a
 * remounted invitation render its confirmed state immediately while it revalidates silently. It holds
 * one boolean per account and is never persisted.
 */
const confirmed = new Map<string, boolean>();
export const invitationOffered = (status: ContactStatus) => status.importAvailable && status.acceptedConsentVersion === null;
export function recordInvitation(account: string | undefined, offered: boolean | null) {
  if (!account) return;
  if (offered === null) confirmed.delete(account); else confirmed.set(account, offered);
}
export const confirmedInvitation = (account: string | undefined) => !!account && confirmed.get(account) === true;
