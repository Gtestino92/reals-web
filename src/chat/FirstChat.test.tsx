import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FirstChat } from './FirstChat';
import { chatFixture, controllerFixture, messageFixture } from './fixtures';
import type { Message } from './contracts';
import { admittedAudioFixture } from './audio.test-support';
let controller:ReturnType<typeof controllerFixture>, chat:ReturnType<typeof chatFixture>, messages:Message[];
let home:ReturnType<typeof vi.fn<(message?:string)=>void>>;
beforeEach(()=>{
  vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true})));
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
  vi.spyOn(HTMLMediaElement.prototype,'load').mockImplementation(()=>{});
  controller=controllerFixture();chat=chatFixture();messages=[messageFixture()];home=vi.fn();
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}});
  vi.spyOn(controller,'request').mockImplementation(async(path,_signal,method='GET',body,access)=>{
    access?.('ALLOWED');
    if(path==='/matches/m')return {id:'m',userAId:'me',userBId:'them',state:'CHAT_ACTIVE'};
    if(path==='/matches/m/chat')return chat;
    if(path.endsWith('/exit-requests'))return [];
    if(path.startsWith('/chats/c/messages?'))return [...messages];
    if(path==='/chats/c/messages'&&method==='POST'){const m={...messageFixture(String(messages.length+1),'me'),...(body as {content:string;clientMessageId:string})};messages.push(m);return m;}
    return {};
  });
});
afterEach(()=>vi.unstubAllGlobals());
const mount=()=>render(<StrictMode><FirstChat controller={controller} matchId="m" chatId="c" onHome={home}/></StrictMode>);
const ready=async()=>{await screen.findByRole('heading',{name:'María'});await waitFor(()=>expect(screen.getByRole('textbox',{name:'Mensaje'})).toBeEnabled());};
it('keeps the confirmed contact range and its popup mounted across ordinary tab switches', async () => {
  Object.assign(chat, { sharedContactRange: 'ONE_TO_FIVE' });
  mount();
  await ready();
  const indicator = screen.getByRole('button', { name: 'Entre 1 y 5 contactos en común' });
  fireEvent.click(indicator);
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  for (let cycle = 0; cycle < 2; cycle++) {
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(indicator).toBeInTheDocument();
    let complete!: (value: unknown) => void;
    vi.mocked(controller.request).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(indicator).toBeVisible();
    await act(async () => complete({ id: 'm', userAId: 'me', userBId: 'them', state: 'CHAT_ACTIVE' }));
    expect(indicator).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Ambas personas eligieron/)).toBeVisible();
  }
  fireEvent(window, new Event('pagehide'));
  expect(indicator).not.toBeInTheDocument();
});
it('works under StrictMode and renders safe chronological messages without photos',async()=>{messages[0]!.content='<img src=x onerror=bad>';mount();await ready();expect(screen.getByText('<img src=x onerror=bad>')).toBeVisible();expect(document.querySelector('img')).toBeNull();expect(screen.getByRole('list',{name:'Mensajes'})).toBeVisible();});
it('clears the submitted draft and preserves the next draft on incoming polling',async()=>{mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'¡Hola!'}});fireEvent.click(screen.getByRole('button',{name:'Enviar mensaje'}));await waitFor(()=>expect(input).toHaveValue(''));fireEvent.change(input,{target:{value:'Nuevo borrador'}});messages.push(messageFixture('3'));fireEvent(window,new Event('online'));await waitFor(()=>expect(screen.getAllByText('Hola, ¿cómo estás?')).toHaveLength(2));expect(input).toHaveValue('Nuevo borrador');});
it('uses immutable question identity for direct replies',async()=>{mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Responder pregunta'}));fireEvent.change(screen.getByRole('textbox',{name:'Mensaje'}),{target:{value:'La música'}});fireEvent.click(screen.getByRole('button',{name:'Enviar mensaje'}));await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/messages',expect.any(AbortSignal),'POST',expect.objectContaining({replyTo:{type:'GUIDANCE_QUESTION',targetId:'question-1'}})));});
it('replies to incoming messages without embedding a nested quote',async()=>{mount();await ready();fireEvent.click(screen.getByRole('button',{name:/^Responder mensaje de/}));fireEvent.change(screen.getByRole('textbox',{name:'Mensaje'}),{target:{value:'Bien'}});fireEvent.click(screen.getByRole('button',{name:'Enviar mensaje'}));await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/messages',expect.any(AbortSignal),'POST',expect.objectContaining({replyTo:{type:'MESSAGE',targetId:'1'}})));});
it('decision-only shows native choices and hides ordinary conversation controls',async()=>{
  chat.partnerDecision='APPROVED';mount();await screen.findByRole('heading',{name:'María'});await waitFor(()=>expect(screen.getByRole('button',{name:'Aprobar'})).toBeEnabled());
  expect(screen.queryByRole('textbox',{name:'Mensaje'})).toBeNull();expect(screen.queryByRole('button',{name:'Aprobar chat'})).toBeNull();expect(screen.getByRole('button',{name:'No aprobar'})).toBeEnabled();
  expect(screen.getByText('María aprobó el chat.')).toBeVisible();expect(screen.getByText('El chat está pausado mientras decidís. ¿Querés aprobar también?')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));expect(screen.queryByRole('menuitem',{name:'Salida consensuada'})).toBeNull();expect(screen.queryByRole('menuitem',{name:'Rechazar chat'})).toBeNull();expect(screen.getByRole('menuitem',{name:'Reportar por seguridad'})).toBeEnabled();expect(screen.getByRole('menuitem',{name:'Bloquear'})).toBeEnabled();
});
it('safety form requires valid details and sends reason and optional block',async()=>{mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));fireEvent.click(screen.getByRole('menuitem',{name:'Reportar por seguridad'}));expect(screen.getByRole('dialog')).toBeVisible();expect(screen.getByRole('button',{name:'Confirmar'})).toBeDisabled();fireEvent.change(screen.getByRole('textbox',{name:'Detalle'}),{target:{value:'Descripción del incidente'}});fireEvent.change(screen.getByRole('combobox',{name:'Motivo'}),{target:{value:'HARASSMENT'}});fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Confirmar'}));await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/safety-cancellations',expect.any(AbortSignal),'POST',{reason:'HARASSMENT',details:'Descripción del incidente',blockUser:true}));});
it('warns before leaving with an unsent draft',async()=>{vi.spyOn(window,'confirm').mockReturnValue(false);mount();await ready();fireEvent.change(screen.getByRole('textbox',{name:'Mensaje'}),{target:{value:'Sin enviar'}});fireEvent(window,new PopStateEvent('popstate'));expect(home).not.toHaveBeenCalled();expect(screen.getByRole('textbox',{name:'Mensaje'})).toHaveValue('Sin enviar');});
it('unmount aborts outstanding requests and removes the poller',async()=>{const view=mount();await ready();const signals=vi.mocked(controller.request).mock.calls.map(c=>c[1]);view.unmount();expect(signals.every(s=>s.aborted)).toBe(true);});
it('waiting guidance never displays an actionable next control',async()=>{chat.guidance.myNextRequested=true;mount();await ready();expect(screen.getByText('Esperando a María para continuar.')).toBeVisible();expect(screen.queryByRole('button',{name:'Otra pregunta'})).toBeNull();});
it('guidance completion is rendered from the snapshot',async()=>{chat.guidance.completed=true;mount();await ready();expect(screen.getByText('Etapa guiada completada.')).toBeVisible();});
it('shows message updates without moving focus out of composer',async()=>{mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});input.focus();messages.push(messageFixture('2'));await act(async()=>fireEvent(window,new Event('online')));expect(input).toHaveFocus();});

