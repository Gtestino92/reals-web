export const diag = { queueWaitingCount: 1, queueTotalCount: 2, activeMatchLocks: 0, activeConnectionLocks: 0, oldestQueueEntryEnteredAt: null, oldestActiveLockCreatedAt: null };
export const photo = { photoId: 'photo', userId: 'target', displayName: 'Lucía', readUrl: 'https://example.invalid/photo', position: 1, photoVersion: 42, validationStatus: 'VALID', moderationStatus: 'NEEDS_REVIEW', isPersonPhoto: true, isFullBody: false, createdAt: '2026-01-01T00:00:00Z' };
// Synthetic SafetyReportAdminSummary mirroring the backend contract; never real report content.
export const summary = {
  id: 'report', source: 'USER', reason: 'CHILD_SAFETY_CONCERN', status: 'PENDING', priorityReview: true,
  reporter: { userId: 'reporter', status: 'ACTIVE', createdAt: '2025-12-01T10:00:00Z', deletedAt: null, emailMasked: null },
  reported: { userId: 'target', status: 'ACTIVE', createdAt: '2025-11-01T10:00:00Z', deletedAt: null, emailMasked: null },
  contextType: 'CHAT', contextId: 'chat', chatId: 'chat', matchId: 'match', connectionId: null,
  createdAt: '2026-01-02T15:30:00Z', reviewedAt: null, createdByAdminUserId: null, reviewedByUserId: null, penaltyId: null,
  reportedUserCounters: { pendingReportsTotal: 2, confirmedReportsTotal: 1, confirmedReportsLast30Days: 0 },
};
export const evidence = { id: 'evidence', safetyReportId: 'report', chatId: 'chat', matchId: 'match', connectionId: null, messageCount: 2, firstMessageAt: '2026-01-02T15:00:00Z', lastMessageAt: '2026-01-02T15:05:00Z', transcriptSha256: 'a'.repeat(64), capturedAt: '2026-01-02T15:30:00Z' };
export const textMessage = { id: 'message-text', senderUserId: 'target', sentAt: '2026-01-02T15:00:00Z', messageType: 'TEXT', content: 'Mensaje sintético', audio: null };
export const audioMessage = { id: 'message-audio', senderUserId: 'reporter', sentAt: '2026-01-02T15:05:00Z', messageType: 'AUDIO', content: null, audio: { url: 'https://example.invalid/evidence.m4a?signature=synthetic', durationMillis: 65000, contentType: 'audio/mp4', sizeBytes: 2048 } };
export const reportDetail = { report: summary, details: 'Descripción sintética', verdictNotes: null, evidence, messages: [textMessage, audioMessage], penalty: null };
export const appeal = { penaltyId: 'penalty', userId: 'target', penaltyReason: 'Original', appealStatement: 'Revisión', appealedAt: '2026-01-01', createdAt: '2026-01-01', sourceReportId: 'report' };
