import { expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { messageFixture } from './fixtures';
import { SecondChatEntryIntent, SecondChatSession } from './SecondChatSession';
import { secondPresentation, type SecondStatus } from './secondContracts';
import { secondHarness } from './secondFixtures';

const statusPath = '/connections/connection/second-chat/status';
const firstPage = '/chats/c/messages?limit=500';
const metadataFor = (s: SecondStatus) => s.chatId ? {
  id: s.chatId, matchId: 'm', connectionId: 'connection', chatType: 'SECOND_CHAT', status: s.chatStatus,
  timeoutAt: s.absoluteExpiresAt, expiresAt: s.absoluteExpiresAt, endedAt: s.endedAt, readOnlyUntil: s.readOnlyUntil,
} : undefined;
type Metadata = (status: SecondStatus, sample: number) => unknown;

/** Backend PR #244: only GET status carries chatMetadata; mutation responses (including Join) omit it. */
function consolidatedHarness() {
  const h = secondHarness();
  const base = h.request.getMockImplementation()!;
  const control: { metadata: Metadata; samples: number; hold: ((path: string) => boolean) | null; release: (() => void) | null } =
    { metadata: status => metadataFor(status), samples: 0, hold: null, release: null };
  h.request.mockImplementation(async (...args) => {
    const [path, , method] = args;
    if (control.hold?.(path)) await new Promise<void>(resolve => { control.release = resolve; });
    const result = await base(...args);
    if (path !== statusPath || (method && method !== 'GET')) return result;
    const metadata = control.metadata(h.status, ++control.samples);
    return metadata === undefined ? result : { ...(result as object), chatMetadata: metadata };
  });
  const session = new SecondChatSession(h.controller, 'connection', 'm', 'me');
  const paths = () => h.request.mock.calls.map(([path]) => path);
  const count = (predicate: (path: string) => boolean) => paths().filter(predicate).length;
  const writes = () => h.request.mock.calls.filter(([, , method]) => method && method !== 'GET');
  return { ...h, session, control, paths, count, writes };
}
const isMetadataRead = (path: string) => path === '/chats/c';
const isHistoryRead = (path: string) => path.includes('/messages?');

it('ordinary active polling performs only Status and Messages', async () => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  h.request.mockClear();
  await h.session.poll();
  expect(h.paths()).toEqual([statusPath, `${firstPage}&after=1`]);
  await h.session.poll();
  expect(h.count(path => path === statusPath)).toBe(2);
  expect(h.count(isMetadataRead)).toBe(0);
  expect(h.paths()).toHaveLength(4);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: false, historyReady: true });
  expect(h.session.canSendText).toBe(true);
});

it('keeps the independent metadata read for older status responses without chatMetadata', async () => {
  const h = consolidatedHarness();
  h.control.metadata = () => undefined;
  await h.session.refresh();
  h.request.mockClear();
  await h.session.poll();
  expect(h.paths()).toEqual([statusPath, '/chats/c', firstPage]);
  expect(h.session.canSendText).toBe(true);
});

it('treats explicit null chatMetadata as absent', async () => {
  const h = consolidatedHarness();
  h.control.metadata = () => null;
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath, '/chats/c', firstPage]);
  expect(h.session.canSendText).toBe(true);
});

it.each(['restoration', 're-entry'] as const)('initial %s with consolidated metadata avoids the chat metadata request', async path => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  if (path === 'restoration') await h.session.refresh();
  else await h.session.openFromUserAction(new SecondChatEntryIntent(h.controller, 'connection', 'm'));
  expect(h.paths()).toEqual(['/matches/m', statusPath, firstPage]);
  expect(h.session.getSnapshot().messages).toHaveLength(1);
  expect(h.writes()).toHaveLength(0);
});