it('menu supports keyboard traversal, Escape, outside dismissal and focus restoration',async()=>{
  mount();await ready();const trigger=screen.getByRole('button',{name:'Opciones del chat'});
  expect(screen.queryByRole('button',{name:'Actualizar'})).toBeNull();expect(screen.queryByRole('button',{name:'Volver a Inicio'})).toBeNull();
  fireEvent.keyDown(trigger,{key:'ArrowDown'});expect(screen.getByRole('menuitem',{name:'Rechazar chat'})).toHaveFocus();
  fireEvent.keyDown(document.activeElement!,{key:'End'});expect(screen.getByRole('menuitem',{name:'Bloquear'})).toHaveFocus();
  fireEvent.keyDown(document.activeElement!,{key:'Escape'});expect(trigger).toHaveFocus();expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(trigger);fireEvent.pointerDown(screen.getByRole('textbox',{name:'Mensaje'}));expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.getByRole('heading',{name:'María'}).compareDocumentPosition(screen.getByRole('button',{name:'Aprobar chat'})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('button',{name:'Aprobar chat'}).compareDocumentPosition(trigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
it.each([
  ['Salida consensuada','/chats/c/exit-requests'],

  ['Bloquear','/matches/m/block'],
])('menu preserves confirmation and service for %s',async(label,path)=>{
  mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));fireEvent.click(screen.getByRole('menuitem',{name:label}));
  expect(screen.getByRole('dialog')).toBeVisible();expect(vi.mocked(controller.request).mock.calls.some(c=>c[0]===path&&c[2]==='POST')).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'Confirmar'}));await waitFor(()=>expect(vi.mocked(controller.request).mock.calls.some(c=>c[0]===path&&c[2]==='POST')).toBe(true));
});

it('toggles closed after pointer focus moves to trigger and can reopen under StrictMode',async()=>{
  mount();await ready();const trigger=screen.getByRole('button',{name:'Opciones del chat'});
  fireEvent.click(trigger);expect(screen.getByRole('menu')).toBeVisible();
  // fireEvent.click alone omits the browser focus transition preceding click.
  fireEvent.pointerDown(trigger);act(()=>trigger.focus());
  expect(screen.getByRole('menu')).toBeVisible();
  fireEvent.click(trigger);expect(screen.queryByRole('menu')).toBeNull();expect(trigger).toHaveAttribute('aria-expanded','false');
  fireEvent.click(trigger);expect(screen.getByRole('menu')).toBeVisible();
  fireEvent.keyDown(document.activeElement!,{key:'ArrowDown'});expect(screen.getByRole('menuitem',{name:'Salida consensuada'})).toHaveFocus();
  act(()=>trigger.focus());expect(screen.getByRole('menu')).toBeVisible();
  fireEvent.keyDown(trigger,{key:'Escape'});expect(screen.queryByRole('menu')).toBeNull();expect(trigger).toHaveFocus();
});
it('keeps focus moves inside the boundary open and dismisses focus leaving it',async()=>{
  mount();await ready();const trigger=screen.getByRole('button',{name:'Opciones del chat'});fireEvent.click(trigger);
  act(()=>trigger.focus());act(()=>screen.getByRole('menuitem',{name:'Bloquear'}).focus());expect(screen.getByRole('menu')).toBeVisible();
  act(()=>screen.getByRole('textbox',{name:'Mensaje'}).focus());expect(screen.queryByRole('menu')).toBeNull();
});
it('disabled menu actions cannot open a confirmation or send a mutation',async()=>{
  chat.inactivityExpiresAt=new Date(Date.now()-2000).toISOString();mount();await screen.findByRole('heading',{name:'María'});
  fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));const reject=screen.getByRole('menuitem',{name:'Rechazar chat'});
  expect(reject).toBeDisabled();fireEvent.click(reject);expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByRole('menu')).toBeVisible();
  expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
});

