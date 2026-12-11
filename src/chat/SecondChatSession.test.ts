import { AttestationDiagnostic } from '../auth/attestation';
import { expect, it, vi } from 'vitest';
import { SecondChatSession, SecondChatEntryIntent } from './SecondChatSession';
import { secondHarness } from './secondFixtures';
import { messageFixture } from './fixtures';
import { ApiError } from '../auth/api';
function harness() { const h=secondHarness(); const session=new SecondChatSession(h.controller,'connection','m','me');return {...h,session}; }
const writes=(h:ReturnType<typeof harness>)=>h.request.mock.calls.filter(([, ,method])=>method&&method!=='GET');
it('polling and previews never join',async()=>{const h=harness();h.status.canJoin=true;h.status.myAttendanceStatus='PENDING';await h.session.refresh();await h.session.refresh();expect(writes(h)).toHaveLength(0);});
it('joins only after a user action and fresh eligibility; reconciles uncertain attendance',async()=>{
  const h=harness();h.status.canJoin=true;h.status.myAttendanceStatus='PENDING';await h.session.refresh();const base=h.request.getMockImplementation()!;
  h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/join')){h.status.canJoin=false;h.status.myAttendanceStatus='LATE';throw new ApiError('network');}return base(...args);});
  await h.session.join();await h.session.join();expect(writes(h)).toHaveLength(1);expect(h.session.getSnapshot().status?.myAttendanceStatus).toBe('LATE');
});
it('serializes completion against concurrent sends and never replays resolution POSTs',async()=>{
  const h=harness();await h.session.refresh();const base=h.request.getMockImplementation()!;let resolve: (()=>void)|undefined;
  h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/completion-requests')){await new Promise<void>(r=>{resolve=r;});throw new ApiError('network');}return base(...args);});
  const first=h.session.action('completion');void h.session.send('Hola',null);void h.session.action('inactivity');await h.session.refresh();expect(h.session.getSnapshot().busy).toBe(true);resolve?.();await first;expect(writes(h)).toHaveLength(1);expect(h.session.getSnapshot().error).toContain('confirmar');
});
it('confirms text via stable UUID and reconciles ambiguous committed sends before retry',async()=>{
  const h=harness();await h.session.refresh();const base=h.request.getMockImplementation()!;
  h.request.mockImplementation(async(...args)=>{const result=await base(...args);if(args[2]==='POST'&&args[0].endsWith('/messages'))throw new ApiError('network');return result;});
  await h.session.send('Hola',null);expect(h.session.getSnapshot().deliveries).toEqual([]);await h.session.retry();expect(writes(h)).toHaveLength(1);expect(h.session.getSnapshot()).toMatchObject({confirmationVersion:1,textConfirmationVersion:1});
});
it('retains uncertain payload UUID on same-target retry',async()=>{
  const h=harness();await h.session.refresh();const base=h.request.getMockImplementation()!;let fail=true;
  h.request.mockImplementation(async(...args)=>{if(fail&&args[2]==='POST'){fail=false;throw new ApiError('network');}return base(...args);});
  await h.session.send('Hola',null);const [uncertain]=h.session.getSnapshot().deliveries;expect(uncertain).toMatchObject({phase:'uncertain',retryable:true});await h.session.retry();const bodies=writes(h).map(c=>c[3]);expect(bodies[0]).toEqual(bodies[1]);expect((bodies[1] as {clientMessageId:string}).clientMessageId).toBe(uncertain?.clientMessageId);expect(h.session.getSnapshot().deliveries).toEqual([]);
});
it('rejects own replies and guidance; permits partner message replies',async()=>{const h=harness();h.messages.push(messageFixture('1','me'),messageFixture('2','them'));await h.session.refresh();await h.session.send('Hola',{type:'MESSAGE',targetId:'1'});await h.session.send('Hola',{type:'GUIDANCE_QUESTION',targetId:'q'});expect(writes(h)).toHaveLength(0);await h.session.send('Hola',{type:'MESSAGE',targetId:'2'});expect(writes(h)).toHaveLength(1);});
it.each(['requester','responder'] as const)('completion decision restricts %s role and deadline',async role=>{
 const h=harness();h.status.activeResolutionRequest={id:'r',type:'MUTUAL_COMPLETION',status:'PENDING',requesterUserId:role==='requester'?'me':'them',responderUserId:role==='responder'?'me':'them',referenceMessageId:null,createdAt:h.status.serverTime,expiresAt:'2026-11-13T12:13:00Z'};await h.session.refresh();await h.session.action('ACCEPTED');expect(writes(h)).toHaveLength(role==='responder'?1:0);
});
it('rejects stale reads after disposal and restart',async()=>{
  const h=harness();const base=h.request.getMockImplementation()!;let resolve: (()=>void)|undefined;
  h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/status'))await new Promise<void>(r=>{resolve=r;});return base(...args);});
  const read=h.session.refresh();await vi.waitFor(()=>expect(resolve).toBeDefined());h.session.dispose();resolve?.();await read;expect(h.session.getSnapshot().status).toBeNull();
});
it('withdraws retained messages at cutoff and prohibits writes',async()=>{const h=harness();h.status.chatStatus='FINISHED';h.status.readOnlyUntil='2026-11-13T12:13:00Z';h.messages.push(messageFixture('1','them'));await h.session.refresh();expect(h.session.getSnapshot().messages).toHaveLength(1);h.status.serverTime='2026-11-13T12:13:00Z';await h.session.refresh();expect(h.session.getSnapshot().messages).toHaveLength(0);await h.session.send('Hola',null);expect(writes(h)).toHaveLength(0);});
it('locks entry navigation synchronously through the status preflight',async()=>{
 const h=harness();h.status.canJoin=true;h.status.myAttendanceStatus='PENDING';await h.session.refresh();const base=h.request.getMockImplementation()!;let finish:(()=>void)|undefined;
 h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/status'))await new Promise<void>(r=>{finish=r;});return base(...args);});
 const entry=h.session.join();expect(h.session.getSnapshot().busy).toBe(true);await h.session.join();await h.session.action('block');expect(writes(h)).toHaveLength(0);
 await vi.waitFor(()=>expect(finish).toBeDefined());h.request.mockImplementation(base);finish?.();await entry;expect(writes(h)).toHaveLength(1);expect(h.session.getSnapshot().busy).toBe(false);
});

