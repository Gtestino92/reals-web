import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from '../auth/api';
import { SessionController } from '../auth/session';
import { VisualReview } from './VisualReview';
import { photo, visualProfile } from './fixtures';
function setup() {
 const user = { uid:'f',emailVerified:true,getIdToken:async()=> 'test',reload:async()=>{} };
 const controller = new SessionController({ observe:()=>()=>{},signIn:async()=>user,signUp:async()=>user,google:async()=>user,verify:async()=>{},signOut:async()=>{} },new ApiClient(),false);
 controller.snapshot = {...controller.snapshot,phase:'ready',account:{id:'me',status:'ACTIVE'},profile:{id:'p',userId:'me',status:'ACTIVE'}};
 const listeners = new Set<()=>void>(); vi.spyOn(controller,'subscribe').mockImplementation(fn=>{listeners.add(fn);return()=>{listeners.delete(fn);};});
 const request = vi.spyOn(controller,'request').mockImplementation(async path=>path.endsWith('/visual-profile') ? visualProfile() : {id:path.split('/').at(-1),userAId:'me',userBId:'them',state:'VISUAL_PHASE'});
 const replace = (phase: 'ready' | 'login' = 'ready') => {controller.snapshot={...controller.snapshot,phase,account:phase=='ready'?{id:'replacement',status:'ACTIVE'}:null,authContextVersion:(controller.snapshot.authContextVersion??0)+1};listeners.forEach(fn=>fn());};
 const notify=()=>{controller.snapshot={...controller.snapshot,authContextVersion:(controller.snapshot.authContextVersion??0)+1};listeners.forEach(fn=>fn());};
 return {controller,request,replace,notify};
}
function deferred() {let resolve!: (v:unknown)=>void;const promise=new Promise<unknown>(r=>{resolve=r;});return {promise,resolve};}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('renders editorial order, accessible photos and no personal-message reads; handles image errors',async()=>{
 const {controller,request}=setup();const {container}=render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);
 await screen.findByRole('heading',{name:'María'});
 const content=container.querySelector('.visual-profile')!;
 expect(Array.from(content.children).map(e=>e.tagName)).toEqual(['HEADER','FIGURE','SECTION','FIGURE','SECTION','FIGURE','SECTION','FIGURE']);
 expect(screen.getAllByRole('img').map(i=>i.getAttribute('src'))).toEqual(['one','two','three','four'].map(id=>`https://media.example/${id}?sig=a%2Fb&x=1`));
 fireEvent.error(screen.getAllByRole('img')[0]!);expect(screen.getByText(/No se pudo cargar esta foto/)).toBeVisible();
 expect(request.mock.calls.map(c=>c[0])).toEqual(['/matches/m','/matches/m/visual-profile']);
});
it('shows loading, empty-photo state, omits absent sections and supports return',async()=>{
 const {controller,request}=setup(), pending=deferred(), back=vi.fn();request.mockReturnValueOnce(pending.promise);
 render(<VisualReview controller={controller} matchId="m" onBack={back}/>);expect(screen.getByText('Cargando descubrimiento…')).toBeVisible();
 request.mockResolvedValueOnce(visualProfile({photos:[],bio:null,affinityIndicators:[],profileQuestions:[]}));
 await act(async()=>pending.resolve({id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'}));
 expect(await screen.findByText('No hay fotos aprobadas disponibles.')).toBeVisible();expect(screen.queryByText('Bio')).toBeNull();expect(screen.queryByText('Afinidades compartidas')).toBeNull();expect(screen.queryByText('Preguntas del perfil')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));expect(back).toHaveBeenCalledOnce();
});
it.each([new ApiError('backend',409,'USER_PAIR_BLOCKED'),new ApiError('backend',409,'VISUAL_CONTENT_NOT_AVAILABLE'),new ApiError('backend',409,'VISUAL_REVIEW_EXPIRED'),new ApiError('authorization',403),new ApiError('authorization',401)])('clears partner data on terminal refresh failure',async error=>{
 const {controller,request}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');request.mockRejectedValueOnce(error);
 act(()=>window.dispatchEvent(new Event('online')));await screen.findByRole('alert');expect(screen.queryByText('María')).toBeNull();expect(screen.queryByRole('img')).toBeNull();expect(screen.queryByRole('button',{name:'Reintentar'})).toBeNull();
});
it('preserves verified content on transient failure and fences mutations until fresh verification',async()=>{
 const {controller,request}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');request.mockRejectedValueOnce(new ApiError('network'));act(()=>window.dispatchEvent(new Event('online')));await screen.findByRole('alert');expect(screen.getByText('María')).toBeVisible();expect(screen.getByRole('button',{name:'Aprobar'})).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Reintentar'}));await screen.findByText('María');
});
it('does not request a visual profile for a changed match',async()=>{
 const {controller,request}=setup();request.mockResolvedValueOnce({id:'m',userAId:'me',userBId:'them',state:'EXPIRED'});render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await waitFor(()=>expect(request).toHaveBeenCalledTimes(1));expect(screen.queryByRole('img')).toBeNull();
});
it.each(['login','ready'] as const)('rejects obsolete profile responses after session transition to %s',async phase=>{
 const {controller,request,replace}=setup(),pending=deferred();request.mockImplementation(async path=>path.endsWith('/visual-profile')?pending.promise:{id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await waitFor(()=>expect(request).toHaveBeenCalledTimes(2));
 request.mockRejectedValue(new ApiError('network'));act(()=>replace(phase));await act(async()=>pending.resolve(visualProfile()));expect(screen.queryByText('María')).toBeNull();
});
it('aborts leaving a match and ignores its late response after navigation',async()=>{
 const {controller,request}=setup(),pending=deferred();request.mockImplementation(async path=>path==='/matches/old/visual-profile'?pending.promise:path.endsWith('/visual-profile')?visualProfile({displayName:'Nueva'}):{id:path.split('/').at(-1),userAId:'me',userBId:'them',state:'VISUAL_PHASE'});
 const view=render(<VisualReview controller={controller} matchId="old" onBack={()=>{}}/>);await waitFor(()=>expect(request).toHaveBeenCalledTimes(2));const signal=request.mock.calls[1]![1];view.rerender(<VisualReview controller={controller} matchId="new" onBack={()=>{}}/>);await screen.findByText('Nueva');expect(signal.aborted).toBe(true);await act(async()=>pending.resolve(visualProfile()));expect(screen.queryByText('María')).toBeNull();
});
it('revalidates at advisory deadline without locally declaring expiration',async()=>{
 vi.useFakeTimers();const {controller,request}=setup();request.mockImplementation(async path=>path.endsWith('/visual-profile')?visualProfile({visualExpiresAt:new Date(Date.now()+1000).toISOString()}):{id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await act(async()=>{});expect(screen.getByText('María')).toBeVisible();request.mockRejectedValueOnce(new ApiError('backend',409,'VISUAL_CONTENT_NOT_AVAILABLE'));await act(async()=>vi.advanceTimersByTime(1000));expect(screen.getByRole('alert')).toBeVisible();expect(screen.queryByText('María')).toBeNull();
});
it('aborts background reads and foreground refresh supersedes them',async()=>{
 const {controller,request}=setup(),pending=deferred();request.mockReturnValueOnce(pending.promise);render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);
 vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');act(()=>document.dispatchEvent(new Event('visibilitychange')));expect(request.mock.calls[0]![1].aborted).toBe(true);
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');act(()=>document.dispatchEvent(new Event('visibilitychange')));await screen.findByText('María');await act(async()=>pending.resolve({id:'bad'}));expect(screen.queryByRole('alert')).toBeNull();
});

// AWS-style signatures are synthetic and are never sent by these DOM tests.
const signed = (resource: string, signature: string) => `https://media.example/${resource}?X-Amz-Date=20261112T120000Z&X-Amz-Signature=${signature}%2Fraw&versionId=v1`;
it('keeps decision controls, photo and draft through scroll and a slow poll, then retires them on server transition', async () => {
  const {controller,request}=setup(), pending=deferred(), finish=vi.fn();
  render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);
  const approve=await screen.findByRole('button',{name:'Aprobar'});
  const draft=screen.getByRole('textbox',{name:'Mensaje personal'});
  fireEvent.change(draft,{target:{value:'Un borrador'}});
  draft.focus();
  const image=screen.getAllByRole('img')[0]!;
  fireEvent.load(image);
  const count=request.mock.calls.length;
  fireEvent.scroll(window); fireEvent.scroll(document); fireEvent.scroll(window);
  expect(request).toHaveBeenCalledTimes(count);
  request.mockReturnValueOnce(pending.promise);
  act(()=>window.dispatchEvent(new Event('online')));
  fireEvent.scroll(window);
  expect(screen.getByRole('button',{name:'Aprobar'})).toBe(approve);
  expect(approve).toBeEnabled();
  expect(draft).toHaveFocus();
  expect(draft).toHaveValue('Un borrador');
  expect(screen.getAllByRole('img')[0]).toBe(image);
  await act(async()=>pending.resolve({id:'m',userAId:'me',userBId:'them',state:'EXPIRED'}));
  expect(finish).toHaveBeenCalledWith('expired');
  expect(approve).not.toBeInTheDocument();
  expect(image).not.toBeInTheDocument();
});

it('lets a decision supersede a healthy read and discards its obsolete result', async () => {
  const {controller,request}=setup(), pending=deferred(), mutation=deferred(), finish=vi.fn();
  const base=request.getMockImplementation()!;
  request.mockImplementation((...args)=>args[2]==='POST'?mutation.promise:base(...args));
  render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);
  const approve=await screen.findByRole('button',{name:'Aprobar'});
  request.mockReturnValueOnce(pending.promise);
  act(()=>window.dispatchEvent(new Event('online')));
  const signal=request.mock.calls.at(-1)![1];
  fireEvent.click(approve);
  expect(signal.aborted).toBe(true);
  expect(approve).toBeDisabled();
  await act(async()=>pending.resolve({id:'m',userAId:'me',userBId:'them',state:'EXPIRED'}));
  expect(finish).not.toHaveBeenCalled();
  await act(async()=>mutation.resolve({id:'m',state:'VISUAL_APPROVED'}));
  expect(finish).toHaveBeenCalledExactlyOnceWith('completed');
});
async function rotatingPhotos() {
 vi.useFakeTimers();
 const {controller,request}=setup();
 let photos=[photo('one',0,{url:signed('one','old')})];
 request.mockImplementation(async path=>path.endsWith('/visual-profile')?visualProfile({photos}):{id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);
 await act(async()=>{});
 return { request, update: (next: typeof photos) => {photos=next;}, poll: async()=> {await act(async()=>vi.advanceTimersByTime(30000));} };
}
it('keeps the same loaded img and exact src across signature rotation while still revalidating',async()=>{
 const {request,update,poll}=await rotatingPhotos();const img=screen.getByRole('img');fireEvent.load(img);
 const mutations=vi.fn();const observer=new MutationObserver(mutations);observer.observe(img,{attributes:true,attributeFilter:['src']});
 try {
  update([photo('one',0,{url:signed('one','new')})]);await poll();
  expect(screen.getByRole('img')).toBe(img);expect(img).toHaveAttribute('src',signed('one','old'));expect(mutations).not.toHaveBeenCalled();expect(request).toHaveBeenCalledTimes(4);
 } finally {observer.disconnect();}
});
it.each(['id','path','version','origin'] as const)('loads a real replacement when %s changes',async kind=>{
 const {update,poll}=await rotatingPhotos();const old=screen.getByRole('img');fireEvent.load(old);
 const url=kind==='path'?signed('replacement','new'):kind==='version'?signed('one','new').replace('versionId=v1','versionId=v2'):kind==='origin'?signed('one','new').replace('media.example','other.example'):signed('one','new');
 update([photo(kind==='id'?'replacement':'one',0,{url})]);await poll();
 expect(screen.getByRole('img')).not.toBe(old);expect(screen.getByRole('img')).toHaveAttribute('src',url);expect(old).not.toBeInTheDocument();
});
it.each(['removed','revoked'] as const)('removes a previously loaded photo when %s',async kind=>{
 const {update,poll}=await rotatingPhotos();const img=screen.getByRole('img');fireEvent.load(img);
 update(kind==='removed'?[]:[photo('one',0,{url:signed('one','new'),moderationStatus:'NEEDS_REVIEW'})]);await poll();expect(screen.queryByRole('img')).toBeNull();expect(img).not.toBeInTheDocument();
});
it('applies new ordering and labels rather than pinning an old profile snapshot',async()=>{
 const {update,poll}=await rotatingPhotos();update([photo('two',0),photo('one',1,{url:signed('one','new')})]);await poll();
 const images=screen.getAllByRole('img');expect(images[0]).toHaveAttribute('src',photo('two',0).url);expect(images[0]).toHaveAttribute('alt',expect.stringContaining('Foto 1 de 2'));expect(images[1]).toHaveAttribute('alt',expect.stringContaining('Foto 2 de 2'));
});
it('recovers a failed signed image using the latest exact URL on automatic revalidation',async()=>{
 const {update,poll}=await rotatingPhotos();fireEvent.error(screen.getByRole('img'));expect(screen.queryByRole('img')).toBeNull();
 update([photo('one',0,{url:signed('one','fresh')})]);await poll();expect(screen.getByRole('img')).toHaveAttribute('src',signed('one','fresh'));fireEvent.load(screen.getByRole('img'));expect(screen.queryByText(/No se pudo cargar esta foto/)).toBeNull();
});
it('can recover an older in-flight URL failure after the newer signature has already arrived',async()=>{
 const {update,poll}=await rotatingPhotos();update([photo('one',0,{url:signed('one','fresh')})]);await poll();expect(screen.getByRole('img')).toHaveAttribute('src',signed('one','old'));
 fireEvent.error(screen.getByRole('img'));expect(screen.getByRole('img')).toHaveAttribute('src',signed('one','fresh'));
});
it('failed image recovery waits for the authoritative response then uses its renewed URL',async()=>{
 const {request}=await rotatingPhotos();const old=screen.getByRole('img');fireEvent.error(old);const pending=deferred();request.mockReturnValueOnce(pending.promise);
 act(()=>window.dispatchEvent(new Event('online')));expect(screen.queryByRole('img')).toBeNull();
 request.mockResolvedValueOnce(visualProfile({photos:[photo('one',0,{url:signed('one','manual')})]}));
 await act(async()=>pending.resolve({id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'}));
 expect(screen.getByRole('img')).not.toBe(old);expect(screen.getByRole('img')).toHaveAttribute('src',signed('one','manual'));
});

it('retains loaded image DOM across background concealment and authoritative resume',async()=>{
 const {controller,request}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');const img=screen.getAllByRole('img')[0]!;fireEvent.load(img);
 vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');act(()=>document.dispatchEvent(new Event('visibilitychange')));expect(img).toBeInTheDocument();expect(img).toBeVisible();expect(img.closest('.visual-content')).not.toHaveAttribute('hidden');expect(img.closest('.visual-content')).not.toHaveAttribute('inert');
 vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');act(()=>document.dispatchEvent(new Event('visibilitychange')));await waitFor(()=>expect(img).toBeVisible());expect(screen.getAllByRole('img')[0]).toBe(img);expect(request).toHaveBeenCalledTimes(4);
});
it('never auto-reads unread messages; explicit read is single and optional for decisions',async()=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;request.mockImplementation(async(...args)=>args[0].endsWith('/visual-profile')?visualProfile({partnerPersonalMessageSubmitted:true}):args[0].endsWith('/partner')?{message:'Hola <texto>'}:base(...args));
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('Mensaje nuevo');expect(request.mock.calls.some(c=>c[0].endsWith('/partner'))).toBe(false);expect(screen.getByRole('button',{name:'Aprobar'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Leer mensaje'}));await screen.findByText('Hola <texto>');expect(screen.queryByText('Mensaje nuevo')).toBeNull();act(()=>window.dispatchEvent(new Event('online')));await waitFor(()=>expect(request.mock.calls.filter(c=>c[0].endsWith('/partner'))).toHaveLength(1));
});
it('loads an already-read message once and allows explicit retry after read failure',async()=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;let fail=true;request.mockImplementation(async(...args)=>args[0].endsWith('/visual-profile')?visualProfile({partnerPersonalMessageSubmitted:true,partnerPersonalMessageRead:true}):args[0].endsWith('/partner')?fail?Promise.reject(new ApiError('network')):{message:'Leído'}:base(...args));
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByRole('button',{name:'Reintentar lectura'});expect(screen.getByRole('button',{name:'Aprobar'})).toBeEnabled();fail=false;fireEvent.click(screen.getByRole('button',{name:'Reintentar lectura'}));await screen.findByText('Leído');
});
it.each(['APPROVED','REJECTED'] as const)('submits %s only once and returns without another stage',async decision=>{
 const {controller,request}=setup(),finish=vi.fn(),pending=deferred();const base=request.getMockImplementation()!;request.mockImplementation((...args)=>args[0].endsWith('/visual-decision')?pending.promise:base(...args));
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);await screen.findByText('María');const button=screen.getByRole('button',{name:decision==='APPROVED'?'Aprobar':'Rechazar'});fireEvent.click(button);fireEvent.click(button);expect(screen.getByRole('button',{name:decision==='APPROVED'?'Rechazar':'Aprobar'})).toBeDisabled();expect(request.mock.calls.filter(c=>c[2]==='POST')).toHaveLength(1);
 await act(async()=>pending.resolve({id:'m',state:'VISUAL_PHASE'}));expect(finish).toHaveBeenCalledOnce();expect(request.mock.calls.find(c=>c[2]==='POST')?.[3]).toEqual({decision});expect(screen.queryByRole('img')).toBeNull();
});
it('normalizes own message and reconciles an uncertain save without a second PUT',async()=>{
 const {controller,request}=setup();let saved=false;const base=request.getMockImplementation()!;request.mockImplementation(async(...args)=>{if(args[2]==='PUT'){saved=true;throw new ApiError('network');}if(args[0].endsWith('/visual-profile'))return visualProfile({myPersonalMessageSubmitted:saved});return base(...args);});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'  Hola   mundo  '}});fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));await screen.findByText('Ya guardaste tu mensaje personal. No se puede modificar.');expect(request.mock.calls.filter(c=>c[2]==='PUT')).toHaveLength(1);expect(request.mock.calls.find(c=>c[2]==='PUT')?.[3]).toEqual({message:'Hola mundo'});
});
it('validates markup and whitespace, counts UTF-16 units and omits permanent refresh',async()=>{
 const {controller}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');expect(screen.queryByRole('button',{name:'Actualizar perfil'})).toBeNull();
 for(const value of ['   ','<b>hola</b>']){fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value}});expect(screen.getByRole('button',{name:'Guardar mensaje'})).toBeDisabled();}
 fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'😀'}});expect(screen.getByText('2/280')).toBeVisible();
});
it('blocks only after confirmation and restores focus after cancel',async()=>{
 const {controller,request}=setup(),finish=vi.fn();const base=request.getMockImplementation()!;request.mockImplementation(async(...args)=>args[0].endsWith('/block')?{id:'block'}:base(...args));render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);await screen.findByText('María');
 const menu=screen.getByRole('button',{name:'Más acciones'});fireEvent.click(menu);fireEvent.click(screen.getByRole('menuitem'));expect(screen.getByRole('dialog')).toHaveTextContent('Bloquear no envía un reporte');fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));expect(menu).toHaveFocus();expect(request.mock.calls.some(c=>c[2]==='POST')).toBe(false);
 fireEvent.click(menu);fireEvent.click(screen.getByRole('menuitem'));fireEvent.click(screen.getByRole('button',{name:'Bloquear definitivamente'}));await waitFor(()=>expect(finish).toHaveBeenCalledOnce());
});
it('warns within ten minutes and disables all mutations at the local deadline',async()=>{
 vi.useFakeTimers();const {controller,request}=setup();const base=request.getMockImplementation()!;const expires=new Date(Date.now()+1000).toISOString();request.mockImplementation(async(...args)=>args[0].endsWith('/visual-profile')?visualProfile({visualExpiresAt:expires}):base(...args));render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await act(async()=>{});expect(screen.getByText(/Descubrimiento por vencer/)).toBeVisible();await act(async()=>vi.advanceTimersByTime(1000));expect(document.querySelector('.visual-content')).toHaveAttribute('inert');expect(screen.getByRole('button',{name:'Decidir más tarde'})).toBeEnabled();expect(request).toHaveBeenCalledTimes(4);
});

