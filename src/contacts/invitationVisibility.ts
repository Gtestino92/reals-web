import type { ContactStatus } from './contracts';

/**
 * Last authoritatively confirmed Home invitation visibility per account, in memory only. It lets a
 * remounted invitation render its confirmed state immediately while it revalidates silently. It holds
 * one boolean per account and is never persisted.
 */
const confirmed = new Map<string, boolean>();
/** Dismissals of this page lifetime, honored even when storage is unavailable. One flag per account. */
const dismissals = new Set<string>();
const storageKey = (account: string) => 'reals.contacts.invitation.' + account;
export const invitationOffered = (status: ContactStatus) => status.importAvailable && status.acceptedConsentVersion === null;
export function recordInvitation(account: string | undefined, offered: boolean | null) {
  if (!account) return;
  if (offered === null) confirmed.delete(account); else confirmed.set(account, offered);
}
/** A dismissal (or choosing to import) always takes precedence over any confirmed status. */
export function invitationDismissed(account: string | undefined) {
  if (!account) return false;
  if (dismissals.has(account)) return true;
  try { return !!localStorage.getItem(storageKey(account)); } catch { return false; }
}
export function dismissInvitation(account: string | undefined) {
  if (!account) return;
  dismissals.add(account); confirmed.set(account, false);
  try { localStorage.setItem(storageKey(account), 'dismissed'); } catch { /* This page lifetime still honors it. */ }
}
export const confirmedInvitation = (account: string | undefined) => !!account && !invitationDismissed(account) && confirmed.get(account) === true;