function swipe(target: Element) {
  for (const [type,x] of [['pointerdown',0],['pointermove',70],['pointerup',70]] as const) {
    const event=new MouseEvent(type,{bubbles:true,clientX:x,button:0});
    Object.defineProperties(event,{pointerId:{value:1},isPrimary:{value:true},pointerType:{value:'touch'}});fireEvent(target,event);
  }
}
it('swipes question and incoming audio with immutable direct target IDs',async()=>{
  Element.prototype.setPointerCapture=vi.fn();Element.prototype.hasPointerCapture=vi.fn(()=>false);
  messages[0]={...messageFixture(),messageType:'AUDIO',content:null,audio:{url:'https://example.test/audio',contentType:'audio/mp4',durationMillis:1000,sizeBytes:10}};
  mount();await ready();
  swipe(screen.getByRole('complementary',{name:'Conversación guiada'}).parentElement!);
  fireEvent.change(screen.getByRole('textbox',{name:'Mensaje'}),{target:{value:'Respuesta'}});fireEvent.click(screen.getByRole('button',{name:'Enviar mensaje'}));
  await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/messages',expect.any(AbortSignal),'POST',expect.objectContaining({replyTo:{type:'GUIDANCE_QUESTION',targetId:'question-1'}})));
  await waitFor(()=>expect(screen.getByRole('textbox',{name:'Mensaje'})).toBeEnabled());
  swipe(screen.getByLabelText('Mensaje de audio').closest('.reply-swipe')!);
  expect(screen.getByText('Mensaje de audio (0:01)')).toBeVisible();
  fireEvent.change(screen.getByRole('textbox',{name:'Mensaje'}),{target:{value:'Otra respuesta'}});fireEvent.click(screen.getByRole('button',{name:'Enviar mensaje'}));
  await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/messages',expect.any(AbortSignal),'POST',expect.objectContaining({replyTo:{type:'MESSAGE',targetId:'1'}})));
});
it('keeps incoming hearts outside bubbles and own received hearts passive',async()=>{
  messages=[{...messageFixture('1'),reactionType:'HEART'}, {...messageFixture('2','me'),reactionType:'HEART'}];
  mount();await ready();
  expect(screen.getByRole('img',{name:'Reaccionaste con corazón'}).closest('.chat-reaction-lane')).not.toBeNull();
  expect(screen.getByRole('img',{name:'María reaccionó con corazón'}).closest('.chat-message')).toBeNull();
  expect(screen.queryByRole('button',{name:/Reaccionar con/})).toBeNull();
  expect(screen.getAllByRole('button',{name:/Responder mensaje/})).toHaveLength(1);
});
it('locks a pending reaction and installs only the confirmed HEART response',async()=>{
  const original=vi.mocked(controller.request).getMockImplementation()!;
  let resolve: ((value:unknown)=>void) | undefined;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path.endsWith('/reaction')?new Promise(r=>{resolve=r;}):original(path,signal,method,body));
  mount();await ready();const heart=screen.getByRole('button',{name:'Reaccionar con corazón'});
  expect(heart.closest('.chat-message')).toBeNull();fireEvent.click(heart);fireEvent.click(heart);
  expect(screen.getByRole('img',{name:'Guardando corazón'})).toHaveAttribute('aria-busy','true');
  expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0].endsWith('/reaction'))).toHaveLength(1);
  const draft = screen.getByRole('textbox',{name:'Mensaje'});
  fireEvent.change(draft,{target:{value:'Mi borrador'}});
  fireEvent.click(screen.getByRole('button',{name:'Responder pregunta'}));
  expect(screen.getByLabelText('Respuesta seleccionada')).toBeVisible();
  expect(draft).toHaveFocus();
  expect(draft).toHaveValue('Mi borrador');
  messages[0]={...messages[0]!,reactionType:'HEART'};await act(async()=>resolve?.(messages[0]));
  expect(await screen.findByRole('img',{name:'Reaccionaste con corazón'})).toBeVisible();
});
it('cancels a question gesture when authoritative question identity changes',async()=>{
  Element.prototype.setPointerCapture=vi.fn();Element.prototype.hasPointerCapture=vi.fn(()=>false);
  mount();await ready();const old=screen.getByRole('complementary',{name:'Conversación guiada'}).parentElement!;
  for (const [type,x] of [['pointerdown',0],['pointermove',90]] as const) {
    const event=new MouseEvent(type,{bubbles:true,clientX:x,button:0});
    Object.defineProperties(event,{pointerId:{value:1},isPrimary:{value:true},pointerType:{value:'touch'}});fireEvent(old,event);
  }
  chat={...chat,guidance:{...chat.guidance,question:{...chat.guidance.question,instanceId:'question-2',text:'Nueva pregunta'}}};
  fireEvent(window,new Event('online'));await screen.findByText('Nueva pregunta');
  fireEvent.pointerUp(old);expect(screen.queryByRole('button',{name:'Quitar respuesta'})).toBeNull();
});
it('hides guidance and reply affordances in decision-only mode',async()=>{
  chat.partnerDecision='APPROVED';mount();await screen.findByRole('heading',{name:'María'});
  expect(screen.queryByRole('complementary',{name:'Conversación guiada'})).toBeNull();
  expect(screen.queryByRole('button',{name:/Responder mensaje|Responder pregunta/})).toBeNull();
  expect(screen.getByRole('button',{name:'Reaccionar con corazón'})).toBeDisabled();
});
it.each(['success','failure'] as const)('reaction %s never scrolls or inserts a loading row, near bottom or in older content',async outcome=>{
  const original=vi.mocked(controller.request).getMockImplementation()!;
  let complete: ((value:unknown)=>void) | undefined, fail: ((error:unknown)=>void) | undefined;
  let holdRead=false, resumeRead: (()=>void) | undefined;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>{
    if(path.endsWith('/reaction'))return new Promise((resolve,reject)=>{complete=resolve;fail=reject;});
    if(holdRead&&path==='/matches/m')return new Promise(resolve=>{resumeRead=()=>{holdRead=false;void original(path,signal,method,body).then(resolve);};});
    return original(path,signal,method,body);
  });
  mount();await ready();const list=screen.getByRole('list',{name:'Mensajes'}), bubble=list.querySelector('article');
  let position=outcome==='success'?675:100;
  const scroll=vi.fn((next:number)=>{position=next;});
  Object.defineProperties(list,{scrollTop:{configurable:true,get:()=>position,set:scroll},scrollHeight:{configurable:true,value:1000},clientHeight:{configurable:true,value:300}});
  fireEvent.scroll(list);
  fireEvent.click(screen.getByRole('button',{name:'Reaccionar con corazón'}));
  expect(screen.queryByText('Actualizando…')).toBeNull();
  await act(async()=>{if(outcome==='success'){messages[0]={...messages[0]!,reactionType:'HEART'};complete?.(messages[0]);}else {holdRead=true;fail?.(new TypeError('Synthetic network failure'));}});
  expect(scroll).not.toHaveBeenCalled();expect(list.querySelector('article')).toBe(bubble);
  if(outcome==='failure'){
    // The failure stays on its target: no global alert, no reconciliation read and no automatic resend.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Actualizando…')).toBeNull();
    const again=screen.getByRole('button',{name:'No pudimos guardar el corazón. Reaccionar con corazón'});
    expect(again).toBeEnabled();expect(resumeRead).toBeUndefined();
    expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0].endsWith('/reaction'))).toHaveLength(1);
    fireEvent.click(again);
    await act(async()=>{messages[0]={...messages[0]!,reactionType:'HEART'};complete?.(messages[0]);});
    expect(await screen.findByRole('img',{name:'Reaccionaste con corazón'})).toBeVisible();
    expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0].endsWith('/reaction'))).toHaveLength(2);
    expect(scroll).not.toHaveBeenCalled();
  }
});
it('renders a compact question with an accessible chevron using the existing progression action',async()=>{
  mount();await ready();const card=screen.getByRole('complementary',{name:'Conversación guiada'});
  expect(card).toHaveTextContent('Pregunta 1 de 3');expect(card).toHaveTextContent('¿Qué te inspira?');
  expect(card).not.toHaveTextContent('Sigan participando');expect(card).not.toHaveTextContent('Ya podés');
  const next=screen.getByRole('button',{name:'Otra pregunta'});expect(next.querySelector('svg')).not.toBeNull();expect(next).toHaveTextContent('');
  fireEvent.click(next);await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/guidance/next-request',expect.any(AbortSignal),'POST',undefined));
});
it.each(['ineligible','waiting','completed','unknown','final-null'] as const)('does not expose a progression control for %s guidance',async mode=>{
  if(mode==='ineligible')chat.guidance.canRequestNext=false;
  if(mode==='waiting')chat.guidance.myNextRequested=true;
  if(mode==='completed')chat.guidance.completed=true;
  if(mode==='unknown')chat.guidance.progressionAction='FUTURE_ACTION';
  if(mode==='final-null')Object.assign(chat.guidance,{questionOrdinal:3,progressionAction:null});
  mount();await ready();expect(screen.queryByRole('button',{name:'Otra pregunta'})).toBeNull();expect(screen.queryByRole('button',{name:'Finalizar preguntas'})).toBeNull();
  expect(screen.getByText('¿Qué te inspira?')).toBeVisible();
});
it('reserves the progression slot before eligibility without replacing the question', async () => {
  chat.guidance.canRequestNext = false;
  mount();
  await ready();

  const panel = screen.getByRole('complementary', { name: 'Conversación guiada' });
  const question = screen.getByText('¿Qué te inspira?');

  expect(panel).toHaveAttribute('data-progression-slot', 'next');
  expect(screen.queryByRole('button', { name: 'Otra pregunta' })).toBeNull();

  chat = { ...chat, guidance: { ...chat.guidance, canRequestNext: true } };
  fireEvent(window, new Event('online'));

  await screen.findByRole('button', { name: 'Otra pregunta' });
  expect(screen.getByRole('complementary', { name: 'Conversación guiada' })).toBe(panel);
  expect(screen.getByText('¿Qué te inspira?')).toBe(question);
  expect(panel).toHaveAttribute('data-progression-slot', 'next');
});