it.each(['APPROVED','block'] as const)('reconciles an uncertain %s result without replay',async action=>{
 const {controller,request}=setup(),finish=vi.fn();const base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>{if(args[2]==='POST')throw new ApiError('network');if(args[0]==='/me/home')return {profileStatus:'ACTIVE',matchmaking:{inQueue:false,canSearch:true,blockedReason:null},activeInteractionsSummary:{activeInitialCount:0,activeConnectionCount:0,actionableConnectionCount:0,hasPendingSchedulingConnection:false},pendingActions:[],nextSteps:[],passiveNotices:[]};return base(...args);});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);await screen.findByText('María');
 if(action==='block'){fireEvent.click(screen.getByRole('button',{name:'Más acciones'}));fireEvent.click(screen.getByRole('menuitem'));fireEvent.click(screen.getByRole('button',{name:'Bloquear definitivamente'}));}else fireEvent.click(screen.getByRole('button',{name:'Aprobar'}));
 await waitFor(()=>expect(finish).toHaveBeenCalledOnce());expect(request.mock.calls.filter(c=>c[2]==='POST')).toHaveLength(1);
});
it('preserves explicit recovery after a definite block failure',async()=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;request.mockImplementation((...args)=>args[2]==='POST'?Promise.reject(new ApiError('backend',429,'RATE_LIMITED')):base(...args));render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');fireEvent.click(screen.getByRole('button',{name:'Más acciones'}));fireEvent.click(screen.getByRole('menuitem'));fireEvent.click(screen.getByRole('button',{name:'Bloquear definitivamente'}));await waitFor(()=>expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));expect(screen.getByRole('button',{name:'Bloquear definitivamente'})).toBeEnabled();expect(request.mock.calls.filter(c=>c[2]==='POST')).toHaveLength(1);
});
it('discards a late mutation after session replacement',async()=>{
 const {controller,request,replace}=setup(),finish=vi.fn(),pending=deferred();const base=request.getMockImplementation()!;request.mockImplementation((...args)=>args[2]==='POST'?pending.promise:base(...args));render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);await screen.findByText('María');fireEvent.click(screen.getByRole('button',{name:'Aprobar'}));act(()=>replace('login'));await act(async()=>pending.resolve({id:'m',state:'VISUAL_PHASE'}));expect(finish).not.toHaveBeenCalled();expect(screen.queryByRole('img')).toBeNull();
});
it('reconciles conflicting save and never asserts saved when authoritative status is false',async()=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;request.mockImplementation((...args)=>args[2]==='PUT'?Promise.reject(new ApiError('backend',409,'DOMAIN_CONFLICT')):base(...args));render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Hola'}});fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));await waitFor(()=>expect(request.mock.calls.filter(c=>c[0].endsWith('/visual-profile'))).toHaveLength(2));expect(screen.queryByText('Ya guardaste tu mensaje personal. No se puede modificar.')).toBeNull();expect(request.mock.calls.filter(c=>c[2]==='PUT')).toHaveLength(1);
});