it('successful Join without consolidated metadata keeps parallel metadata and history reads', async () => {
  const h = consolidatedHarness();
  Object.assign(h.status, { canJoin: true, myAttendanceStatus: 'PENDING', myJoinedAt: null });
  h.messages.push(messageFixture('1', 'them'));
  h.control.hold = path => path === '/chats/c';
  const entry = h.session.openFromUserAction(new SecondChatEntryIntent(h.controller, 'connection', 'm'));
  // The history read starts while the independent detail is still pending.
  await vi.waitFor(() => expect(h.count(isHistoryRead)).toBe(1));
  expect(h.session.getSnapshot()).toMatchObject({ messages: [], historyReady: false });
  expect(h.session.canSelectReply).toBe(false);
  h.control.release?.();
  await entry;
  expect(h.paths()).toEqual(['/matches/m', statusPath, '/connections/connection/second-chat/join', '/chats/c', firstPage]);
  expect(h.writes()).toHaveLength(1);
  expect(h.session.getSnapshot().messages).toHaveLength(1);
  // The next ordinary poll uses the consolidated status sample.
  h.request.mockClear();
  await h.session.poll();
  expect(h.count(isMetadataRead)).toBe(0);
});

it('never joins automatically during restoration or polling', async () => {
  const h = consolidatedHarness();
  Object.assign(h.status, { canJoin: true, myAttendanceStatus: 'PENDING', myJoinedAt: null });
  await h.session.refresh();
  await h.session.poll();
  expect(h.writes()).toHaveLength(0);
  expect(h.count(path => isMetadataRead(path) || isHistoryRead(path))).toBe(0);
});

it('pre-entry without a materialized chat reads only match and status', async () => {
  const h = consolidatedHarness();
  Object.assign(h.status, { chatId: null, chatStatus: null, canJoin: true, myAttendanceStatus: 'PENDING', myJoinedAt: null, partnerAttendanceStatus: 'PENDING', partnerJoinedAt: null, conversationStartedAt: null });
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath]);
  const status = h.session.getSnapshot().status;
  expect(status?.chatMetadata).toBeNull();
  expect(secondPresentation(status, h.session.now)).toBe('pre-entry');
});

it('waiting for partner attendance reads history through the consolidated sample', async () => {
  const h = consolidatedHarness();
  Object.assign(h.status, { partnerAttendanceStatus: 'PENDING', partnerJoinedAt: null });
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath, firstPage]);
  expect(secondPresentation(h.session.getSnapshot().status, h.session.now)).toBe('waiting');
  expect(h.session.canSendText).toBe(true);
});

it('exposes valid terminal read-only history without enabling writes', async () => {
  const h = consolidatedHarness();
  Object.assign(h.status, { chatStatus: 'FINISHED', endedAt: h.status.serverTime, readOnlyUntil: '2026-11-13T15:00:00Z' });
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath, firstPage]);
  expect(h.session.getSnapshot().messages).toHaveLength(1);
  expect(secondPresentation(h.session.getSnapshot().status, h.session.now)).toBe('terminal-readable');
  expect(h.session.rules.writable).toBe(false);
  await h.session.send('Hola', null);
  expect(h.writes()).toHaveLength(0);
});

it.each(['retention-expired', 'cancelled'] as const)('does not read history when %s', async kind => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  if (kind === 'retention-expired') Object.assign(h.status, { chatStatus: 'FINISHED', endedAt: '2026-11-13T12:10:00Z', readOnlyUntil: h.status.serverTime });
  else Object.assign(h.status, { chatStatus: 'CANCELLED', endedAt: '2026-11-13T12:10:00Z' });
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath]);
  expect(h.session.getSnapshot()).toMatchObject({ messages: [], historyReady: false });
  expect(secondPresentation(h.session.getSnapshot().status, h.session.now)).toBe('terminal-unavailable');
});

it.each([
  // Identity is rejected while parsing the status sample, before it can be installed.
  ['chat', { id: 'other' }, 'status'],
  ['match', { matchId: 'other' }, 'status'],
  ['connection', { connectionId: 'other' }, 'status'],
  ['missing connection', { connectionId: null }, 'status'],
  ['chat type', { chatType: 'FIRST_CHAT' }, 'status'],
] as const)('rejects consolidated metadata for the wrong %s without a fallback read', async (_, patch, stage) => {
  const h = consolidatedHarness();
  h.control.metadata = status => ({ ...metadataFor(status), ...patch });
  await h.session.refresh();
  expect(h.count(path => isMetadataRead(path) || isHistoryRead(path))).toBe(0);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: true, messages: [], historyReady: false, diagnostic: { stage, kind: 'invalid' } });
  expect(h.session.canSendText).toBe(false);
});

