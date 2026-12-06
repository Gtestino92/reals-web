// Account-scoped acknowledgement of the Second Chat mutual-completion coachmark.
// Stores only bounded chat identifiers: never content, partner data or signed URLs.
const prefix = 'reals.second-chat.completion-coachmark.v1.';
const limit = 32;
const maxIdLength = 200;
const accountLimit = 8;
// Keeps acknowledgements for this page lifetime when storage is unavailable. Bounded like the
// stored list: at most `limit` chats per account and `accountLimit` accounts (least recent dropped).
const fallback = new Map<string, string[]>();
function remember(accountId: string, chatId: string) {
  const next = [...(fallback.get(accountId) ?? []).filter(id => id !== chatId), chatId].slice(-limit);
  fallback.delete(accountId); fallback.set(accountId, next);
  while (fallback.size > accountLimit) { const oldest = fallback.keys().next().value; if (oldest === undefined) break; fallback.delete(oldest); }
}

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
  return !!fallback.get(accountId)?.includes(chatId) || read(accountId).includes(chatId);
}

export function acknowledgeCompletionCoachmark(accountId: string, chatId: string | null | undefined) {
  if (!accountId || !validId(chatId)) return;
  try {
    const next = [...read(accountId).filter(id => id !== chatId), chatId].slice(-limit);
    window.localStorage.setItem(key(accountId), JSON.stringify(next));
  } catch { remember(accountId, chatId); /* Applies for this page lifetime only. */ }
}