it('retries a failed image explicitly without reloading an already loaded sibling',async()=>{
 const {controller,request}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');const images=screen.getAllByRole('img'),loaded=images[1]!;fireEvent.load(loaded);fireEvent.error(images[0]!);fireEvent.click(screen.getByRole('button',{name:'Reintentar foto'}));await waitFor(()=>expect(screen.getAllByRole('img')).toHaveLength(4));expect(screen.getAllByRole('img')[1]).toBe(loaded);expect(request).toHaveBeenCalledTimes(4);
});
it('guards a pending save synchronously and confirms a single successful immutable submission',async()=>{
 const {controller,request}=setup(),pending=deferred();const base=request.getMockImplementation()!;let saved=false;request.mockImplementation(async(...args)=>{if(args[2]==='PUT'){await pending.promise;saved=true;return undefined;}if(args[0].endsWith('/visual-profile'))return visualProfile({myPersonalMessageSubmitted:saved});return base(...args);});render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Hola'}});const photo=screen.getAllByRole('img')[0];const save=screen.getByRole('button',{name:'Guardar mensaje'});fireEvent.click(save);fireEvent.click(save);const approve=screen.getByRole('button',{name:'Aprobar'});expect(approve).toHaveAttribute('aria-disabled','true');expect(approve).toBeEnabled();fireEvent.click(approve);expect(request.mock.calls.filter(c=>c[0].endsWith('/visual-decision'))).toHaveLength(0);expect(approve).toHaveTextContent('Aprobar');await act(async()=>pending.resolve(undefined));await screen.findByText('Ya guardaste tu mensaje personal. No se puede modificar.');expect(request.mock.calls.filter(c=>c[2]==='PUT')).toHaveLength(1);expect(screen.getAllByRole('img')[0]).toBe(photo);expect(request.mock.calls.filter(c=>c[0].endsWith('/visual-profile'))).toHaveLength(1);
});

