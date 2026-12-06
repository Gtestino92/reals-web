import { expect, it } from 'vitest';
import { recordTerminalSecond, terminalSecondProjection, type TerminalSeconds } from './secondTerminal';
import { emptyHome } from './fixtures';
import { parseHome } from './contracts';
import { homeSecondFixture } from './secondHome.fixtures';
import type { Activity } from './contracts';

const item = (type: string, connectionId: string, matchId: string, chatId: string | null): Activity => {
  const base = homeSecondFixture();
  return { ...base, type, connectionId, matchId, secondChat: { ...base.secondChat!, chatId, chatStatus: chatId ? 'ACTIVE' : null } };
};
const home = (...items: Activity[]) => ({ ...parseHome(emptyHome()), nextSteps: items, pendingActions: [] });
const evidence = { connectionId: 'c1', matchId: 'm1', chatId: 'chat1', account: 'me' };

it('suppresses only the confirmed interaction live projection and keeps retained history and unrelated items', () => {
  const terminal: TerminalSeconds = new Map(); recordTerminalSecond(terminal, evidence);
  const source = home(item('SECOND_CHAT_AVAILABLE', 'c1', 'm1', 'chat1'), item('SECOND_CHAT_READ_ONLY', 'c1', 'm1', 'chat1'),
    item('SECOND_CHAT_EXPIRED', 'c1', 'm1', 'chat1'), item('SECOND_CHAT_AVAILABLE', 'c2', 'm2', 'chat2'));
  expect(terminalSecondProjection(source, terminal, 'me').nextSteps.map(i => `${i.type}/${i.connectionId}`))
    .toEqual(['SECOND_CHAT_READ_ONLY/c1', 'SECOND_CHAT_EXPIRED/c1', 'SECOND_CHAT_AVAILABLE/c2']);
});

it('is account- and identity-scoped and leaves the snapshot untouched without matching evidence', () => {
  const terminal: TerminalSeconds = new Map(); recordTerminalSecond(terminal, evidence);
  const source = home(item('SECOND_CHAT_AVAILABLE', 'c1', 'm1', 'chat1'));
  expect(terminalSecondProjection(source, terminal, 'other')).toBe(source);
  expect(terminalSecondProjection(source, terminal, null)).toBe(source);
  expect(terminalSecondProjection(home(item('SECOND_CHAT_AVAILABLE', 'c1', 'foreign', 'chat1')), terminal, 'me').nextSteps).toHaveLength(1);
  expect(terminalSecondProjection(home(item('SECOND_CHAT_AVAILABLE', 'c1', 'm1', 'other-chat')), terminal, 'me').nextSteps).toHaveLength(1);
  expect(terminalSecondProjection(home(item('SECOND_CHAT_SCHEDULED', 'c1', 'm1', null)), terminal, 'me').nextSteps).toHaveLength(0);
});

it('rejects incomplete evidence and stays bounded, dropping the oldest entries', () => {
  const terminal: TerminalSeconds = new Map();
  recordTerminalSecond(terminal, { ...evidence, chatId: '' });
  recordTerminalSecond(terminal, { ...evidence, account: '' });
  expect(terminal.size).toBe(0);
  for (let i = 0; i < 40; i++) recordTerminalSecond(terminal, { ...evidence, connectionId: `c${i}` });
  expect(terminal.size).toBe(32);
  expect(terminal.has('c0')).toBe(false); expect(terminal.has('c39')).toBe(true);
});
