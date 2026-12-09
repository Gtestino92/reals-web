import { expect, it } from 'vitest';
import { parseSecondStatus, secondPolicy, type SecondStatus } from './secondContracts';
import { secondFixture } from './secondFixtures';
const at = (time: string) => Date.parse(`2026-11-13T${time}Z`);
it.each(['11:59:59','12:00:00','12:04:59','12:05:00','12:14:59','12:15:00','14:00:00'])('fences explicit admission at %s', time => {
  const s = {...secondFixture(),canJoin:true,myAttendanceStatus:'PENDING' as const};
  const now=at(time); expect(secondPolicy(s,now).canJoin).toBe(now>=at('12:00:00')&&now<at('12:15:00'));
});
it.each(['ON_TIME','LATE'] as const)('allows %s attendance messaging while partner waits without disabling audio',attendance => {
  const s = {...secondFixture(),myAttendanceStatus:attendance,partnerAttendanceStatus:'PENDING' as const};
  expect(secondPolicy(s,at('12:12:00'))).toMatchObject({writable:true,canReturn:false}); expect(s.audioPolicy?.enabled).toBe(true);
  expect(secondPolicy(s,at('12:15:00')).canReturn).toBe(true);
});
it.each(['FINISHED','ABANDONED','EXPIRED','CANCELLED','CLOSED','AVAILABLE'] as const)('handles terminal/read-only %s',chatStatus => {
  const s = {...secondFixture(),chatStatus,readOnlyUntil:'2026-11-13T15:00:00Z'};
  expect(secondPolicy(s,at('14:00:00'))).toMatchObject({writable:false,canReturn:true,readable:['FINISHED','ABANDONED','EXPIRED'].includes(chatStatus)});
  expect(secondPolicy(s,at('15:00:00')).readable).toBe(false);
});
it('does not synthesize terminal state at absolute expiry',()=>{const s=secondFixture();expect(secondPolicy(s,at('14:00:00'))).toMatchObject({expired:true,writable:false});expect(s.chatStatus).toBe('ACTIVE');});
it.each(['canJoin','canClaimPartnerNoShow','canRequestMutualCompletion','canClaimPartnerInactivity','mustRespondToPartner','scheduledAt','entryClosesAt','serverTime','myAttendanceStatus','partnerAttendanceStatus','chatStatus','audioPolicy'])('rejects malformed %s',key=>{expect(()=>parseSecondStatus({...secondFixture(),[key]:{}},'connection',['me','them'])).toThrow();});
it('rejects foreign identities, participants and inverted windows',()=>{
  expect(()=>parseSecondStatus(secondFixture(),'foreign',['me','them'])).toThrow();
  expect(()=>parseSecondStatus({...secondFixture(),lastMessageSenderId:'intruder'},'connection',['me','them'])).toThrow();
  expect(()=>parseSecondStatus({...secondFixture(),entryClosesAt:'2026-11-13T11:00:00Z'},'connection',['me','them'])).toThrow();
});
it.each(['PARTNER_INACTIVITY','PARTNER_NO_SHOW'] as const)('fences %s deadline while allowing predeadline messages',type=>{
  const s=secondFixture(), request={id:'r',type,requesterUserId:'me',responderUserId:'them',status:'PENDING' as const,createdAt:s.serverTime,expiresAt:'2026-11-13T12:13:00Z',referenceMessageId:null};
  if(type==='PARTNER_NO_SHOW')s.activeNoShowClaim=request;else s.activeResolutionRequest=request;
  expect(secondPolicy(s,at('12:12:59')).writable).toBe(true);expect(secondPolicy(s,at('12:13:00')).writable).toBe(false);
});
it('keeps writing permitted after a persisted PENDING mutual completion elapses, without synthesizing its outcome',()=>{
  // Backend (deployed and upcoming) accepts the next message and times the request out itself.
  const s=secondFixture(), request={id:'r',type:'MUTUAL_COMPLETION' as const,requesterUserId:'me',responderUserId:'them',status:'PENDING' as const,createdAt:s.serverTime,expiresAt:'2026-11-13T12:13:00Z',referenceMessageId:null};
  s.activeResolutionRequest=request;s.canRequestMutualCompletion=false;s.canClaimPartnerInactivity=false;
  expect(secondPolicy(s,at('12:12:59'))).toMatchObject({writable:true,expiredCompletion:false,completion:false});
  expect(secondPolicy(s,at('12:13:00'))).toMatchObject({writable:true,expiredCompletion:true,completion:false,inactivity:false,pending:{status:'PENDING'}});
  expect(secondPolicy(s,at('14:00:00'))).toMatchObject({writable:false,expired:true});
});
it('keeps capabilities authoritative and waits for cooldown reconciliation',()=>{
  const s=secondFixture(); expect(secondPolicy(s,at('12:12:00')).completion).toBe(true);
  s.canRequestMutualCompletion=false;expect(secondPolicy(s,at('12:12:00')).completion).toBe(false);
  s.canRequestMutualCompletion=true;s.mutualCompletionCooldownUntil='2026-11-13T12:13:00Z';expect(secondPolicy(s,at('12:14:00')).completion).toBe(false);
});
it('validates the complete status roundtrip',()=>{const s:SecondStatus=secondFixture();expect(parseSecondStatus(s,'connection',['me','them'])).toEqual(s);});
const metadata=(s=secondFixture())=>({id:'c',matchId:'m',connectionId:'connection',chatType:'SECOND_CHAT',status:s.chatStatus,timeoutAt:s.absoluteExpiresAt,expiresAt:s.absoluteExpiresAt,endedAt:null,readOnlyUntil:null});
it('parses optional consolidated chat metadata and distinguishes absence',()=>{
  expect(parseSecondStatus({...secondFixture(),chatMetadata:metadata()},'connection',['me','them']).chatMetadata).toEqual(metadata());
  const {chatMetadata:_omitted,...older}=secondFixture();
  expect(parseSecondStatus(older,'connection',['me','them']).chatMetadata).toBeNull();
  expect(parseSecondStatus({...secondFixture(),chatMetadata:null},'connection',['me','them']).chatMetadata).toBeNull();
});
it.each([
  ['non-object','c'],['array',[]],['foreign chat',{id:'other'}],['empty id',{id:''}],['missing match',{matchId:undefined}],['unknown type',{chatType:'GROUP'}],
  ['unknown status',{status:'PAUSED'}],['missing timeout',{timeoutAt:undefined}],['malformed expiry',{expiresAt:'2026-11-13'}],['malformed end',{endedAt:7}],['malformed retention',{readOnlyUntil:'later'}],
])('rejects malformed consolidated metadata (%s)',(_,patch)=>{
  const value=Array.isArray(patch)||typeof patch==='string'?patch:{...metadata(),...patch};
  expect(()=>parseSecondStatus({...secondFixture(),chatMetadata:value},'connection',['me','them'])).toThrow();
});
// B1-W: Backend projects an elapsed MUTUAL_COMPLETION that is still persisted as PENDING (until a write or
// the lifecycle job times it out) as non-blocking, and computes the capability booleans for it.
const completionRequest=(requesterUserId:'me'|'them',expiresAt:string)=>({id:'r',type:'MUTUAL_COMPLETION' as const,requesterUserId,responderUserId:requesterUserId==='me'?'them':'me',status:'PENDING' as const,createdAt:'2026-11-13T12:10:00Z',expiresAt,referenceMessageId:null});
it.each(['them','me'] as const)('offers authoritative capabilities beside an elapsed PENDING completion requested by %s',requester=>{
  const s={...secondFixture(),serverTime:'2026-11-13T12:13:00Z',activeResolutionRequest:completionRequest(requester,'2026-11-13T12:13:00Z'),
    canRequestMutualCompletion:true,canClaimPartnerInactivity:true,inactivityClaimableAt:'2026-11-13T12:12:00Z',inactivityClosesAt:'2026-11-13T12:20:00Z',lastMessageSenderId:'me'};
  // The boundary is inclusive, as in Backend (`expiresAt <= serverTime`).
  expect(secondPolicy(s,at('12:13:00'))).toMatchObject({completion:true,inactivity:true,writable:true,expiredCompletion:true,pending:{type:'MUTUAL_COMPLETION'}});
  // Authoritative false stays false; no local elapsed timer turns it on.
  expect(secondPolicy({...s,canRequestMutualCompletion:false,canClaimPartnerInactivity:false},at('12:19:00'))).toMatchObject({completion:false,inactivity:false});
});
it('keeps a live PENDING completion blocking even if a contradictory snapshot reports capabilities',()=>{
  const s={...secondFixture(),serverTime:'2026-11-13T12:12:59Z',activeResolutionRequest:completionRequest('them','2026-11-13T12:13:00Z'),canRequestMutualCompletion:true,canClaimPartnerInactivity:true,inactivityClosesAt:'2026-11-13T12:20:00Z'};
  // Judged at the snapshot's serverTime: local time passing expiresAt does not unblock it without a fresh read.
  expect(secondPolicy(s,at('12:12:59'))).toMatchObject({completion:false,inactivity:false});
  expect(secondPolicy(s,at('12:14:00'))).toMatchObject({completion:false,inactivity:false,expiredCompletion:true,writable:true});
});
it.each(['PARTNER_INACTIVITY','PARTNER_NO_SHOW'] as const)('keeps completion and inactivity hidden beside a pending or elapsed %s claim',type=>{
  const s={...secondFixture(),serverTime:'2026-11-13T12:14:00Z',canRequestMutualCompletion:true,canClaimPartnerInactivity:true,inactivityClosesAt:'2026-11-13T12:20:00Z'};
  const claim={id:'r',type,requesterUserId:'them',responderUserId:'me',status:'PENDING' as const,createdAt:'2026-11-13T12:12:00Z',expiresAt:'2026-11-13T12:13:00Z',referenceMessageId:null};
  if(type==='PARTNER_INACTIVITY'){
    // Backend reports both booleans false beside an inactivity claim; Web stays conservative even when they contradict it.
    s.activeResolutionRequest=claim;
    expect(secondPolicy(s,at('12:12:30'))).toMatchObject({completion:false,inactivity:false});
    expect(secondPolicy(s,at('12:14:00'))).toMatchObject({completion:false,inactivity:false,writable:false});
  } else {
    // A no-show claim is reported separately and only fences writes once elapsed; capabilities stay Backend-owned.
    s.activeNoShowClaim=claim;
    expect(secondPolicy(s,at('12:12:30'))).toMatchObject({noShow:false,writable:true});
    expect(secondPolicy(s,at('12:14:00'))).toMatchObject({writable:false});
  }
});
it('restores the proposal only from a fresh eligible snapshot at the exact cooldown boundary',()=>{
  const s={...secondFixture(),canRequestMutualCompletion:false,mutualCompletionCooldownUntil:'2026-11-13T12:13:00Z'};
  expect(secondPolicy(s,at('12:12:59')).completion).toBe(false);
  // The local cooldown elapsing alone is not eligibility.
  expect(secondPolicy(s,at('12:13:00')).completion).toBe(false);
  // Backend stops projecting the cooldown at its boundary (`cooldownUntil.isAfter(now)`) and allows the request.
  const fresh={...s,serverTime:'2026-11-13T12:13:00Z',canRequestMutualCompletion:true,mutualCompletionCooldownUntil:null};
  expect(secondPolicy(fresh,at('12:13:00')).completion).toBe(true);
  // A contradictory snapshot (capability with a projected cooldown) stays conservative.
  expect(secondPolicy({...fresh,mutualCompletionCooldownUntil:'2026-11-13T12:13:01Z'},at('12:13:00')).completion).toBe(false);
});
it('fences capabilities at terminal and inactivity deadlines without synthesizing an outcome',()=>{
  const s={...secondFixture(),canClaimPartnerInactivity:true,inactivityClosesAt:'2026-11-13T12:20:00Z'};
  expect(secondPolicy(s,at('12:19:59'))).toMatchObject({completion:true,inactivity:true});
  expect(secondPolicy(s,at('12:20:00'))).toMatchObject({completion:true,inactivity:false,writable:false});
  expect(secondPolicy(s,at('14:00:00'))).toMatchObject({completion:false,inactivity:false,expired:true});
  expect(s.chatStatus).toBe('ACTIVE');
});
it('rejects metadata for a chat the same status has not materialized',()=>{
  expect(()=>parseSecondStatus({...secondFixture(),chatId:null,chatStatus:null,chatMetadata:metadata()},'connection',['me','them'])).toThrow();
});