it('distinguishes completion from next and disables it while submitting',async()=>{
  Object.assign(chat.guidance,{questionOrdinal:3,progressionAction:'COMPLETE'});
  const original=vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path.endsWith('/guidance/next-request')?new Promise(()=>{}):original(path,signal,method,body));
  mount();await ready();const complete=screen.getByRole('button',{name:'Finalizar preguntas'});expect(complete.textContent?.trim()).toBe('Finalizar');expect(complete).not.toHaveTextContent('›');
  fireEvent.click(complete);expect(complete).toBeDisabled();fireEvent.click(complete);expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0].endsWith('/guidance/next-request'))).toHaveLength(1);
});
const enter=(input:HTMLElement,options:KeyboardEventInit={})=>fireEvent.keyDown(input,{key:'Enter',code:'Enter',...options});
it('desktop Enter sends the existing message reply once through the form',async()=>{
  mount();await ready();fireEvent.click(screen.getByRole('button',{name:/Responder mensaje de/}));
  const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Respuesta por teclado'}});
  expect(enter(input)).toBe(false);
  await waitFor(()=>expect(controller.request).toHaveBeenCalledWith('/chats/c/messages',expect.any(AbortSignal),'POST',expect.objectContaining({content:'Respuesta por teclado',replyTo:{type:'MESSAGE',targetId:'1'}})));
  expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0]==='/chats/c/messages')).toHaveLength(1);
});
it.each([{shiftKey:true},{isComposing:true},{keyCode:229},{code:''},{code:'Unidentified'}])('preserves native input instead of sending for %j',async options=>{
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Texto'}});
  expect(enter(input,options)).toBe(true);expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
});
it('tracks IME composition until it ends',async()=>{
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Texto'}});
  fireEvent.compositionStart(input);expect(enter(input)).toBe(true);expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
  fireEvent.compositionEnd(input);enter(input);await waitFor(()=>expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(true));
});
it.each(['','   ','invalid\t'])('does not submit empty or invalid text %j',async value=>{
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value}});enter(input);
  expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
});
it('keeps multiline Enter behavior for coarse/touch input capabilities regardless of width',async()=>{
  vi.stubGlobal('matchMedia',vi.fn(()=>({matches:false})));
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Texto'}});
  expect(enter(input)).toBe(true);expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
});
it('prevents duplicates from repeated Enter and simultaneous form submission while pending',async()=>{
  const original=vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path==='/chats/c/messages'&&method==='POST'?new Promise(()=>{}):original(path,signal,method,body));
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Una vez'}});
  enter(input,{repeat:true});expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
  enter(input);enter(input);fireEvent.submit(input.closest('form')!);
  expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0]==='/chats/c/messages')).toHaveLength(1);expect(input).toBeEnabled();fireEvent.change(input,{target:{value:'Siguiente borrador'}});expect(input).toHaveValue('Siguiente borrador');
});
it('never exposes text submission in decision-only mode',async()=>{
  chat.partnerDecision='APPROVED';mount();await screen.findByRole('button',{name:'Aprobar'});expect(screen.queryByRole('textbox',{name:'Mensaje'})).toBeNull();
  const hiddenInput=document.querySelector('textarea')!;fireEvent.change(hiddenInput,{target:{value:'No permitido'}});enter(hiddenInput);fireEvent.submit(hiddenInput.closest('form')!);expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST')).toBe(false);
});
it('keeps a labelled preview structurally above input and clearing it preserves typed text',async()=>{
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Mi borrador'}});
  fireEvent.click(screen.getByRole('button',{name:/Responder mensaje de/}));const preview=screen.getByRole('complementary',{name:'Respuesta seleccionada'});
  expect(within(preview).getByText('María')).toBeVisible();expect(preview.compareDocumentPosition(input)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(input).toHaveFocus();
  expect(preview.closest('form')).toBe(input.closest('form'));fireEvent.click(screen.getByRole('button',{name:'Quitar respuesta'}));expect(input).toHaveValue('Mi borrador');
  const send=screen.getByRole('button',{name:'Enviar mensaje'});expect(send.querySelector('svg')).not.toBeNull();expect(send.textContent).toBe('');
});
it('labels history citations by quoted author, never by the replying author',async()=>{
  messages=[{...messageFixture('1','them'),replyTo:{type:'MESSAGE',targetId:'x',previewText:'Texto mío',senderId:'me',messageType:'TEXT'}},
    {...messageFixture('2','me'),replyTo:{type:'MESSAGE',targetId:'y',previewText:'Texto de María',senderId:'them',messageType:'TEXT'}},
    {...messageFixture('3','me'),replyTo:{type:'GUIDANCE_QUESTION',targetId:'q',previewText:'Pregunta original'}},
    {...messageFixture('4','them'),replyTo:{type:'MESSAGE',targetId:'a',previewText:null,senderId:'me',messageType:'AUDIO'}},
    {...messageFixture('5','them'),replyTo:{type:'MESSAGE',targetId:'legacy',previewText:'Sin autor'}}];
  mount();await ready();const quotes=document.querySelectorAll('blockquote');
  expect(quotes[0]).toHaveTextContent('Vos');expect(quotes[1]).toHaveTextContent('María');expect(quotes[2]).toHaveTextContent('Pregunta');expect(quotes[3]).toHaveTextContent('Mensaje de audio');expect(quotes[4]).toHaveTextContent('Respuesta');expect(quotes[4]).not.toHaveTextContent('María');
});
it('keeps the text and quoted target on the uncertain row while the composer stays free',async()=>{
  const original=vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path==='/chats/c/messages'&&method==='POST'?Promise.reject(new TypeError('Synthetic failure')):original(path,signal,method,body));
  mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Responder pregunta'}));const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'<Respuesta pendiente>'}});enter(input);
  const status=await screen.findByText('Sin confirmar');const row=status.closest('li')!;
  // The intent owns its immutable payload and captured quote; the composer is released at admission.
  expect(row).toHaveTextContent('<Respuesta pendiente>');expect(row.querySelector('blockquote')).toHaveTextContent('Pregunta');
  expect(input).toHaveValue('');expect(screen.queryByRole('complementary',{name:'Respuesta seleccionada'})).toBeNull();
  expect(within(row).getByRole('button',{name:'Reintentar envío'})).toBeEnabled();expect(within(row).queryByRole('button',{name:'Editar borrador'})).toBeNull();
});

it.each(['guidance','reaction','message'] as const)('keeps global presentation stable during %s writes',async kind=>{
  const original=vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>method&&method!=='GET'?new Promise(()=>{}):original(path,signal,method,body));
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'});act(()=>input.focus());
  if(kind==='guidance')fireEvent.click(screen.getByRole('button',{name:'Otra pregunta'}));
  if(kind==='reaction')fireEvent.click(screen.getByRole('button',{name:'Reaccionar con corazón'}));
  if(kind==='message'){fireEvent.change(input,{target:{value:'Texto enviado'}});enter(input);}
  // A HEART is metadata and never holds lifecycle actions; guidance and ordinary delivery do.
  if(kind==='reaction')expect(screen.getByRole('button',{name:'Aprobar chat'})).toBeEnabled();
  else expect(screen.getByRole('button',{name:'Aprobar chat'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'Aprobar chat'})).toHaveClass('chat-stable-control');
  expect(screen.queryByText('Actualizando?')).toBeNull();expect(input).toBeEnabled();expect(input).toHaveFocus();
  if(kind==='guidance')expect(screen.getByRole('button',{name:'Otra pregunta'})).toHaveAttribute('aria-busy','true');
});
it('reply selection focuses input without asking the browser to scroll ancestors',async()=>{
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'}),focus=vi.spyOn(input,'focus');
  fireEvent.click(screen.getByRole('button',{name:'Responder pregunta'}));expect(focus).toHaveBeenCalledWith({preventScroll:true});
});
it('presents refreshed finite audio quota without replacing the text draft', async () => {
  vi.stubGlobal('MediaRecorder', Object.assign(function MediaRecorder() {}, { isTypeSupported: () => true }));
  const previous = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true, value: { getUserMedia: vi.fn() }
  });
  try {
    mount();
    await ready();
    expect(screen.getByText('Te quedan 2 audios disponibles.')).toBeVisible();

    const input = screen.getByRole('textbox', { name: 'Mensaje' });
    fireEvent.change(input, { target: { value: 'Borrador conservado' } });
    input.focus();

    chat.audioPolicy.remainingMessages = 1;
    fireEvent(window, new Event('online'));
    expect(await screen.findByText('Te queda 1 audio disponible.')).toBeVisible();
    expect(screen.queryByText('Te quedan 2 audios disponibles.')).toBeNull();
    expect(input).toHaveValue('Borrador conservado');
    expect(input).toHaveFocus();
    expect(vi.mocked(controller.request).mock.calls.some(c => c[2] === 'POST')).toBe(false);
  } finally {
    if (previous) Object.defineProperty(navigator, 'mediaDevices', previous);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
  }
});

