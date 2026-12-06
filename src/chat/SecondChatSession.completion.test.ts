import { expect, it, vi } from 'vitest';
import { MUTUAL_COMPLETION_NOTICE, SecondChatSession } from './SecondChatSession';
import { secondChatResponse, secondHarness } from './secondFixtures';
import { messageFixture } from './fixtures';
import { ApiError } from '../auth/api';
import type { Delivery } from './deliveryQueue';

function harness() { const h = secondHarness(); const session = new SecondChatSession(h.controller, 'connection', 'm', 'me'); return { ...h, session }; }
const evidence = { connectionId: 'connection', matchId: 'm', chatId: 'c', account: 'me' };
const finish = (h: ReturnType<typeof harness>, endedReason = 'SECOND_CHAT_MUTUAL_COMPLETION') =>
  Object.assign(h.status, { chatStatus: 'FINISHED', endedReason, endedAt: h.status.serverTime, readOnlyUntil: '2026-11-15T12:12:00Z', activeResolutionRequest: null });
const pending = (h: ReturnType<typeof harness>, responder: 'me' | 'them') => { h.status.activeResolutionRequest = { id: 'r', type: 'MUTUAL_COMPLETION', status: 'PENDING', requesterUserId: responder === 'me' ? 'them' : 'me', responderUserId: responder, referenceMessageId: null, createdAt: h.status.serverTime, expiresAt: '2026-11-13T12:13:00Z' }; };
const callsAfter = (h: ReturnType<typeof harness>, from: number) => h.request.mock.calls.slice(from).map(c => `${c[2] ?? 'GET'} ${c[0]}`);
const historyReads = (calls: string[]) => calls.filter(c => c.includes('/messages?') || c.endsWith(' /chats/c'));

it('responder: a validated completion acknowledgement retires the live chat without any further read', async () => {
  const h = harness(); pending(h, 'me'); await h.session.refresh();
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/decision')) finish(h); return base(...args); });
  const before = h.request.mock.calls.length;
  await h.session.action('ACCEPTED');
  expect(callsAfter(h, before)).toEqual(['POST /connections/connection/second-chat/completion-requests/r/decision']);
  expect(h.session.getSnapshot().returnHome).toBe(MUTUAL_COMPLETION_NOTICE);
  expect(h.session.terminalEvidence).toEqual(evidence);
  // Duplicate acknowledgement and later polls are inert once retired.
  await h.session.action('ACCEPTED'); await h.session.refresh();
  expect(callsAfter(h, before)).toHaveLength(1);
});

it('initiator: the first valid polled status confirming completion retires the chat with no history read', async () => {
  const h = harness(); pending(h, 'them'); h.messages.push(messageFixture('1', 'them')); await h.session.refresh();
  finish(h);
  const before = h.request.mock.calls.length;
  await h.session.refresh(false, true);
  expect(historyReads(callsAfter(h, before))).toEqual([]);
  expect(h.session.getSnapshot()).toMatchObject({ returnHome: MUTUAL_COMPLETION_NOTICE, messages: [], terminalEvidence: evidence });
});

it('a deliberately opened historical conversation never auto-returns, even for mutual completion', async () => {
  const h = harness(); finish(h); h.messages.push(messageFixture('1', 'them'));
  await h.session.refresh(); await h.session.refresh(false, true);
  expect(h.session.getSnapshot()).toMatchObject({ returnHome: null, historyReady: true });
  expect(h.session.getSnapshot().messages).toHaveLength(1);
});

it.each(['SECOND_CHAT_ABSOLUTE_TIMEOUT', 'SECOND_CHAT_PARTNER_INACTIVITY', 'SECOND_CHAT_NO_SHOW'])('keeps other terminal reasons (%s) on the existing retained presentation', async reason => {
  const h = harness(); await h.session.refresh(); finish(h, reason); await h.session.refresh(false, true);
  expect(h.session.getSnapshot().returnHome).toBeNull();
  expect(h.session.getSnapshot().status?.chatStatus).toBe('FINISHED');
});

it('contradictory consolidated metadata is ambiguous: bounded reconciliation instead of auto-return', async () => {
  const h = harness(); await h.session.refresh(); finish(h);
  const base = h.request.getMockImplementation()!; let samples = 0;
  h.request.mockImplementation(async (...args) => {
    const value = await base(...args);
    // The first sample's metadata still says ACTIVE; the refreshed sample agrees with FINISHED.
    if (args[0].endsWith('/status')) return { ...(value as object), chatMetadata: samples++ === 0 ? { ...secondChatResponse(h.status), status: 'ACTIVE', endedAt: null, readOnlyUntil: null } : secondChatResponse(h.status) };
    return value;
  });
  await h.session.refresh(false, true);
  expect(samples).toBe(2);
  expect(h.session.getSnapshot().returnHome).toBe(MUTUAL_COMPLETION_NOTICE);
});