it('removes protected images when the expiry timer fires in a hidden tab',async()=>{
 vi.useFakeTimers();const {controller,request}=setup();const base=request.getMockImplementation()!;request.mockImplementation(async(...args)=>args[0].endsWith('/visual-profile')?visualProfile({visualExpiresAt:new Date(Date.now()+1000).toISOString()}):base(...args));render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await act(async()=>{});const img=screen.getAllByRole('img')[0]!;
 vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');act(()=>document.dispatchEvent(new Event('visibilitychange')));await act(async()=>vi.advanceTimersByTime(1000));expect(request).toHaveBeenCalledTimes(2);expect(img).not.toBeInTheDocument();expect(document.querySelector('.visual-content')).toHaveAttribute('inert');
 request.mockRejectedValueOnce(new ApiError('backend',409,'VISUAL_CONTENT_NOT_AVAILABLE'));vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');await act(async()=>document.dispatchEvent(new Event('visibilitychange')));expect(img).not.toBeInTheDocument();
});

it('places defer after decisions with resume copy and keeps the title and overflow in the toolbar',async()=>{
 const {controller}=setup();const {container}=render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');const back=screen.getByRole('button',{name:'Decidir más tarde'}),title=screen.getByRole('heading',{name:'Descubrimiento'});expect(back.closest('header')).toBeNull();expect(container.querySelector('.visual-toolbar')).toContainElement(title);expect(screen.getByRole('button',{name:'Rechazar'}).compareDocumentPosition(back)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(screen.getByText(/Podés retomar este descubrimiento desde Actividad antes/)).toBeVisible();expect(container.querySelector('.visual-message-body')).toBeNull();
});