function entryHarness() {
 const h=harness(); Object.assign(h.status,{canJoin:true,myAttendanceStatus:'PENDING',myJoinedAt:null});
 const intent=new SecondChatEntryIntent(h.controller,'connection','m');
 return {...h,intent};
}
it('consumes explicit entry once while blocked initially, serializing repeated clicks and reconciliation',async()=>{
 const h=entryHarness(),base=h.request.getMockImplementation()!;let release!:()=>void;
 h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/join')){await new Promise<void>(r=>{release=r;});h.status.canJoin=false;h.status.myAttendanceStatus='LATE';throw new ApiError('network');}return base(...args);});
 const pending=h.session.openFromUserAction(h.intent);await vi.waitFor(()=>expect(release).toBeDefined());
 await h.session.openFromUserAction(h.intent);await h.session.join();expect(writes(h)).toHaveLength(1);
 release();await pending;await h.session.join();await h.session.openFromUserAction(h.intent);
 expect(writes(h)).toHaveLength(1);expect(h.session.getSnapshot().status?.myAttendanceStatus).toBe('LATE');
});
it('does not join an already joined participant even with an inconsistent join flag',async()=>{
 const h=entryHarness();h.status.myAttendanceStatus='ON_TIME';await h.session.openFromUserAction(h.intent);expect(writes(h)).toHaveLength(0);
});
it('uses authoritative cutoff reached after the explicit tap',async()=>{
 const h=entryHarness();h.status.serverTime=h.status.entryClosesAt;await h.session.openFromUserAction(h.intent);expect(writes(h)).toHaveLength(0);
});
it('leaves a failed initial verification for manual recovery, never replaying the intent on reads',async()=>{
 const h=entryHarness(),base=h.request.getMockImplementation()!;h.request.mockRejectedValue(new ApiError('network'));
 await h.session.openFromUserAction(h.intent);expect(h.session.getSnapshot().blocked).toBe(true);
 h.request.mockImplementation(base);await h.session.resume();await h.session.openFromUserAction(h.intent);expect(writes(h)).toHaveLength(0);
 await h.session.join();expect(writes(h)).toHaveLength(1);
});
it.each(['logout','transfer','dispose'] as const)('cancels obsolete entry continuation on %s',async kind=>{
 const h=entryHarness(),base=h.request.getMockImplementation()!;let release!:()=>void;
 h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/status'))await new Promise<void>(r=>{release=r;});return base(...args);});
 const pending=h.session.openFromUserAction(h.intent);await vi.waitFor(()=>expect(release).toBeDefined());
 if(kind==='dispose')h.session.dispose();
 else h.controller.snapshot={...h.controller.snapshot,...(kind==='logout'?{phase:'signingOut',account:null}:{account:{id:'replacement',status:'ACTIVE'}})};
 release();await pending;expect(writes(h)).toHaveLength(0);expect(h.session.getSnapshot().status).toBeNull();
});
it('rejects entry capabilities belonging to another connection or ownership lifetime',async()=>{
 const h=entryHarness();await h.session.openFromUserAction(new SecondChatEntryIntent(h.controller,'other','m'));expect(writes(h)).toHaveLength(0);h.request.mockClear();
 h.controller.snapshot={...h.controller.snapshot,account:{id:'replacement',status:'ACTIVE'}};await h.session.openFromUserAction(h.intent);expect(h.request).not.toHaveBeenCalled();
});

