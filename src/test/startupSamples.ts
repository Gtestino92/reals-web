export function bootstrapSample(account: unknown, profile: unknown, legalStatus: unknown = { requirementsSatisfied: true, documents: [] }, currentDocuments: unknown = { documents: [] }) {
  return { account, profile: profile && typeof profile === 'object' ? { countryCode: 'AR', ...profile } : profile, legalStatus, currentDocuments };
}

export function snapshotSample<T extends { nextRefreshAt: string | null }>(home: unknown, profile: unknown, statusBefore: T) {
  return { home, profile, statusBefore, nextRefreshAt: statusBefore.nextRefreshAt, reconciled: true };
}
