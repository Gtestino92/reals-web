/** Identity of a mounted ReadySession: the account, profile and session generation it was created for. */
export interface ReadySessionIdentity { account: string | undefined; profile: string | undefined; generation: number; revision: number; key: string }

/**
 * ReadySession key for the current snapshot. Same-account initial profile creation (absent → assigned, same
 * generation) keeps the previous key: the setup owner already verified and installed the created profile in
 * place, so remounting would only repeat its reads behind a loading screen. Any other account, profile or
 * generation change returns a new key and retires every profile-scoped owner by remounting. The revision makes
 * every new key differ from the retained one, even when the identity returns to the values it was created with.
 */
export function readySessionIdentity(previous: ReadySessionIdentity | null, account: string | undefined, profile: string | undefined, generation: number): ReadySessionIdentity {
  const created = !!previous && previous.profile === undefined && profile !== undefined;
  const same = !!previous && previous.account === account && previous.generation === generation && (previous.profile === profile || created);
  if (same) return { account, profile, generation, revision: previous.revision, key: previous.key };
  const revision = (previous?.revision ?? 0) + 1;
  return { account, profile, generation, revision, key: JSON.stringify([account ?? null, profile ?? null, generation, revision]) };
}