it('reveals the same authorized snapshot immediately while a slow foreground check remains pending',async()=>{
 const {controller,request}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');const img=screen.getAllByRole('img')[0]!;vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');act(()=>document.dispatchEvent(new Event('visibilitychange')));const pending=deferred();request.mockReturnValueOnce(pending.promise);vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');act(()=>document.dispatchEvent(new Event('visibilitychange')));expect(img).toBeVisible();expect(screen.getAllByRole('img')[0]).toBe(img);await act(async()=>pending.resolve({id:'m',userAId:'me',userBId:'them',state:'EXPIRED'}));expect(img).not.toBeInTheDocument();
});

it('offers an immediate accessible exit after initial loading failure',async()=>{
 const {controller,request}=setup(),back=vi.fn();request.mockRejectedValueOnce(new ApiError('network'));render(<VisualReview controller={controller} matchId="m" onBack={back}/>);await screen.findByRole('alert');fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));expect(back).toHaveBeenCalledOnce();expect(screen.queryByRole('dialog')).toBeNull();
});
it('omits unsent partner message and reveals it only after an authoritative submitted flag',async()=>{
 const {controller,request}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');expect(screen.queryByRole('heading',{name:'Mensaje personal de María'})).toBeNull();expect(screen.queryByText('No dejó un mensaje personal.')).toBeNull();expect(screen.getByRole('button',{name:'Aprobar'})).toBeEnabled();
 request.mockResolvedValueOnce({id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'}).mockResolvedValueOnce(visualProfile({partnerPersonalMessageSubmitted:true}));act(()=>window.dispatchEvent(new Event('online')));await screen.findByRole('heading',{name:'Mensaje personal de María'});expect(screen.getByRole('button',{name:'Leer mensaje'})).toBeEnabled();expect(request.mock.calls.some(c=>c[0].endsWith('/partner'))).toBe(false);
});
it('uses a noninteractive structural placeholder only during initial loading',async()=>{
 const {controller,request}=setup(),pending=deferred();request.mockReturnValueOnce(pending.promise);const view=render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);expect(screen.getByRole('status')).toHaveTextContent('Cargando descubrimiento…');expect(view.container.querySelector('.placeholder-photo')).toHaveAttribute('class','placeholder-photo');expect(screen.queryByRole('button',{name:'Aprobar'})).toBeNull();await act(async()=>pending.resolve({id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'}));await screen.findByText('María');expect(view.container.querySelector('.profile-placeholder')).toBeNull();
});
it('keeps the same profile, photo and unsaved draft across same-account credential notifications',async()=>{
 const {controller,notify}=setup();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');const image=screen.getAllByRole('img')[0],input=screen.getByLabelText('Mensaje personal');fireEvent.change(input,{target:{value:'Borrador'}});act(notify);await waitFor(()=>expect(screen.getByRole('button',{name:'Aprobar'})).toBeEnabled());expect(screen.getAllByRole('img')[0]).toBe(image);expect(input).toHaveValue('Borrador');
});
it('protects a draft on defer, restores editing, and only discards after explicit confirmation',async()=>{
 const {controller,request}=setup(),back=vi.fn();render(<VisualReview controller={controller} matchId="m" onBack={back}/>);await screen.findByText('María');const input=screen.getByLabelText('Mensaje personal');fireEvent.change(input,{target:{value:'Sin guardar'}});fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));expect(screen.getByRole('dialog')).toHaveAccessibleName('Mensaje sin guardar');expect(back).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Seguir editando'}));expect(input).toHaveValue('Sin guardar');fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));fireEvent.click(screen.getByRole('button',{name:'Salir sin guardar'}));expect(back).toHaveBeenCalledOnce();expect(request.mock.calls.some(c=>c[2]==='PUT')).toBe(false);
});
it.each(['','  '])('does not warn for empty draft %j',async draft=>{
 const {controller}=setup(),back=vi.fn();render(<VisualReview controller={controller} matchId="m" onBack={back}/>);await screen.findByText('María');fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:draft}});fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));expect(back).toHaveBeenCalledOnce();expect(screen.queryByRole('dialog')).toBeNull();
});
it('keeps pending save locked and removes the draft warning after confirmed save',async()=>{
 const {controller,request}=setup(),back=vi.fn(),pending=deferred();const base=request.getMockImplementation()!;let saved=false;request.mockImplementation(async(...args)=>{if(args[2]==='PUT'){await pending.promise;saved=true;return undefined;}if(args[0].endsWith('/visual-profile'))return visualProfile({myPersonalMessageSubmitted:saved});return base(...args);});render(<VisualReview controller={controller} matchId="m" onBack={back}/>);await screen.findByText('María');fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Guardar'}});fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));expect(back).not.toHaveBeenCalled();await act(async()=>pending.resolve(undefined));await screen.findByText('Ya guardaste tu mensaje personal. No se puede modificar.');fireEvent.click(screen.getByRole('button',{name:'Decidir más tarde'}));expect(back).toHaveBeenCalledOnce();expect(screen.queryByRole('dialog')).toBeNull();
});
it('does not let an unsaved draft block a forced access withdrawal',async()=>{
 const {controller,request}=setup(),finish=vi.fn();render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);await screen.findByText('María');fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Borrador'}});request.mockRejectedValueOnce(new ApiError('authorization',403));act(()=>window.dispatchEvent(new Event('online')));await waitFor(()=>expect(finish).toHaveBeenCalledWith('unavailable'));expect(screen.queryByRole('dialog')).toBeNull();expect(screen.queryByRole('img')).toBeNull();
});