it('auth notification cancels pending entry without freezing subsequent reads or replaying JOIN',async()=>{
 const h=entryHarness(),base=h.request.getMockImplementation()!;let release!:()=>void;
 h.request.mockImplementation(async(...args)=>{if(args[0].endsWith('/status'))await new Promise<void>(r=>{release=r;});return base(...args);});
 const pending=h.session.openFromUserAction(h.intent);await vi.waitFor(()=>expect(release).toBeDefined());
 await h.session.resume(); // foreground cannot abort or replace entry verification
 h.controller.snapshot={...h.controller.snapshot,authContextVersion:(h.controller.snapshot.authContextVersion??0)+1};
 release();await pending;expect(writes(h)).toHaveLength(0);expect(h.session.getSnapshot().busy).toBe(false);
 h.request.mockImplementation(base);await h.session.resume();await h.session.refresh();await h.session.openFromUserAction(h.intent);expect(writes(h)).toHaveLength(0);expect(h.session.getSnapshot().blocked).toBe(false);
});

it.each(['confirmed', 'malformed', 'rejected', 'ambiguous', 'disposed'])('owns one pending reaction until %s', async outcome => {
  const h = harness();
  const target = messageFixture('1');
  h.messages.push(target);
  await h.session.refresh();
  const base = h.request.getMockImplementation()!;
  let release!: () => void;
  h.request.mockImplementation(async (...args) => {
    if (args[2] !== 'PUT') {
      if (outcome === 'confirmed') throw new TypeError('offline');
      return base(...args);
    }
    await new Promise<void>(resolve => { release = resolve; });
    if (outcome === 'ambiguous') throw new TypeError('offline');
    if (outcome === 'rejected') throw new ApiError('backend', 409);
    return { ...target, reactionType: outcome === 'malformed' ? null : 'HEART' };
  });
  expect(h.session.react('missing')).toBeUndefined();
  const flight = h.session.react('1');
  expect(h.session.getSnapshot().reactions).toEqual({'1':'pending'});
  // A pending HEART never holds the composer or message delivery.
  expect(h.session.canSelectReply).toBe(true);
  expect(h.session.canSendText).toBe(true);
  expect(h.session.getSnapshot().messages[0]?.reactionType).toBeNull();
  // The same target is coalesced while its request is pending.
  expect(h.session.react('1')).toBeUndefined();
  if (outcome === 'disposed') h.session.dispose();
  release(); await flight;
  expect(writes(h)).toHaveLength(1);
  expect(h.session.getSnapshot().reactions).toEqual(outcome === 'confirmed' || outcome === 'disposed' ? {} : {'1':'error'});
  expect(h.session.getSnapshot().messages[0]?.reactionType ?? null).toBe(outcome === 'confirmed' ? 'HEART' : null);
});

