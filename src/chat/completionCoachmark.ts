// Account-scoped acknowledgement of the Second Chat mutual-completion coachmark.
// Stores only bounded chat identifiers: never content, partner data or signed URLs.
const prefix = 'reals.second-chat.completion-coachmark.v1.';
const limit = 32;
const maxIdLength = 200;
// Keeps an acknowledgement for this page lifetime when storage is unavailable.
const fallback = new Set<string>();

const key = (accountId: string) => prefix + encodeURIComponent(accountId);
const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= maxIdLength;

function read(accountId: string): string[] {
  try {
    const raw = window.localStorage.getItem(key(accountId));
    const stored: unknown = raw && raw.length <= limit * (maxIdLength + 8) ? JSON.parse(raw) : [];
    return Array.isArray(stored) ? stored.filter(validId).slice(-limit) : [];
  } catch { return []; }
}

export function completionCoachmarkAcknowledged(accountId: string, chatId: string | null | undefined) {
  if (!accountId || !validId(chatId)) return false;
  return fallback.has(JSON.stringify([accountId, chatId])) || read(accountId).includes(chatId);
}

export function acknowledgeCompletionCoachmark(accountId: string, chatId: string | null | undefined) {
  if (!accountId || !validId(chatId)) return;
  try {
    const next = [...read(accountId).filter(id => id !== chatId), chatId].slice(-limit);
    window.localStorage.setItem(key(accountId), JSON.stringify(next));
  } catch { fallback.add(JSON.stringify([accountId, chatId])); /* Applies for this page lifetime only. */ }
}