it.each([['Buenos Aires', 'AR', 'Buenos Aires, Argentina'], [42, {}, null], [undefined, undefined, null]])('shows initial authorized location %s before any visual decision', async (city, countryCode, label) => {
  const { controller, request } = setup(), read = request.getMockImplementation()!;
  request.mockImplementation((path, signal) => path.endsWith('/visual-profile') ? Promise.resolve(visualProfile({ city, countryCode })) : read(path, signal));
  render(<VisualReview controller={controller} matchId="m" onBack={() => {}}/>);
  await screen.findByRole('heading', { name: 'María' });
  if (label) expect(screen.getByText('29 años').nextElementSibling).toHaveTextContent(label);
  else expect(document.querySelector('.public-profile-location')).toBeNull();
  expect(request.mock.calls.map(c => c[0])).toEqual(['/matches/m','/matches/m/visual-profile']);
  expect(screen.getByRole('button', { name: 'Aprobar' })).toBeEnabled();
});
it.each(['read','save'] as const)('retires loaded content on blocked personal-message %s',async operation=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>args[0].includes('/personal-messages/')?Promise.reject(new ApiError('backend',409,'USER_PAIR_BLOCKED')):args[0].endsWith('/visual-profile')?visualProfile({partnerPersonalMessageSubmitted:true}):base(...args));
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');
 if(operation==='save'){fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Synthetic message'}});fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));}
 else fireEvent.click(screen.getByRole('button',{name:'Leer mensaje'}));
 await waitFor(()=>expect(screen.queryByText('María')).toBeNull());expect(screen.queryByRole('img')).toBeNull();
});