it('keeps writing after an elapsed but still PENDING mutual completion request', async () => {
  const h = harness();
  await h.session.refresh();
  h.status.activeResolutionRequest = {
    id:'resolution',type:'MUTUAL_COMPLETION',status:'PENDING',requesterUserId:'them',responderUserId:'me',
    referenceMessageId:null,createdAt:h.status.scheduledAt,expiresAt:h.status.serverTime,
  };
  await h.session.send('Primero',null);
  expect(h.session.canSendText).toBe(true);
  await h.session.send('Segundo',null);
  expect(writes(h)).toHaveLength(2);
  // No local outcome is synthesized; the request stays as reported until Backend resolves it.
  expect(h.session.getSnapshot().status?.activeResolutionRequest?.status).toBe('PENDING');
  expect(writes(h).some(([path]) => /decision|timeout/.test(path))).toBe(false);
});
it.each(['inactivity','absolute'])('observes the %s boundary before the next text', async boundary => {
  const h = harness();
  await h.session.refresh();
  if (boundary === 'absolute') h.status.absoluteExpiresAt = h.status.serverTime;
  if (boundary === 'inactivity') h.status.inactivityClosesAt = h.status.serverTime;
  await h.session.send('Primero',null);
  expect(h.session.getSnapshot().messages.some(m => m.content === 'Primero')).toBe(true);
  expect(h.session.getSnapshot().deliveries).toEqual([]);
  expect(h.session.canSendText).toBe(false);
  await h.session.send('Segundo',null);
  expect(writes(h)).toHaveLength(1);
});

it.each([new ApiError('network'), new ApiError('attestation', 0, 'APP_CHECK_VERIFICATION_UNAVAILABLE', {}, undefined, new AttestationDiagnostic('provider'))])('clears a failed poll on silent recovery and supersedes a stalled poll on manual retry', async failure => {
  const {session,request} = harness();
  await session.refresh();
  request.mockRejectedValueOnce(failure);
  await session.refresh(false,true);
  expect(session.getSnapshot()).toMatchObject({blocked:true,transientReadFailure:true});
  expect(session.getSnapshot().error).toBeTruthy();
  if (failure.attestation) expect(session.getSnapshot().connectionError).toContain('reCAPTCHA');
  await session.refresh(false,true);
  expect(session.getSnapshot()).toMatchObject({blocked:false,error:''});
  let fail!: () => void;
  request.mockImplementationOnce(() => new Promise((_,reject) => { fail = () => reject(new Error()); }));
  const stale = session.refresh(false,true);
  const retry = session.recover();
  expect(session.getSnapshot().recovering).toBe(true);
  await retry;
  fail(); await stale;
  expect(session.getSnapshot()).toMatchObject({recovering:false,blocked:false,error:''});
});

it('keeps an uncertain audio intent unchanged across a failed poll and manual recovery', async () => {
  const {session,request} = harness();
  await session.refresh();
  const base = request.getMockImplementation()!;
  request.mockImplementation((...args) => args[2] === 'POST' ? Promise.reject(new ApiError('network')) : base(...args));
  const file = new Blob(['aac'],{type:'audio/mp4'});
  await session.send('',null,file);
  const [uncertain] = session.getSnapshot().deliveries;
  expect(uncertain).toMatchObject({phase:'uncertain',file,kind:'audio'});
  request.mockRejectedValueOnce(new ApiError('network'));
  await session.refresh(false,true);
  await session.recover();
  expect(session.getSnapshot().deliveries).toEqual([uncertain]);
  expect(request.mock.calls.filter(call => call[2] === 'POST')).toHaveLength(1);
});
it('confirms an uncertain message by UUID when silent history contains it', async () => {
  const {session,request,messages} = harness();
  await session.refresh();
  request.mockRejectedValueOnce(new ApiError('network'));
  await session.send('Hola',null);
  const [uncertain] = session.getSnapshot().deliveries;
  if (!uncertain) throw new Error('Expected an uncertain intent');
  expect(uncertain.phase).toBe('uncertain');
  messages.push({...messageFixture('22','me'),content:'Hola',clientMessageId:uncertain.clientMessageId});
  await session.refresh(false,true);
  expect(session.getSnapshot()).toMatchObject({error:'',deliveries:[],confirmationVersion:1});
  expect(request.mock.calls.filter(call => call[2] === 'POST')).toHaveLength(1);
});
it('clears resolved action feedback on explicit recovery', async () => {
  const {session,request} = harness();
  await session.refresh();
  request.mockRejectedValueOnce(new ApiError('network'));
  await session.action('completion');
  expect(session.getSnapshot().error).toBeTruthy();
  await session.recover();
  expect(session.getSnapshot().error).toBe('');
});

