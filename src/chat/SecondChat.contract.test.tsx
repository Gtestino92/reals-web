import { StrictMode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../auth/api';
import { SecondChat } from './SecondChat';
import { SecondChatEntryIntent, SecondChatSession } from './SecondChatSession';
import { messageFixture } from './fixtures';
import { secondChatResponse, secondHarness } from './secondFixtures';

const joins = (h: ReturnType<typeof secondHarness>) => h.request.mock.calls.filter(c => c[0].endsWith('/join'));

it('loads backend ChatResponse without partner through explicit entry, messages and both participants joining', async () => {
  const a = secondHarness(), b = secondHarness();
  b.controller.snapshot = { ...b.controller.snapshot, account: { id: 'them', status: 'ACTIVE' } };
  for (const h of [a,b]) Object.assign(h.status,{ chatId:null, chatStatus:null, canJoin:true, myAttendanceStatus:'PENDING', myJoinedAt:null, partnerAttendanceStatus:'PENDING', partnerJoinedAt:null, conversationStartedAt:null });
  const first = new SecondChatSession(a.controller,'connection','m','me','Nombre de Home');
  const second = new SecondChatSession(b.controller,'connection','m','them','Otro nombre');
  expect(secondChatResponse()).not.toHaveProperty('partner');
  await first.refresh();
  expect(joins(a)).toHaveLength(0);
  await first.openFromUserAction(new SecondChatEntryIntent(a.controller,'connection','m'));
  expect(first.getSnapshot()).toMatchObject({blocked:false,error:'',partnerId:'them',partnerName:'Nombre de Home',status:{myAttendanceStatus:'LATE',partnerAttendanceStatus:'PENDING'}});
  Object.assign(b.status,{chatId:'c',chatStatus:'ACTIVE',partnerAttendanceStatus:'LATE',partnerJoinedAt:a.status.myJoinedAt});
  await second.openFromUserAction(new SecondChatEntryIntent(b.controller,'connection','m'));
  Object.assign(a.status,{partnerAttendanceStatus:'LATE',partnerJoinedAt:b.status.myJoinedAt});
  const message = messageFixture('1','them');
  a.messages.push(message); b.messages.push(message);
  await first.refresh(); await second.refresh();
  for (const session of [first,second]) {
    expect(session.getSnapshot()).toMatchObject({blocked:false,error:'',messages:[message],status:{myAttendanceStatus:'LATE',partnerAttendanceStatus:'LATE'}});
    expect(session.rules.writable).toBe(true);
  }
  expect(joins(a)).toHaveLength(1); expect(joins(b)).toHaveLength(1);
  expect(a.request.mock.calls.map(c=>c[0])).toContain('/chats/c/messages?limit=500');
});

it.each(['id','matchId','connectionId','chatType'] as const)('still rejects ChatResponse with incorrect %s', async field => {
  const h=secondHarness(), base=h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => args[0]==='/chats/c' ? {...secondChatResponse(),[field]:'foreign'} : base(...args));
  const session=new SecondChatSession(h.controller,'connection','m','me');await session.refresh();
  expect(session.getSnapshot()).toMatchObject({blocked:true,diagnostic:{stage:'chat',kind:'invalid',httpStatus:0},messages:[]});
});

it.each(['chat','messages'] as const)('preserves confirmed JOIN across subsequent %s failure and never replays it', async stage => {
  const h=secondHarness(),base=h.request.getMockImplementation()!;
  Object.assign(h.status,{chatId:null,chatStatus:null,canJoin:true,myAttendanceStatus:'PENDING',myJoinedAt:null});
  let joined=false,fail=true;
  h.request.mockImplementation(async (...args) => {
    if(args[0].endsWith('/join')) { const result=await base(...args);joined=true;return result; }
    if(joined && fail && (stage==='chat'?args[0]==='/chats/c':args[0].includes('/messages?'))) {
      return {invalid:'private payload must not be retained'};
    }
    return base(...args);
  });
  const session=new SecondChatSession(h.controller,'connection','m','me');
  const intent=new SecondChatEntryIntent(h.controller,'connection','m');await session.openFromUserAction(intent);
  expect(session.getSnapshot()).toMatchObject({blocked:true,busy:false,status:{myAttendanceStatus:'LATE',canJoin:false},diagnostic:{stage,kind:'invalid',httpStatus:0}});
  await session.join();expect(joins(h)).toHaveLength(1);
  fail=false;await session.refresh(true);await session.join();await session.openFromUserAction(intent);
  expect(session.getSnapshot()).toMatchObject({blocked:false,error:'',diagnostic:null});expect(joins(h)).toHaveLength(1);
});

it('validates malformed JOIN results and reconciles committed attendance without replay', async () => {
  const h=secondHarness(),base=h.request.getMockImplementation()!;
  Object.assign(h.status,{canJoin:true,myAttendanceStatus:'PENDING'});
  h.request.mockImplementation(async (...args) => { const result=await base(...args);return args[0].endsWith('/join')?{}:result; });
  const session=new SecondChatSession(h.controller,'connection','m','me');
  await session.openFromUserAction(new SecondChatEntryIntent(h.controller,'connection','m'));
  expect(session.getSnapshot()).toMatchObject({blocked:false,status:{myAttendanceStatus:'LATE'},diagnostic:{stage:'action',kind:'invalid',httpStatus:0}});
  await session.join();
  expect(session.getSnapshot().diagnostic).toBeNull();
  expect(joins(h)).toHaveLength(1);
});