it.each([true,false])('hides the quota notice only for a confirmed text send: %s',async success=>{
  Object.assign(chat.audioPolicy,{enabled:false,remainingMessages:0,unavailableReason:'LIMIT_REACHED'});
  const base=vi.mocked(controller.request).getMockImplementation()!;
  if(!success)vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path==='/chats/c/messages'&&method==='POST'?Promise.reject(new TypeError('Synthetic uncertain delivery')):base(path,signal,method,body));
  mount();await ready();expect(screen.getByRole('button',{name:'Ocultar aviso de audio'})).toBeVisible();
  const input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Mensaje de texto'}});fireEvent.click(screen.getByRole('button',{name:'Enviar mensaje'}));
  if(success){await waitFor(()=>expect(input).toHaveValue(''));expect(screen.queryByRole('button',{name:'Ocultar aviso de audio'})).toBeNull();}
  else {await screen.findByText('Sin confirmar');expect(input).toHaveValue('');expect(screen.getByRole('button',{name:'Ocultar aviso de audio'})).toBeVisible();}
  expect(screen.getByRole('button',{name:'Grabar audio'})).toBeDisabled();expect(screen.getByRole('button',{name:'Grabar audio'})).toHaveAccessibleDescription('Alcanzaste el límite de audios.');
});
it.each(['approve','reject'] as const)('submits normal %s directly and rejects double clicks',async kind=>{
  const base=vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path==='/matches/m/chat-decision'?new Promise(()=>{}):base(path,signal,method,body));
  mount();await ready();let button:HTMLElement;
  if(kind==='approve')button=screen.getByRole('button',{name:'Aprobar chat'});
  else {fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));button=screen.getByRole('menuitem',{name:'Rechazar chat'});}
  fireEvent.click(button);fireEvent.click(button);expect(screen.queryByRole('dialog')).toBeNull();
  const writes=vi.mocked(controller.request).mock.calls.filter(c=>c[0]==='/matches/m/chat-decision');expect(writes).toHaveLength(1);expect(writes[0]?.[3]).toEqual({decision:kind==='approve'?'APPROVED':'REJECTED'});
  expect(screen.queryByText('Actualizando…')).toBeNull();expect(screen.getByRole('button',{name:kind==='approve'?'Aprobando…':'Rechazando…'})).toBeDisabled();
});
it.each(['Aprobar','No aprobar'])('uses the existing API directly from decision-only %s',async name=>{
  chat.partnerDecision='APPROVED';const base=vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path==='/matches/m/chat-decision'?new Promise(()=>{}):base(path,signal,method,body));
  mount();await screen.findByRole('button',{name});await waitFor(()=>expect(screen.getByRole('button',{name})).toBeEnabled());const button=screen.getByRole('button',{name});fireEvent.click(button);fireEvent.click(button);
  expect(screen.queryByRole('dialog')).toBeNull();expect(screen.getByRole('button',{name:'Aprobar'})).toBeDisabled();expect(screen.getByRole('button',{name:'No aprobar'})).toBeDisabled();
  expect(vi.mocked(controller.request).mock.calls.filter(c=>c[0]==='/matches/m/chat-decision')).toHaveLength(1);expect(controller.request).toHaveBeenCalledWith('/matches/m/chat-decision',expect.any(AbortSignal),'POST',{decision:name==='Aprobar'?'APPROVED':'REJECTED'});
});
it('preserves history and unsent text when the partner approves during an open ordinary exit dialog',async()=>{
  mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'}),list=screen.getByRole('list',{name:'Mensajes'}),message=document.querySelector('.chat-message');fireEvent.change(input,{target:{value:'Borrador conservado'}});
  fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));fireEvent.click(screen.getByRole('menuitem',{name:'Salida consensuada'}));expect(screen.getByRole('dialog')).toBeVisible();
  chat={...chat,partnerDecision:'APPROVED'};fireEvent(window,new Event('online'));await screen.findByText('María aprobó el chat.');
  expect(screen.queryByRole('dialog')).toBeNull();expect(screen.queryByRole('textbox',{name:'Mensaje'})).toBeNull();expect(input).toHaveValue('Borrador conservado');expect(input.closest('form')).toHaveAttribute('hidden');
  expect(screen.getByRole('list',{name:'Mensajes'})).toBe(list);expect(document.querySelector('.chat-message')).toBe(message);expect(screen.getByRole('heading',{name:'María aprobó el chat.'})).toHaveFocus();
  const unload=new Event('beforeunload',{cancelable:true});fireEvent(window,unload);expect(unload.defaultPrevented).toBe(true);
});
it('keeps an existing safety report draft open when the partner approves',async()=>{
  mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));fireEvent.click(screen.getByRole('menuitem',{name:'Reportar por seguridad'}));const dialog=screen.getByRole('dialog'),details=screen.getByRole('textbox',{name:'Detalle'});fireEvent.change(details,{target:{value:'Reporte pendiente'}});
  chat={...chat,partnerDecision:'APPROVED'};fireEvent(window,new Event('online'));await screen.findByText('María aprobó el chat.');expect(screen.getByRole('dialog')).toBe(dialog);expect(details).toHaveValue('Reporte pendiente');
});
it('closes stale overflow contents and retains focus on the trigger after a partner decision',async()=>{
  mount();await ready();const trigger=screen.getByRole('button',{name:'Opciones del chat'});fireEvent.click(trigger);chat={...chat,partnerDecision:'APPROVED'};fireEvent(window,new Event('online'));await screen.findByText('María aprobó el chat.');
  expect(screen.queryByRole('menu')).toBeNull();expect(trigger).toHaveFocus();fireEvent.click(trigger);expect(screen.queryByRole('menuitem',{name:'Rechazar chat'})).toBeNull();
});
it('quiet foreground reconciliation preserves chat nodes, focus and the draft',async()=>{
  mount();await ready();const root=screen.getByRole('region',{name:'Primer chat'}),input=screen.getByRole('textbox',{name:'Mensaje'});fireEvent.change(input,{target:{value:'Sigo escribiendo'}});act(()=>input.focus());
  const base=vi.mocked(controller.request).getMockImplementation()!;let finish:((value:unknown)=>void)|undefined;
  vi.mocked(controller.request).mockImplementation((path,signal,method,body)=>path==='/matches/m'?new Promise(r=>{finish=r;}):base(path,signal,method,body));fireEvent(document,new Event('visibilitychange'));
  expect(input).toHaveFocus();expect(input).toHaveValue('Sigo escribiendo');expect(screen.getByRole('region',{name:'Primer chat'})).toBe(root);expect(screen.queryByText('Actualizando…')).toBeNull();
  await act(async()=>finish?.({id:'m',userAId:'me',userBId:'them',state:'CHAT_ACTIVE'}));expect(input).toHaveFocus();expect(screen.getByRole('region',{name:'Primer chat'})).toBe(root);
});
it.each(['decision','terminal'])('retires an audio draft without uploading on %s',async transition=>{
  let recorder:Recorder|undefined;const stop=vi.fn();
  class Recorder {static isTypeSupported=()=>true;state='inactive';mimeType='audio/mp4';ondataavailable:((event:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;
    constructor(){recorder=this;}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([admittedAudioFixture()])});this.onstop?.();}}
  vi.stubGlobal('MediaRecorder',Recorder);Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({getTracks:()=>[{stop}]})}});
  const read=vi.spyOn(Blob.prototype,'arrayBuffer').mockResolvedValue(admittedAudioFixture());
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=> 'blob:synthetic-draft')});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
  try {const view=mount();await ready();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');expect(recorder).toBeDefined();fireEvent.click(screen.getByRole('button',{name:'Detener'}));await screen.findByLabelText('Vista previa del audio');
    if (transition === 'terminal') {
      chat = {...chat,status:'ABANDONED'};
      fireEvent(window,new Event('online'));
      await waitFor(() => expect(home).toHaveBeenCalledWith('El chat se cerró por inactividad.',true));
      view.unmount();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-draft');
      expect(vi.mocked(controller.request).mock.calls.some(c=>c[0].endsWith('/audio-messages'))).toBe(false);
      return;
    }
    chat={...chat,partnerDecision:'APPROVED'};fireEvent(window,new Event('online'));await screen.findByText('María aprobó el chat.');expect(screen.getByRole('button',{name:'Aprobar'})).toBeDisabled();expect(screen.queryByRole('textbox',{name:'Mensaje'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Descartar borrador de audio'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Aprobar'})).toBeEnabled());expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-draft');expect(vi.mocked(controller.request).mock.calls.some(c=>c[0].endsWith('/audio-messages'))).toBe(false);
  } finally {read.mockRestore();Reflect.deleteProperty(navigator,'mediaDevices');}
});