it('a terminal sample whose metadata persistently contradicts it never becomes terminal evidence for Home', async () => {
  const h = harness(); await h.session.refresh(); finish(h, 'SECOND_CHAT_ABSOLUTE_TIMEOUT');
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    const value = await base(...args);
    if (args[0].endsWith('/status')) return { ...(value as object), chatMetadata: { ...secondChatResponse(h.status), status: 'ACTIVE', endedAt: null, readOnlyUntil: null } };
    return value;
  });
  await h.session.refresh(false, true);
  expect(h.session.getSnapshot().returnHome).toBeNull();
  expect(h.session.terminalEvidence).toBeNull();
});

it('an ambiguous acceptance is never repeated; the reconciliation status confirms completion', async () => {
  const h = harness(); pending(h, 'me'); await h.session.refresh();
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => { if (args[0].endsWith('/decision')) { finish(h); throw new ApiError('network'); } return base(...args); });
  await h.session.action('ACCEPTED');
  expect(h.request.mock.calls.filter(c => c[0].endsWith('/decision'))).toHaveLength(1);
  expect(h.session.getSnapshot().returnHome).toBe(MUTUAL_COMPLETION_NOTICE);
});

it('an unresolved delivery never holds a confirmed mutual completion; a lifecycle conflict never flashes a failed retry first', async () => {
  const h = harness(); await h.session.refresh();
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => {
    if (args[2] === 'POST' && args[0].endsWith('/messages')) { finish(h); throw new ApiError('backend', 409, 'SECOND_CHAT_CONVERSATION_ALREADY_RESOLVED'); }
    return base(...args);
  });
  const phases: Delivery['phase'][] = [];
  h.session.subscribe(() => { const o = h.session.getSnapshot().deliveries[0]; if (o && phases.at(-1) !== o.phase) phases.push(o.phase); });
  await h.session.send('Hola', null);
  expect(phases).toEqual(['queued', 'pending']);
  // History was reconciled once; the unconfirmed outcome travels with the authoritative completion notice.
  expect(h.session.getSnapshot()).toMatchObject({ returnHome: `${MUTUAL_COMPLETION_NOTICE} No pudimos confirmar la entrega del mensaje.`, deliveries: [], terminalEvidence: evidence });
});

it('a confirmed delivery during completion still retires the live chat once reconciled', async () => {
  const h = harness(); await h.session.refresh();
  const base = h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => { const value = await base(...args); if (args[2] === 'POST' && args[0].endsWith('/messages')) { finish(h); throw new ApiError('network'); } return value; });
  await h.session.send('Hola', null);
  expect(h.session.getSnapshot()).toMatchObject({ returnHome: MUTUAL_COMPLETION_NOTICE, deliveries: [] });
});

it('a confirmed safety cancellation carries terminal evidence; a block does not', async () => {
  const a = harness(); await a.session.refresh(); await a.session.prepareSafety();
  await a.session.action('safety', { reason: 'HARASSMENT', details: 'Detalle', blockUser: false });
  expect(a.session.getSnapshot().returnHome).toContain('seguridad');
  expect(a.session.terminalEvidence).toEqual(evidence);
  const b = harness(); await b.session.refresh(); await b.session.prepareSafety();
  await b.session.action('block');
  expect(b.session.getSnapshot().returnHome).toContain('bloqueada');
  expect(b.session.terminalEvidence).toBeNull();
});

it('local expiry never fabricates terminal evidence', async () => {
  const h = harness(); await h.session.refresh(); h.status.serverTime = h.status.absoluteExpiresAt; await h.session.refresh(false, true);
  h.session.checkAbsoluteExpiry();
  expect(h.session.getSnapshot().returnHome).toBe('El segundo chat venció.');
  expect(h.session.terminalEvidence).toBeNull();
});

it('an explicit delivery retry waiting on a failing older poll still performs one fresh reconciliation and keeps the UUID', async () => {
  const h = harness(); await h.session.refresh();
  const base = h.request.getMockImplementation()!;
  let failPost = true, release: (() => void) | undefined, failPoll = false;
  h.request.mockImplementation(async (...args) => {
    if (args[2] === 'POST' && args[0].endsWith('/messages') && failPost) { failPost = false; throw new ApiError('network'); }
    if (failPoll && args[0].endsWith('/status')) { failPoll = false; await new Promise<void>(r => { release = r; }); throw new ApiError('network'); }
    return base(...args);
  });
  await h.session.send('Hola', null);
  const id = h.session.getSnapshot().deliveries[0]?.clientMessageId;
  expect(h.session.getSnapshot().deliveries[0]?.phase).toBe('uncertain');
  failPoll = true;
  const poll = h.session.refresh(false, true);
  await vi.waitFor(() => expect(release).toBeDefined());
  const retry = h.session.retry();
  expect(h.session.getSnapshot().retrying).toBe(true);
  release?.(); await poll; await retry;
  const posts = h.request.mock.calls.filter(c => c[2] === 'POST' && c[0].endsWith('/messages')).map(c => (c[3] as { clientMessageId: string }).clientMessageId);
  expect(posts).toEqual([id, id]);
  expect(h.session.getSnapshot()).toMatchObject({ deliveries: [], retrying: false });
});