it.each(['Nombre <seguro>',null,'   '])('keeps Home name as React text through StrictMode, or falls back safely: %s', async name => {
  const h=secondHarness();
  render(<StrictMode><SecondChat controller={h.controller} connectionId="connection" matchId="m" partnerName={name} onHome={vi.fn()}/></StrictMode>);
  // The restrained loading state and the initialized chat both render the name as React text in a single heading.
  expect(await screen.findByRole('textbox',{name:'Mensaje'})).toBeEnabled();expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('heading',{name:name?.trim() || 'Segundo chat',level:2})).toBeVisible();
});

it('shows a connection error and enables retry after a 503 without disclosing private data', async () => {
  const h=secondHarness(),base=h.request.getMockImplementation()!;
  h.request.mockImplementation(async (...args) => { if(args[0]==='/chats/c')throw new ApiError('backend',503,'SECRET_CODE',{message:'private message, token or URL'});return base(...args); });
  render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={vi.fn()}/>);
  const alert=await screen.findByRole('alert');expect(alert).toHaveTextContent('No pudimos actualizar el chat. Revisá tu conexión y usá Reintentar.');
  expect(alert).not.toHaveTextContent(/SECRET_CODE|private message|token|URL/);
  expect(screen.getByRole('button',{name:'Reintentar'})).toBeEnabled();
});
it.each(['retained','unavailable','conflicting','ended-active'] as const)('reconciles %s closure observed between JOIN and history',async outcome=>{
 const h=secondHarness(), base=h.request.getMockImplementation()!;
 Object.assign(h.status,{chatId:null,chatStatus:'AVAILABLE',canJoin:true,myAttendanceStatus:'PENDING'});
 const session=new SecondChatSession(h.controller,'connection','m','me');
 const message=messageFixture('7','them');
 h.messages.push(message);
 let detailSeen=false, release!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 h.request.mockImplementation(async(...args)=>{
   if(args[0]==='/chats/c'){
     detailSeen=true;
     const closed={...h.status,chatStatus:'FINISHED' as const,endedAt:h.status.serverTime,
       readOnlyUntil:outcome==='retained'?h.status.absoluteExpiresAt:null};
     if(outcome==='ended-active')return {...secondChatResponse(closed),status:'ACTIVE'};
     if(outcome!=='conflicting')Object.assign(h.status,closed);
     return secondChatResponse(closed);
   }
   if(detailSeen && args[0].endsWith('/status'))await held;
   return base(...args);
 });
 const historyReads=()=>h.request.mock.calls.filter(([url])=>url.includes('/messages?'));
 const entry=session.openFromUserAction(new SecondChatEntryIntent(h.controller,'connection','m'));
 await vi.waitFor(()=>expect(historyReads()[0]?.[1]?.aborted).toBe(true));
 expect(session.canSendText).toBe(false);
 expect(session.getSnapshot().historyReady).toBe(false);
 expect(historyReads()).toHaveLength(1);
 expect(session.getSnapshot().messages).toEqual([]);
 h.messages.splice(0,1,messageFixture('8','them'));
 release();await entry;
 expect(joins(h)).toHaveLength(1);
 expect(h.request.mock.calls.filter(([url])=>url.endsWith('/status'))).toHaveLength(2);
 expect(session.canSendText).toBe(false);
 expect(session.getSnapshot().status?.myAttendanceStatus).toBe('LATE');
 if(outcome==='retained'){
   expect(historyReads()).toHaveLength(2);
   expect(session.getSnapshot()).toMatchObject({blocked:false,status:{chatStatus:'FINISHED'},messages:[messageFixture('8','them')]});
 }else{
   expect(session.getSnapshot()).toMatchObject({historyReady:false,blocked:outcome!=='unavailable',messages:[]});
   expect(historyReads()).toHaveLength(1);
 }
});
it('keeps terminal-unavailable delivery until the user explicitly leaves with uncertainty feedback',async()=>{
 const h=secondHarness(), base=h.request.getMockImplementation()!, home=vi.fn();
 const session=new SecondChatSession(h.controller,'connection','m','me');
 await session.refresh();
 h.request.mockImplementation(async(...args)=>{
   if(args[2]==='POST'){
     Object.assign(h.status,{chatStatus:'CLOSED',endedAt:h.status.serverTime,readOnlyUntil:null});
     throw new ApiError('network');
   }
   return base(...args);
 });
 await session.send('Hola',null);
 const outgoing=session.getSnapshot().deliveries[0];
 expect(outgoing?.phase).toBe('uncertain');
 render(<SecondChat controller={h.controller} connectionId="connection" matchId="m" onHome={home} restoredSession={session}/>);
 const leave=await screen.findByRole('button',{name:'Volver a Inicio'});
 const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
 try {
   fireEvent.click(leave);
   expect(confirm).toHaveBeenCalledWith(expect.stringContaining('No pudimos confirmar la entrega'));
   expect(home).not.toHaveBeenCalled();
   expect(session.getSnapshot().deliveries[0]).toBe(outgoing);
   fireEvent.click(leave);
   expect(home).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('No pudimos confirmar la entrega'), expect.objectContaining({ connectionId: 'connection', matchId: 'm', account: 'me' }));
 } finally {confirm.mockRestore();}
});