it('rejects audio after offline, a late poll, and failed online reconciliation', async () => {
  const {session,request} = harness();
  await session.refresh();
  const base = request.getMockImplementation()!;
  let release!: () => void;
  request.mockImplementationOnce(async (...args) => {
    await new Promise<void>(resolve => { release = resolve; });
    return base(...args);
  });
  const stale = session.refresh(false,true);
  session.offline();
  release(); await stale;
  const file = new Blob(['aac'],{type:'audio/mp4'});
  await session.send('',null,file);
  expect(session.getSnapshot()).toMatchObject({blocked:true,transientReadFailure:true});
  request.mockRejectedValueOnce(new ApiError('network'));
  await session.online();
  await session.send('',null,file);
  expect(request.mock.calls.filter(call => call[2] === 'POST')).toHaveLength(0);
  await session.recover();
  expect(session.getSnapshot()).toMatchObject({blocked:false,error:'',deliveries:[]});
});
it.each(['entry','re-entry','restoration','read-only'] as const)('measures the owned %s request sequence',async path=>{
 const h=entryHarness();
 if(path!=='entry') Object.assign(h.status,{myAttendanceStatus:'ON_TIME',canJoin:false});
 if(path==='read-only') Object.assign(h.status,{chatStatus:'FINISHED',readOnlyUntil:h.status.absoluteExpiresAt});
 if(path==='restoration'||path==='read-only') await h.session.refresh();
 else await h.session.openFromUserAction(h.intent);
 const status='/connections/connection/second-chat/status';
 expect(h.request.mock.calls.map(([url])=>url)).toEqual(['/matches/m',status,...(path==='entry'?['/connections/connection/second-chat/join']:[]),'/chats/c','/chats/c/messages?limit=500']);
});
it('reports an unresolved text as unconfirmed and releases it when terminal history cannot confirm its delivery',async()=>{
 const h=harness();
 await h.session.refresh();
 const base=h.request.getMockImplementation()!;
 h.request.mockImplementation(async(...args)=>{
   if(args[2]==='POST'){
     Object.assign(h.status,{chatStatus:'FINISHED',readOnlyUntil:h.status.absoluteExpiresAt});
     throw new ApiError('network');
   }
   return base(...args);
 });
 await h.session.send('Hola',null);
 expect(h.session.rules.writable).toBe(false);
 expect(h.session.rules.readable).toBe(true);
 // The chat can no longer accept it: the payload is released and the outcome stays visible.
 expect(h.session.getSnapshot()).toMatchObject({deliveries:[],error:''});
 expect(h.session.getSnapshot().notice).toBe('El segundo chat terminó. No pudimos confirmar la entrega del mensaje.');
 expect(writes(h)).toHaveLength(1);
});
it('returns once on foreground expiry after text acknowledgement while history is stalled',async()=>{
 const h=harness();
 await h.session.refresh();
 const base=h.request.getMockImplementation()!;
 let release!:()=>void;
 h.request.mockImplementation(async(...args)=>{
   if(args[0].includes('/messages?'))await new Promise<void>(resolve=>{release=resolve;});
   return base(...args);
 });
 const sending=h.session.send('Hola',null);
 await vi.waitFor(()=>expect(release).toBeDefined());
 expect(h.session.getSnapshot().deliveries).toEqual([]);
 const stamped=Date.now();
 const clock=vi.spyOn(Date,'now').mockReturnValue(stamped+2*60*60*1000);
 try {
   await h.session.resume();
   const retired=h.session.getSnapshot();
   expect(retired.returnHome).toContain('venció');
   expect(h.session.canSendText).toBe(false);
   release();await sending;await h.session.resume();
   expect(h.session.getSnapshot()).toBe(retired);
 } finally {clock.mockRestore();}
});
it.each(['absolute','attendance','inactivity','retention'] as const)('accounts for a slow participant check at the %s deadline',async boundary=>{
 const h=harness(), base=h.request.getMockImplementation()!;
 const receipt=Date.now(), clock=vi.spyOn(Date,'now').mockReturnValue(receipt);
 const cutoff=new Date(Date.parse(h.status.serverTime)+10*60_000).toISOString();
 if(boundary==='attendance') Object.assign(h.status,{myAttendanceStatus:'PENDING',canJoin:true,entryClosesAt:cutoff});
 if(boundary==='absolute') h.status.absoluteExpiresAt=cutoff;
 if(boundary==='inactivity') h.status.inactivityClosesAt=cutoff;
 if(boundary==='retention') Object.assign(h.status,{chatStatus:'FINISHED',readOnlyUntil:cutoff});
 let release!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 h.request.mockImplementation(async(...args)=>{
   if(args[0]==='/matches/m')await held;
   return base(...args);
 });
 try {
   const entry=h.session.openFromUserAction(new SecondChatEntryIntent(h.controller,'connection','m'));
   await new Promise(resolve=>setTimeout(resolve,0));
   expect(h.session.getSnapshot().status).toBeNull();
   clock.mockReturnValue(receipt+10*60_000);
   release();await entry;
   expect(h.session.getSnapshot().receivedAt).toBe(receipt);
   expect(h.session.now).toBe(Date.parse(cutoff));
   expect(h.session.canSendText).toBe(false);
   expect(writes(h)).toHaveLength(0);
   if(boundary!=='inactivity')expect(h.request.mock.calls.some(([url])=>url.includes('/messages?'))).toBe(false);
 } finally {release();clock.mockRestore();}
});
it('carries delivery uncertainty to Home when access is withdrawn during send reconciliation',async()=>{
 const h=harness(), base=h.request.getMockImplementation()!;
 await h.session.refresh();
 h.request.mockImplementation(async(...args)=>{
   if(args[2]==='POST')throw new ApiError('network');
   if(args[0].endsWith('/status'))throw new ApiError('backend',403);
   return base(...args);
 });
 await h.session.send('Hola',null);
 expect(h.session.getSnapshot().returnHome).toContain('No pudimos confirmar la entrega del mensaje');
 expect(h.session.getSnapshot().messages).toEqual([]);
 expect(writes(h)).toHaveLength(1);
});