it.each([
  ['non-object', () => 'c'],
  ['array', () => []],
  ['unknown status', (s: SecondStatus) => ({ ...metadataFor(s), status: 'PAUSED' })],
  ['unknown chat type', (s: SecondStatus) => ({ ...metadataFor(s), chatType: 'GROUP' })],
  ['malformed timestamp', (s: SecondStatus) => ({ ...metadataFor(s), timeoutAt: 'tomorrow' })],
  ['missing expiresAt', (s: SecondStatus) => ({ ...metadataFor(s), expiresAt: undefined })],
  ['malformed endedAt', (s: SecondStatus) => ({ ...metadataFor(s), endedAt: 5 })],
  ['empty id', (s: SecondStatus) => ({ ...metadataFor(s), id: '' })],
])('fails closed on malformed metadata (%s) instead of falling back', async (_, metadata) => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  h.control.metadata = metadata;
  h.request.mockClear();
  await h.session.poll();
  expect(h.paths()).toEqual([statusPath]);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: true, diagnostic: { stage: 'status', kind: 'invalid' } });
  expect(h.session.canSendText).toBe(false);
});

it('reconciles a lifecycle contradiction against the refreshed sample before reading history', async () => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  h.control.metadata = (status, sample) => sample === 1 ? { ...metadataFor(status), timeoutAt: '2026-11-13T13:00:00Z' } : metadataFor(status);
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath, statusPath, firstPage]);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: false, historyReady: true });
  expect(h.session.getSnapshot().messages).toHaveLength(1);
  expect(h.session.canSendText).toBe(true);
});

it.each([
  ['persistent contradiction', (s: SecondStatus) => ({ ...metadataFor(s), endedAt: s.serverTime })],
  ['refreshed sample without metadata', (s: SecondStatus, n: number) => n === 1 ? { ...metadataFor(s), status: 'FINISHED' } : undefined],
  ['refreshed metadata for another match', (s: SecondStatus, n: number) => ({ ...metadataFor(s), ...(n === 1 ? { endedAt: s.serverTime } : { matchId: 'other' }) })],
] as const)('fails closed after one bounded reconciliation on %s', async (_, metadata) => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  h.control.metadata = metadata;
  await h.session.refresh();
  expect(h.paths()).toEqual(['/matches/m', statusPath, statusPath]);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: true, messages: [], historyReady: false, diagnostic: { kind: 'invalid' } });
  expect(h.session.canSendText).toBe(false);
});

it('withdraws history immediately when reconciliation observes an unreadable terminal state', async () => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  expect(h.session.getSnapshot().messages).toHaveLength(1);
  h.control.metadata = (status, sample) => {
    if (sample !== 2) return metadataFor(status);
    Object.assign(h.status, { chatStatus: 'CLOSED', endedAt: h.status.serverTime });
    return { ...metadataFor(h.status) };
  };
  h.request.mockClear();
  await h.session.poll();
  expect(h.paths()).toEqual([statusPath, statusPath]);
  expect(h.session.getSnapshot()).toMatchObject({ messages: [], historyReady: false });
  expect(h.session.getSnapshot().status?.chatStatus).toBe('CLOSED');
  expect(h.session.rules.writable).toBe(false);
});

it('returns Home without history when reconciliation loses access', async () => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  h.control.metadata = (status, sample) => {
    if (sample === 3) throw new ApiError('backend', 403);
    return sample === 2 ? { ...metadataFor(status), status: 'CLOSED' } : metadataFor(status);
  };
  await h.session.poll();
  expect(h.session.getSnapshot()).toMatchObject({ messages: [], historyReady: false });
  expect(h.session.getSnapshot().returnHome).toBeTruthy();
  expect(h.count(isMetadataRead)).toBe(0);
});