it('never fetches or presents public location in first chat', async () => {
  const read = vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation(async (...args) => {
    const result = await read(...args);
    return args[0] === '/matches/m/chat' ? { ...chat, city: 'Buenos Aires', countryCode: 'AR' } : result;
  });
  mount(); await ready();
  expect(screen.queryByText(/Buenos Aires|Argentina/)).toBeNull();
  expect(document.querySelector('.public-profile-location')).toBeNull();
  expect(vi.mocked(controller.request).mock.calls.some(c => c[0].includes('/visual-profile') || c[0].includes('/reference/countries'))).toBe(false);
});

it('quotes the current guided question on a mouse double-click and sends only on explicit submit', async () => {
  mount(); await ready();
  const panel = screen.getByRole('complementary', { name: 'Conversación guiada' });
  Object.assign(panel.parentElement!, { setPointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => false) });
  const target = panel.querySelector('.chat-guidance-copy')!;
  for (const detail of [1, 2]) {
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new MouseEvent(type, { bubbles: true, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: 'mouse' } });
      fireEvent(target, event);
    }
    fireEvent.click(target, { detail });
  }
  expect(screen.getByRole('button', { name: 'Quitar respuesta' })).toBeVisible();
  expect(controller.request).not.toHaveBeenCalledWith('/chats/c/messages', expect.any(AbortSignal), 'POST', expect.anything());
  fireEvent.change(screen.getByRole('textbox', { name: 'Mensaje' }), { target: { value: 'Mi respuesta' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar mensaje' }));
  await waitFor(() => expect(controller.request).toHaveBeenCalledWith('/chats/c/messages', expect.any(AbortSignal), 'POST', expect.objectContaining({ replyTo: { type: 'GUIDANCE_QUESTION', targetId: 'question-1' } })));
});

it('withdraws the playing reply target on resume and keeps the draft and own player mounted', async () => {
  const media = { url:'https://media.example.test/audio', contentType:'audio/mp4', durationMillis:1000, sizeBytes:10 };
  messages.splice(0, messages.length,
    {...messageFixture('1'), messageType:'AUDIO', content:null, audio:media},
    {...messageFixture('2','me'), messageType:'AUDIO', content:null, audio:media});
  const play = vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();
  mount(); await ready();
  const [partner, own] = screen.getAllByRole('button',{name:'Reproducir audio'});
  fireEvent.click(partner!);
  const element = document.querySelector('audio')!;
  fireEvent.playing(element);
  fireEvent.click(screen.getByRole('button',{name:/^Responder mensaje de/}));
  const input = screen.getByRole('textbox',{name:'Mensaje'});
  fireEvent.change(input,{target:{value:'Synthetic draft'}});
  const base = vi.mocked(controller.request).getMockImplementation()!;
  vi.mocked(controller.request).mockImplementation(async (...args) => {
    if (!args[4]) return base(...args);
    args[4]('RESTRICTED');
    return [];
  });
  fireEvent(window,new Event('online'));
  await waitFor(() => expect(element.isConnected).toBe(false));
  expect(element.getAttribute('src')).toBeNull();
  expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.contexts).toContain(element);
  expect(screen.queryByRole('button',{name:'Quitar respuesta'})).toBeNull();
  expect(input).toHaveValue('Synthetic draft');
  expect(screen.getByRole('button',{name:'Reproducir audio'})).toBe(own);
  expect(play).toHaveBeenCalledOnce();
});