it.each(['compatible','join','mismatch','denied','disposed'] as const)('gates overlapping entry history on metadata and ownership (%s)', async outcome => {
  const h = entryHarness();
  if (outcome !== 'join') Object.assign(h.status,{myAttendanceStatus:'ON_TIME',canJoin:false});
  const base = h.request.getMockImplementation()!;
  h.messages.push(messageFixture('1','them'));
  let release!: () => void;
  h.request.mockImplementation(async (...args) => {
    if (args[0] === '/chats/c') {
      await new Promise<void>(resolve => { release = resolve; });
      if (outcome === 'mismatch') return {id:'c',matchId:'m',connectionId:'connection',chatType:'SECOND_CHAT',status:'CLOSED'};
    }
    if (args[0].includes('/messages?') && outcome === 'denied') throw new ApiError('backend',403);
    return base(...args);
  });
  const read = outcome === 'join' ? h.session.openFromUserAction(h.intent) : h.session.refresh();
  await vi.waitFor(() => expect(h.request.mock.calls.some(([path]) => path.includes('/messages?'))).toBe(true));
  expect(h.session.getSnapshot()).toMatchObject({messages:[],historyReady:false,audioAccess:'UNKNOWN'});
  expect(h.session.canSelectReply).toBe(false);
  if (outcome === 'denied') expect(h.session.getSnapshot().returnHome).toBeTruthy();
  if (outcome === 'disposed') h.session.dispose();
  release();
  await read;
  expect(h.session.getSnapshot().messages).toHaveLength(outcome === 'compatible' || outcome === 'join' ? 1 : 0);
  if (outcome === 'mismatch') expect(h.request.mock.calls.filter(([path]) => path.endsWith('/status'))).toHaveLength(2);
});
