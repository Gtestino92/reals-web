import type { HomeData, Activity } from './contracts';
import type { SecondChatTerminal } from '../chat/SecondChatSession';

export type TerminalSeconds = Map<string, { matchId: string; chatId: string; account: string }>;
const LIMIT = 32;
// Only live (actionable/urgent) projections are suppressed. Retained read-only and
// entry-expired history stays visible: those entries are legitimate after termination.
const liveTypes = new Set(['SECOND_CHAT_AVAILABLE', 'SECOND_CHAT_SCHEDULED']);

/**
 * Home-mount scoped and bounded. A terminal Second Chat cannot become live again, so the
 * entry is kept (like First Chat's knownClosed) and an outdated snapshot cannot restore it.
 */
export function recordTerminalSecond(terminal: TerminalSeconds, evidence: SecondChatTerminal) {
  if (!evidence.connectionId || !evidence.matchId || !evidence.chatId || !evidence.account) return;
  terminal.delete(evidence.connectionId);
  terminal.set(evidence.connectionId, { matchId: evidence.matchId, chatId: evidence.chatId, account: evidence.account });
  while (terminal.size > LIMIT) { const oldest = terminal.keys().next().value; if (oldest === undefined) break; terminal.delete(oldest); }
}

export function staleLiveSecond(item: Activity, terminal: TerminalSeconds, account: string | null | undefined) {
  if (!account || !liveTypes.has(item.type) || !item.connectionId) return false;
  const known = terminal.get(item.connectionId);
  if (!known || known.account !== account || known.matchId !== item.matchId) return false;
  const chatId = item.secondChat?.chatId ?? item.chatId ?? null;
  return chatId === null || chatId === known.chatId;
}

/** Removes only the confirmed-terminal interaction's live projection; unrelated activities are untouched. */
export function terminalSecondProjection<T extends HomeData>(home: T, terminal: TerminalSeconds, account: string | null | undefined): T {
  if (!terminal.size) return home;
  const keep = (item: Activity) => !staleLiveSecond(item, terminal, account);
  if (home.pendingActions.every(keep) && home.nextSteps.every(keep)) return home;
  return { ...home, pendingActions: home.pendingActions.filter(keep), nextSteps: home.nextSteps.filter(keep) };
}