it.each(['dispose', 'sign-out', 'identity', 'offline', 'superseded'] as const)('stale %s history reads cannot publish messages or restore writes', async kind => {
  const h = consolidatedHarness();
  await h.session.refresh();
  h.messages.push(messageFixture('1', 'them'));
  h.control.hold = path => isHistoryRead(path);
  const stale = h.session.poll();
  await vi.waitFor(() => expect(h.control.release).not.toBeNull());
  const release = h.control.release!;
  h.control.hold = null;
  if (kind === 'dispose') h.session.dispose();
  if (kind === 'sign-out') h.controller.snapshot = { ...h.controller.snapshot, phase: 'signingOut', account: null };
  if (kind === 'identity') h.controller.snapshot = { ...h.controller.snapshot, account: { id: 'replacement', status: 'ACTIVE' } };
  if (kind === 'offline') h.session.offline();
  if (kind === 'superseded') await h.session.recover();
  // The held response is produced after release, so it would carry this late row if published.
  h.messages.push(messageFixture('2', 'them'));
  release();
  await stale;
  expect(h.session.getSnapshot().messages.map(m => m.id)).toEqual(kind === 'superseded' ? ['1'] : []);
  expect(h.session.canSendText).toBe(kind === 'superseded');
});

it('keeps the optimized post-text-send reconciliation without a metadata read', async () => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  h.request.mockClear();
  await h.session.send('Hola', null);
  expect(h.count(isMetadataRead)).toBe(0);
  expect(h.paths()[0]).toBe('/chats/c/messages');
  expect(h.count(path => path === statusPath)).toBe(1);
  expect(h.session.getSnapshot()).toMatchObject({ deliveries: [], confirmationVersion: 1, textConfirmationVersion: 1 });
});

it('reconciles audio sends through Status and Messages only; a reaction needs no reconciliation read', async () => {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  h.request.mockClear();
  await h.session.send('', null, new Blob(['aac'], { type: 'audio/mp4' }));
  expect(h.paths()).toEqual(['/chats/c/audio-messages', statusPath, firstPage]);
  expect(h.session.getSnapshot()).toMatchObject({ deliveries: [], confirmationVersion: 1, textConfirmationVersion: 0 });
  h.request.mockClear();
  await h.session.react('1');
  // HEART is metadata, not conversational activity: its canonical response is installed and polling covers lifecycle.
  expect(h.paths()).toEqual(['/chats/c/messages/1/reaction']);
  expect(h.writes()).toHaveLength(1);
});

it('recovers after offline through the consolidated sample', async () => {
  const h = consolidatedHarness();
  await h.session.refresh();
  h.session.offline();
  expect(h.session.canSendText).toBe(false);
  h.request.mockClear();
  await h.session.online();
  await h.session.recover();
  expect(h.count(isMetadataRead)).toBe(0);
  expect(h.count(path => path === statusPath)).toBeGreaterThan(0);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: false, error: '' });
  expect(h.session.canSendText).toBe(true);
});

it('keeps safety cancellation validation with consolidated metadata', async () => {
  const h = consolidatedHarness();
  await h.session.refresh();
  await h.session.action('safety', { reason: 'HARASSMENT', details: 'Detalle', blockUser: false });
  expect(h.writes().map(([path]) => path)).toEqual(['/chats/c/safety-cancellations']);
  expect(h.session.getSnapshot().returnHome).toContain('seguridad');
});
async function afterTextSend(metadata: Metadata) {
  const h = consolidatedHarness();
  h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh();
  h.control.metadata = metadata;
  h.request.mockClear();
  await h.session.send('Hola', null);
  return h;
}
const sentConfirmed = (h: ReturnType<typeof consolidatedHarness>) =>
  expect(h.session.getSnapshot()).toMatchObject({ deliveries: [], confirmationVersion: 1, textConfirmationVersion: 1 });

it('post-text-send fast path keeps Status and Messages with valid consolidated metadata', async () => {
  const h = await afterTextSend(status => metadataFor(status));
  expect(h.paths()).toEqual(['/chats/c/messages', statusPath, `${firstPage}&after=1`]);
  sentConfirmed(h);
  expect(h.session.getSnapshot().messages.map(m => m.id)).toEqual(['1', '2']);
  expect(h.session.canSendText).toBe(true);
});