it.each(['requester','responder'])('owns the paused presentation for the %s without replacing history or drafts', async role => {
  const base = vi.mocked(controller.request).getMockImplementation()!;
  const own = role === 'requester';
  let acknowledge!: () => void, release!: () => void;
  let pending = false;
  const exit = {id:'f135edf8-8788-4026-a4ce-57923237fe08',chatId:'c',requesterUserId:own?'me':'them',
    responderUserId:own?'them':'me',type:'MUTUAL_CANCEL',status:'PENDING',createdAt:new Date().toISOString()};
  chat.timeoutAt = new Date(Date.now()+55_000).toISOString();
  vi.mocked(controller.request).mockImplementation(async (...args) => {
    if (args[0].endsWith('/exit-requests')) {
      if (args[2] === 'POST') {
        await new Promise<void>(resolve => {acknowledge=resolve;});
        pending = true;
        return exit;
      }
      return pending ? [exit] : [];
    }
    if (pending && args[0].includes('/messages?')) await new Promise<void>(resolve => {release=resolve;});
    return base(...args);
  });
  mount(); await ready();
  const list = screen.getByRole('list',{name:'Mensajes'}), draft = screen.getByRole('textbox',{name:'Mensaje'});
  fireEvent.change(draft,{target:{value:'Borrador'}});
  if (own) {
    fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));
    expect(screen.queryByRole('menuitem',{name:'Salir unilateralmente'})).toBeNull();
    fireEvent.click(screen.getByRole('menuitem',{name:'Salida consensuada'}));
    fireEvent.click(screen.getByRole('button',{name:'Confirmar'}));
    expect(screen.getByRole('button',{name:'Solicitando salida…'})).toBeDisabled();
    expect(screen.queryByText('Conversación pausada')).toBeNull();
    await act(async () => acknowledge());
  } else {
    pending = true;
    fireEvent(window,new Event('online'));
  }
  await screen.findByRole('heading',{name:'Conversación pausada'});
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/El plazo del chat termina|Actualizando…|Consultar vencimiento/)).toBeNull();
  expect(screen.queryByRole('textbox',{name:'Mensaje'})).toBeNull();
  expect(screen.queryByLabelText('Conversación guiada')).toBeNull();
  expect(screen.queryByRole('button',{name:'Aprobar chat'})).toBeNull();
  expect(draft).toHaveValue('Borrador');
  expect(screen.getByRole('list',{name:'Mensajes'})).toBe(list);
  expect(screen.getByText('Hola, ¿cómo estás?')).toBeVisible();
  await act(async () => release());
  expect(screen.queryByRole('button',{name:'Aceptar salida'}) !== null).toBe(!own);
  fireEvent.click(screen.getByRole('button',{name:'Opciones del chat'}));
  expect(screen.getAllByRole('menuitem').map(item=>item.textContent)).toEqual(['Reportar por seguridad','Bloquear']);
});

it.each([['Aceptar salida','Aceptando…'],['Rechazar salida','Rechazando…']])('owns delayed %s feedback and preserves the response window across resume and remount',async (button,label) => {
  let now = Date.now();
  const clock = vi.spyOn(Date,'now').mockImplementation(()=>now);
  try {
    const base = vi.mocked(controller.request).getMockImplementation()!;
    const exit = {id:'exit',chatId:'c',requesterUserId:'them',responderUserId:'me',type:'MUTUAL_CANCEL',status:'PENDING',createdAt:new Date(now-6000).toISOString()};
    vi.mocked(controller.request).mockImplementation(async (...args) => {
      if (args[0].endsWith('/exit-requests')) return [exit];
      if (args[2] === 'POST') return new Promise(()=>{});
      if (args[0] === '/matches/m/chat') return {...chat,serverTime:new Date(now).toISOString()};
      return base(...args);
    });
    const view=mount();
    await screen.findByRole('heading',{name:'María'});
    expect(screen.getByRole('timer')).toHaveTextContent('14 s');
    now += 4000;
    fireEvent(window,new Event('online'));
    await waitFor(()=>expect(screen.getByRole('timer')).toHaveTextContent('10 s'));
    view.unmount();
    mount();await screen.findByRole('heading',{name:'María'});
    expect(screen.getByRole('timer')).toHaveTextContent('10 s');
    fireEvent.click(screen.getByRole('button',{name:button}));
    expect(screen.getByRole('button',{name:label})).toHaveAttribute('aria-busy','true');
    expect(screen.queryByText('Actualizando…')).toBeNull();
  } finally {clock.mockRestore();}
});

it('explains guidance completion without submitting an action', async () => {
  Object.assign(chat.guidance, {
    questionOrdinal: 3,
    progressionAction: 'COMPLETE',
    canRequestNext: false,
  });

  mount();
  await ready();

  fireEvent.click(screen.getByRole('button', {
    name: 'Información sobre finalizar las preguntas',
  }));

  const dialog = screen.getByRole('dialog', {
    name: '¿Por qué finalizar las preguntas?',
  });

  expect(dialog).toHaveAttribute('open');

  fireEvent.click(within(dialog).getByRole('button', {
    name: 'Entendido',
  }));

  expect(dialog).not.toHaveAttribute('open');

  expect(vi.mocked(controller.request).mock.calls.some(
    c => c[0].endsWith('/guidance/next-request')
  )).toBe(false);
});

it('dismisses completed guidance without changing chat state', async () => {
  chat.guidance.completed = true;

  const view = mount();
  await ready();

  fireEvent.click(screen.getByRole('button', {
    name: 'Ocultar preguntas disparadoras',
  }));

  expect(screen.queryByRole('complementary', {
    name: 'Conversación guiada',
  })).toBeNull();

  expect(screen.getByRole('textbox', {
    name: 'Mensaje',
  })).toBeEnabled();

  await act(async () => {
    fireEvent(window, new Event('online'));
  });

  expect(screen.queryByRole('complementary', {
    name: 'Conversación guiada',
  })).toBeNull();
  view.unmount();
  mount();
  await ready();
  expect(screen.queryByRole('complementary', {name:'Conversación guiada'})).toBeNull();
  localStorage.removeItem('reals.guidance.completed.me');
});

it('hides the composer quote during delivery but preserves it on the outgoing message', async () => {
  const original =
    vi.mocked(controller.request).getMockImplementation()!;

  vi.mocked(controller.request).mockImplementation(
    (path, signal, method, body) =>
      path === '/chats/c/messages' && method === 'POST'
        ? new Promise(() => {})
        : original(path, signal, method, body)
  );

  mount();
  await ready();

  fireEvent.click(screen.getByRole('button', {
    name: 'Responder pregunta',
  }));

  const input = screen.getByRole('textbox', {
    name: 'Mensaje',
  });

  fireEvent.change(input, {
    target: { value: 'Mi respuesta' },
  });

  fireEvent.click(screen.getByRole('button', {
    name: 'Enviar mensaje',
  }));

  expect(input).toHaveValue('');

  expect(screen.queryByRole('complementary', {
    name: 'Respuesta seleccionada',
  })).toBeNull();

  const outgoing = screen.getByText('Mi respuesta')
    .closest('article');

  expect(outgoing?.querySelector('blockquote'))
    .toHaveTextContent('¿Qué te inspira?');
});

it('preserves composer focus when requesting the next question', async () => {
  mount();
  await ready();

  const input = screen.getByRole('textbox', {
    name: 'Mensaje',
  });

  input.focus();

  const next = screen.getByRole('button', {
    name: 'Otra pregunta',
  });

  expect(fireEvent.mouseDown(next, { button: 0 }))
    .toBe(false);

  expect(input).toHaveFocus();
});