it('does not restore an obsolete profile after a mutation block denial',async()=>{
 const {controller,request}=setup(),old=deferred(),finish=vi.fn();
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);await screen.findByText('María');const images=screen.getAllByRole('img');
 request.mockResolvedValueOnce({id:'m',userAId:'me',userBId:'them',state:'VISUAL_PHASE'}).mockReturnValueOnce(old.promise);
 act(()=>window.dispatchEvent(new Event('online')));await waitFor(()=>expect(request).toHaveBeenCalledTimes(4));const signal=request.mock.calls[3]![1];
 request.mockRejectedValueOnce(new ApiError('backend',409,'USER_PAIR_BLOCKED'));fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Synthetic'}});fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));
 await waitFor(()=>expect(finish).toHaveBeenCalledWith('unavailable'));expect(signal.aborted).toBe(true);images.forEach(image=>expect(image).not.toBeInTheDocument());
 await act(async()=>old.resolve(visualProfile()));images.forEach(image=>{fireEvent.load(image);fireEvent.error(image);});const count=request.mock.calls.length;
 await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('online'));});
 expect(screen.queryByRole('img')).toBeNull();expect(screen.queryByRole('button',{name:/Reintentar/})).toBeNull();expect(request).toHaveBeenCalledTimes(count);
});
it('withdraws photos when a foreground access check detects a block during a save',async()=>{
 const {controller,request}=setup(), pending=deferred();
 const base=request.getMockImplementation()!;
 let blocked=false;
 request.mockImplementation(async(...args)=>{
   if(args[2]==='PUT')return pending.promise;
   if(blocked&&args[0].endsWith('/visual-profile'))throw new ApiError('backend',409,'USER_PAIR_BLOCKED');
   return base(...args);
 });
 const finish=vi.fn();
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}} onFinished={finish}/>);
 const draft=await screen.findByRole('textbox');
 fireEvent.change(draft,{target:{value:'Hola'}});
 fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));
 blocked=true;
 act(()=>document.dispatchEvent(new Event('visibilitychange')));
 await waitFor(()=>expect(finish).toHaveBeenCalledWith('unavailable'));
 await act(async()=>pending.resolve(undefined));
 expect(screen.queryByRole('img')).toBeNull();
 expect(finish).toHaveBeenCalledOnce();
});
it('keeps the draft editable and the loaded photo mounted during a delayed partner message read',async()=>{
 const {controller,request}=setup(), pending=deferred(), base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>{
   if(args[0].endsWith('/visual-profile'))return visualProfile({partnerPersonalMessageSubmitted:true});
   if(args[0].endsWith('/partner'))return pending.promise;
   return base(...args);
 });
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);
 const read=await screen.findByRole('button',{name:'Leer mensaje'});
 const photo=screen.getAllByRole('img')[0]!;
 fireEvent.load(photo);
 const draft=screen.getByRole('textbox');
 fireEvent.click(read);
 expect(draft).toBeEnabled();
 fireEvent.change(draft,{target:{value:'Mi borrador'}});
 // Waiting for the read keeps the save control visually stable but not actionable (serialized).
 const saveButton=screen.getByRole('button',{name:'Guardar mensaje'});
 expect(saveButton).toHaveAttribute('aria-disabled','true');
 fireEvent.click(saveButton);
 expect(request.mock.calls.filter(c=>c[2]==='PUT')).toHaveLength(0);
 await act(async()=>pending.resolve({message:'Mensaje recibido'}));
 expect(screen.getByText('Mensaje recibido')).toBeVisible();
 expect(screen.getByRole('textbox')).toBe(draft);
 expect(draft).toHaveValue('Mi borrador');
 expect(screen.getAllByRole('img')[0]).toBe(photo);
 expect(photo.closest('figure')).toHaveAttribute('data-image-state','loaded');
});

it('a successful save keeps the gallery, decision controls and section footprint stable and moves focus to the acknowledgement',async()=>{
 const {controller,request}=setup();let saved=false;const base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>{if(args[2]==='PUT'){saved=true;return undefined;}if(args[0].endsWith('/visual-profile'))return visualProfile({myPersonalMessageSubmitted:saved});return base(...args);});
 const offset=vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(240);
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');
 const photoNode=screen.getAllByRole('img')[0]!,approve=screen.getByRole('button',{name:'Aprobar'}),reject=screen.getByRole('button',{name:'Rechazar'});
 fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Hola  María'}});
 const save=screen.getByRole('button',{name:'Guardar mensaje'});save.focus();fireEvent.click(save);
 const status=await screen.findByText('Ya guardaste tu mensaje personal. No se puede modificar.');
 offset.mockRestore();
 const section=status.closest('section')!;
 expect(section.style.minHeight).toBe('240px');
 expect(screen.getByText('Hola María')).toBeVisible();
 expect(document.activeElement).toBe(status);
 expect(screen.getAllByRole('img')[0]).toBe(photoNode);
 expect(screen.getByRole('button',{name:'Aprobar'})).toBe(approve);expect(screen.getByRole('button',{name:'Rechazar'})).toBe(reject);
 expect(approve).toBeEnabled();expect(approve).not.toHaveAttribute('aria-disabled');
 expect(request.mock.calls.filter(c=>c[0].endsWith('/visual-profile'))).toHaveLength(1);
});