it.each([
  ['match', { matchId: 'other' }],
  ['connection', { connectionId: 'other' }],
  ['chat type', { chatType: 'FIRST_CHAT' }],
] as const)('post-text-send rejects consolidated metadata for the wrong %s', async (_, patch) => {
  const h = await afterTextSend(status => ({ ...metadataFor(status), ...patch }));
  expect(h.paths()).toEqual(['/chats/c/messages', statusPath]);
  sentConfirmed(h);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: true, diagnostic: { stage: 'status', kind: 'invalid' } });
  expect(h.session.canSendText).toBe(false);
});

it('post-text-send reconciles ACTIVE attendance against terminal metadata and withdraws history', async () => {
  const h = await afterTextSend((status, sample) => {
    if (sample !== 2) return metadataFor(status);
    // The chat closed between the two backend reads; the next sample observes it consistently.
    Object.assign(status, { chatStatus: 'CLOSED', endedAt: status.serverTime });
    return metadataFor(status);
  });
  expect(h.paths()).toEqual(['/chats/c/messages', statusPath, statusPath]);
  sentConfirmed(h);
  expect(h.session.getSnapshot()).toMatchObject({ messages: [], historyReady: false });
  expect(h.session.getSnapshot().status?.chatStatus).toBe('CLOSED');
  expect(h.session.rules.writable).toBe(false);
  expect(h.session.canSendText).toBe(false);
});

it('post-text-send takes bounded reconciliation, without overlap, before reading history', async () => {
  const h = await afterTextSend((status, sample) => sample === 2 ? { ...metadataFor(status), timeoutAt: '2026-11-13T13:00:00Z' } : metadataFor(status));
  // The general path reads full history after reconciliation instead of the overlapped incremental page.
  expect(h.paths()).toEqual(['/chats/c/messages', statusPath, statusPath, firstPage]);
  sentConfirmed(h);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: false, historyReady: true });
  expect(h.session.getSnapshot().messages.map(m => m.id)).toEqual(['1', '2']);
  expect(h.session.canSendText).toBe(true);
});

it('post-text-send persistent lifecycle disagreement neither reads history nor restores writes', async () => {
  const h = await afterTextSend(status => ({ ...metadataFor(status), endedAt: status.serverTime }));
  expect(h.paths()).toEqual(['/chats/c/messages', statusPath, statusPath]);
  sentConfirmed(h);
  expect(h.session.getSnapshot()).toMatchObject({ blocked: true, historyReady: false, diagnostic: { kind: 'invalid' } });
  expect(h.session.canSendText).toBe(false);
  h.messages.push(messageFixture('3', 'them'));
  await h.session.poll();
  expect(h.count(isHistoryRead)).toBe(0);
  expect(h.session.getSnapshot().messages.map(m => m.id)).not.toContain('3');
  expect(h.session.canSendText).toBe(false);
  expect(h.writes()).toHaveLength(1);
});

it.each([
  ['match', { matchId: 'other' }],
  ['connection', { connectionId: 'other' }],
  ['missing connection', { connectionId: null }],
  ['chat type', { chatType: 'FIRST_CHAT' }],
] as const)('pre-entry metadata for the wrong %s cannot authorize Join', async (_, patch) => {
  const h = consolidatedHarness();
  Object.assign(h.status, { canJoin: true, myAttendanceStatus: 'PENDING', myJoinedAt: null });
  h.control.metadata = status => ({ ...metadataFor(status), ...patch });
  await h.session.openFromUserAction(new SecondChatEntryIntent(h.controller, 'connection', 'm'));
  expect(h.paths()).toEqual(['/matches/m', statusPath]);
  expect(h.writes()).toHaveLength(0);
  expect(h.session.getSnapshot()).toMatchObject({ status: null, blocked: true, diagnostic: { stage: 'status', kind: 'invalid' } });
  expect(h.session.rules.canJoin).toBe(false);
  await h.session.join();
  expect(h.writes()).toHaveLength(0);
});