it('renders invalid text feedback before the composer row', async () => {
  mount();
  await ready();

  const input = screen.getByRole('textbox', { name: 'Mensaje' });

  fireEvent.change(input, {
    target: { value: 'invalid\t' }
  });

  const warning = screen.getByText(/Usá texto sin/);

  expect(
    warning.compareDocumentPosition(input) &
    Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();

  fireEvent.change(input, {
    target: { value: 'Texto válido' }
  });

  expect(screen.queryByText(/Usá texto sin/)).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(input);
});
it('blocks sending immediately offline and keeps the draft until online reconciliation finishes', async () => {
  mount(); await ready();
  const request = vi.mocked(controller.request);
  const input = await screen.findByRole('textbox',{name:'Mensaje'});
  fireEvent.change(input,{target:{value:'Mi borrador'}});
  const send = screen.getByRole('button',{name:'Enviar mensaje'});
  expect(send).toBeEnabled();
  fireEvent(window,new Event('offline'));
  expect(send).toBeDisabled();
  let release!: () => void;
  const base = request.getMockImplementation()!;
  request.mockImplementationOnce(async (...args) => {
    await new Promise<void>(resolve => { release = resolve; });
    return base(...args);
  });
  fireEvent(window,new Event('online'));
  expect(send).toBeDisabled();
  expect(input).toHaveValue('Mi borrador');
  await act(async () => release());
  await waitFor(() => expect(send).toBeEnabled());
  expect(input).toHaveValue('Mi borrador');
});

it('activates a loaded citation by ID and retains the selected reply and draft', async () => {
  const target = messageFixture('1');
  messages = [target, {...messageFixture('2','me'),replyTo:{
    type:'MESSAGE',targetId:'1',senderId:'them',previewText:'Vista previa'
  }}];
  mount();
  await ready();
  const input = screen.getByRole('textbox',{name:'Mensaje'});
  fireEvent.click(screen.getByRole('button',{name:'Responder pregunta'}));
  fireEvent.change(input,{target:{value:'Todavía escribiendo'}});
  const citation = screen.getByRole('button',{name:/Ir a la cita/});
  fireEvent.mouseDown(citation);
  fireEvent.click(citation);
  expect(screen.getByRole('list',{name:'Mensajes'}).querySelector('[data-message-id="1"]')).toHaveClass('chat-citation-highlight');
  expect(input).toHaveFocus();
  expect(input).toHaveValue('Todavía escribiendo');
  expect(screen.getByLabelText('Respuesta seleccionada')).toBeVisible();
});
// A touch tap as Chrome dispatches it: pointer events, then the compatibility mousedown whose default moves focus.
const touchTap=(target:Element,pointerType='touch')=>{
  for(const type of ['pointerdown','pointerup']){const event=new MouseEvent(type,{bubbles:true,cancelable:true,button:0});Object.defineProperties(event,{pointerId:{value:1},isPrimary:{value:true},pointerType:{value:pointerType}});fireEvent(target,event);}
  return fireEvent.mouseDown(target,{button:0});
};
it('keeps the focused composer on ordinary message taps and audio playback without ever focusing it',async()=>{
  Element.prototype.setPointerCapture=vi.fn();Element.prototype.hasPointerCapture=vi.fn(()=>false);
  vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();
  messages.push({...messageFixture('2'),messageType:'AUDIO',content:null,audio:{url:'https://example.test/audio',contentType:'audio/mp4',durationMillis:1000,sizeBytes:10}});
  mount();await ready();
  const input=screen.getByRole('textbox',{name:'Mensaje'}),bubble=screen.getByText(messages[0]!.content!);
  fireEvent.change(input,{target:{value:'Borrador'}});input.focus();
  expect(touchTap(bubble)).toBe(false);expect(input).toHaveFocus();
  // Desktop pointers keep native focus and text selection.
  expect(touchTap(bubble,'mouse')).toBe(true);
  const playAudio=screen.getByRole('button',{name:'Reproducir audio'});
  expect(fireEvent.mouseDown(playAudio,{button:0})).toBe(false);fireEvent.click(playAudio);
  expect(await screen.findByRole('button',{name:'Cancelar carga de audio'})).toBeVisible();
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  expect(input).toHaveFocus();expect(input).toHaveValue('Borrador');
  input.blur();
  expect(touchTap(bubble)).toBe(true);
  expect(fireEvent.mouseDown(screen.getByRole('button',{name:'Cancelar carga de audio'}),{button:0})).toBe(true);
  expect(document.body).toHaveFocus();
});
it('never refocuses the paused composer when an exit request arrives while composing',async()=>{
  const base=vi.mocked(controller.request).getMockImplementation()!;let pending=false;
  const exit={id:'f135edf8-8788-4026-a4ce-57923237fe08',chatId:'c',requesterUserId:'them',responderUserId:'me',type:'MUTUAL_CANCEL',status:'PENDING',createdAt:new Date().toISOString()};
  vi.mocked(controller.request).mockImplementation(async(...args)=>args[0].endsWith('/exit-requests')&&args[2]!=='POST'?(pending?[exit]:[]):base(...args));
  mount();await ready();
  const input=screen.getByRole('textbox',{name:'Mensaje'});
  fireEvent.change(input,{target:{value:'Borrador'}});input.focus();
  pending=true;fireEvent(window,new Event('online'));
  const paused=await screen.findByRole('heading',{name:'Conversación pausada'});
  await waitFor(()=>expect(paused).toHaveFocus());
  expect(input.closest('form')).not.toBeVisible();
  expect(touchTap(screen.getByText(messages[0]!.content!))).toBe(true);
  expect(input).not.toHaveFocus();expect(input).toHaveValue('Borrador');
});
it('landscape touch on the menu yields composer focus without returning it, keeping safety and disabled actions',async()=>{
  Object.defineProperty(window.screen,'orientation',{configurable:true,value:{type:'landscape-primary'}});
  try{
    mount();await ready();const input=screen.getByRole('textbox',{name:'Mensaje'}),trigger=screen.getByRole('button',{name:'Opciones del chat'});
    fireEvent.change(input,{target:{value:'Borrador'}});input.focus();
    // The trigger keeps its native focus transfer (applied by hand: jsdom does not move focus on mousedown).
    expect(touchTap(trigger)).toBe(true);act(()=>trigger.focus());fireEvent.click(trigger);
    expect(screen.getByRole('menuitem',{name:'Rechazar chat'})).toHaveFocus();expect(input).not.toHaveFocus();
    expect(touchTap(screen.getByRole('menuitem',{name:'Reportar por seguridad'}))).toBe(false);fireEvent.click(screen.getByRole('menuitem',{name:'Reportar por seguridad'}));
    const dialog=screen.getByRole('dialog');fireEvent.click(within(dialog).getByRole('button',{name:'Volver'}));
    expect(screen.queryByRole('dialog')).toBeNull();expect(input).not.toHaveFocus();
    expect(screen.getByRole('textbox',{name:'Mensaje'})).toBe(input);expect(input).toHaveValue('Borrador');
    chat.inactivityExpiresAt=new Date(Date.now()-2000).toISOString();fireEvent(window,new Event('online'));
    await waitFor(()=>expect(screen.getByRole('button',{name:'Opciones del chat'})).toBeInTheDocument());
    touchTap(trigger);fireEvent.click(trigger);
    const reject=await screen.findByRole('menuitem',{name:'Rechazar chat'});
    await waitFor(()=>expect(reject).toBeDisabled());fireEvent.click(reject);
    expect(screen.queryByRole('dialog')).toBeNull();expect(vi.mocked(controller.request).mock.calls.some(c=>c[2]==='POST'&&c[0].includes('decision'))).toBe(false);
  }finally{Reflect.deleteProperty(window.screen,'orientation');}
});

it('withdraws the badge on the next authorized refresh without replacing the composer', async () => {
  Object.assign(chat.partner, { phoneVerified: true });
  mount();
  const badge = await screen.findByRole('button', { name: 'Teléfono verificado' });
  const draft = screen.getByRole('textbox', { name: 'Mensaje' });
  draft.focus();
  fireEvent.click(badge);
  expect(screen.getByRole('tooltip')).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
  Object.assign(chat.partner, { phoneVerified: false });
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(badge).not.toBeInTheDocument());
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Mensaje' })).toBe(draft);
  expect(vi.mocked(controller.request).mock.calls.some(([path]) => /profile|phone-verification/.test(path))).toBe(false);
});