it('a rejected decision reports its error inside the decision section and leaves the top of the profile in place',async()=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>{if(args[0].endsWith('/visual-decision'))throw new ApiError('backend',422,'REQUIREMENTS');return base(...args);});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');
 fireEvent.click(screen.getByRole('button',{name:'Aprobar'}));
 const alert=await screen.findByRole('alert');
 expect(alert.closest('section')).toHaveTextContent('Tu decisión');
 expect(screen.getAllByRole('alert')).toHaveLength(1);
});

it('an ignored save activation while another operation is pending produces no request, acknowledgement or pending state',async()=>{
 const {controller,request}=setup(),pending=deferred();const base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>{if(args[0].endsWith('/personal-messages/partner'))return pending.promise;if(args[0].endsWith('/visual-profile'))return visualProfile({partnerPersonalMessageSubmitted:true});return base(...args);});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');
 fireEvent.click(screen.getByRole('button',{name:'Leer mensaje'}));
 fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Ignorado'}});
 const save=screen.getByRole('button',{name:'Guardar mensaje'});
 // Mouse, touch and keyboard (Enter/Space) activation of a native button all dispatch this click.
 fireEvent.click(save);
 expect(save).toHaveTextContent('Guardar mensaje');
 await act(async()=>pending.resolve({message:'Hola'}));
 expect(request.mock.calls.filter(c=>c[2]==='PUT')).toHaveLength(0);
 expect(screen.getByLabelText('Mensaje personal')).toHaveValue('Ignorado');
 expect(document.querySelector('.visual-saved-message')).toBeNull();
 expect(save.closest('section')!.style.minHeight).toBe('');
});

it('a failed save keeps the editor and draft, reports locally and shows no saved acknowledgement',async()=>{
 const {controller,request}=setup();const base=request.getMockImplementation()!;
 request.mockImplementation(async(...args)=>{if(args[2]==='PUT')throw new ApiError('backend',422,'INVALID');return base(...args);});
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');
 fireEvent.change(screen.getByLabelText('Mensaje personal'),{target:{value:'Mi mensaje'}});
 fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));
 const alert=await screen.findByRole('alert');
 expect(alert.closest('section')).toHaveTextContent('Mi mensaje personal');
 expect(screen.getByLabelText('Mensaje personal')).toHaveValue('Mi mensaje');
 expect(document.querySelector('.visual-saved-message')).toBeNull();
});

it('a delayed acknowledgement shows exactly the accepted submission; the footprint is dropped on a width change',async()=>{
 const {controller,request}=setup(),pending=deferred();const base=request.getMockImplementation()!;let saved=false;
 request.mockImplementation(async(...args)=>{if(args[2]==='PUT'){await pending.promise;saved=true;return undefined;}if(args[0].endsWith('/visual-profile'))return visualProfile({myPersonalMessageSubmitted:saved});return base(...args);});
 const offset=vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(240);
 render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);await screen.findByText('María');
 const field=screen.getByLabelText('Mensaje personal');
 fireEvent.change(field,{target:{value:'Primero'}});
 fireEvent.click(screen.getByRole('button',{name:'Guardar mensaje'}));
 expect(field).toBeDisabled();
 await act(async()=>pending.resolve(undefined));
 offset.mockRestore();
 expect(await screen.findByText('Primero')).toBeVisible();
 expect(request.mock.calls.filter(c=>c[2]==='PUT').map(c=>c[3])).toEqual([{message:'Primero'}]);
 const section=screen.getByText('Primero').closest('section')!;
 expect(section.style.minHeight).toBe('240px');
 const width=window.innerWidth;
 try {
  act(()=>{window.innerWidth=width+200;window.dispatchEvent(new Event('resize'));});
  expect(section.style.minHeight).toBe('');
 } finally { window.innerWidth=width; }
 expect(screen.getByText('Primero')).toBeVisible();
});

it('shows verification only within the authorized visual profile and clears it on session loss', async () => {
  const { controller, request, replace } = setup();
  request.mockResolvedValueOnce({ id:'m', userAId:'me', userBId:'them', state:'VISUAL_PHASE' })
    .mockResolvedValueOnce(visualProfile({ phoneVerified:true }));
  render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);
  const badge = await screen.findByRole('button', { name:'Teléfono verificado' });
  fireEvent.click(badge);
  act(() => replace('login'));
  expect(badge).not.toBeInTheDocument();
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

it('withdraws the expanded song player with visual access', async () => {
  const {controller, request} = setup(), base = request.getMockImplementation()!;
  request.mockImplementation((path, signal) => path.endsWith('/visual-profile') ? Promise.resolve(visualProfile({favoriteSong: { videoId:'abcdefghijk', title:'Tema', channelTitle:'Canal', watchUrl:'https://www.youtube.com/watch?v=abcdefghijk', thumbnailUrl:null, embeddable:true }})) : base(path, signal));
  render(<VisualReview controller={controller} matchId="m" onBack={()=>{}}/>);
  fireEvent.click(await screen.findByText('Ver vista previa'));
  const player = screen.getByTitle('Vista previa de YouTube: Tema');
  request.mockRejectedValueOnce(new ApiError('authorization',403));
  act(()=>window.dispatchEvent(new Event('online')));
  await waitFor(()=>expect(player).not.toBeInTheDocument());
  expect(screen.queryByText('Tema')).toBeNull();
});
