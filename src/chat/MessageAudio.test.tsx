import { StrictMode, useRef } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MessageAudio, stopAudioWithin } from './MessageAudio';

let play: ReturnType<typeof vi.spyOn>;
beforeEach(()=>{
  play=vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
  vi.spyOn(HTMLMediaElement.prototype,'load').mockImplementation(()=>{});
});
const mount=(refresh:()=>Promise<string | null>=vi.fn(async()=> 'https://media.test/renewed'))=>render(<StrictMode><MessageAudio source="https://media.test/original" durationMillis={7000} refresh={refresh}/></StrictMode>);
const audio=()=>document.querySelector('audio')!;
const start=async()=>{fireEvent.click(screen.getByRole('button',{name:'Reproducir audio'}));await act(async()=>{});return audio();};
const metadata=(a: HTMLAudioElement)=>{Object.defineProperty(a,'duration',{configurable:true,value:7});fireEvent.loadedMetadata(a);};
it('retains a source under StrictMode and waits for playing evidence',async()=>{
  mount();expect(document.querySelector('audio')).toBeNull();const a=await start();expect(a.src).toBe('https://media.test/original');expect(play).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status',{name:'Cargando audio'})).toBeVisible();expect(screen.queryByRole('button',{name:'Pausar audio'})).toBeNull();
  metadata(a);fireEvent.playing(a);expect(screen.getByRole('button',{name:'Pausar audio'})).toBeVisible();expect(screen.getByRole('slider')).toBeEnabled();
});
it('supports pause, resume, seek, ended and replay from the start',async()=>{
  mount();const a=await start();metadata(a);fireEvent.playing(a);a.currentTime=2;fireEvent.timeUpdate(a);
  expect(screen.getByLabelText('Tiempo de audio')).toHaveTextContent('0:02 / 0:07');fireEvent.click(screen.getByRole('button',{name:'Pausar audio'}));
  fireEvent.click(screen.getByRole('button',{name:'Reproducir audio'}));const b=audio();metadata(b);expect(b.currentTime).toBe(2);fireEvent.playing(b);
  fireEvent.change(screen.getByRole('slider'),{target:{value:'4'}});expect(b.currentTime).toBe(4);
  fireEvent.ended(b);fireEvent.click(screen.getByRole('button',{name:'Reproducir audio de nuevo'}));const c=audio();metadata(c);expect(c.currentTime).toBe(0);
});
it('does not restart working playback when polling changes signed URLs',async()=>{
  const refresh=vi.fn(async()=>null),view=mount(refresh);const a=await start();metadata(a);fireEvent.playing(a);
  view.rerender(<StrictMode><MessageAudio source="https://media.test/fresh" durationMillis={7000} refresh={refresh}/></StrictMode>);
  expect(audio()).toBe(a);expect(a.src).toBe('https://media.test/original');expect(play).toHaveBeenCalledTimes(1);expect(refresh).not.toHaveBeenCalled();
});
it('renews once after an unsupported/network media response and reports persistent failure',async()=>{
  const refresh=vi.fn(async()=> 'https://media.test/new'),view=mount(refresh);const a=await start();Object.defineProperty(a,'error',{value:{code:4}});fireEvent.error(a);
  await waitFor(()=>expect(audio()).not.toBe(a));expect(refresh).toHaveBeenCalledTimes(1);const b=audio();Object.defineProperty(b,'error',{value:{code:4}});fireEvent.error(b);
  await screen.findByRole('alert');expect(refresh).toHaveBeenCalledTimes(1);expect(screen.queryByRole('button',{name:'Renovar enlace'})).toBeNull();expect(screen.getByRole('button',{name:'Reproducir audio'})).toBeVisible();view.unmount();expect(b.getAttribute('src')).toBeNull();
});
it('reports decode failure separately and allows playback retry',async()=>{
  const refresh=vi.fn(async()=> 'https://media.test/new');mount(refresh);const a=await start();Object.defineProperty(a,'error',{value:{code:3}});fireEvent.error(a);
  expect(screen.getByRole('alert')).toHaveTextContent('decodificar');expect(refresh).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Reproducir audio'}));
  await waitFor(()=>expect(audio()).not.toBe(a));metadata(audio());fireEvent.playing(audio());expect(screen.queryByRole('alert')).toBeNull();
});
it('does not claim successful playback or renew a URL for an autoplay rejection',async()=>{
  play.mockRejectedValue(new DOMException('blocked','NotAllowedError'));const refresh=vi.fn(async()=>null);mount(refresh);await start();
  expect(await screen.findByRole('alert')).toHaveTextContent('bloqueó');expect(refresh).not.toHaveBeenCalled();
});
it('abandons a delayed renewal on cancellation and ignores obsolete events',async()=>{
  let resolve:((url:string)=>void)|undefined;const refresh=vi.fn(()=>new Promise<string>(r=>{resolve=r;}));mount(refresh);const a=await start();Object.defineProperty(a,'error',{value:{code:2}});fireEvent.error(a);
  fireEvent.click(screen.getByRole('button',{name:'Cancelar carga de audio'}));await act(async()=>resolve?.('https://media.test/late'));fireEvent.playing(a);
  expect(document.querySelector('audio')).toBeNull();expect(screen.queryByRole('button',{name:'Pausar audio'})).toBeNull();expect(play).toHaveBeenCalledTimes(1);
});
it('pauses when another player starts or the page hides and cleans up on unmount',async()=>{
  const view=mount();const a=await start();metadata(a);fireEvent.playing(a);const other=document.createElement('audio');document.body.append(other);fireEvent.play(other);
  expect(screen.getByRole('button',{name:'Reproducir audio'})).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Reproducir audio'}));const b=audio();metadata(b);fireEvent.playing(b);
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));expect(screen.getByRole('button',{name:'Reproducir audio'})).toBeVisible();
  view.unmount();expect(b.src).toBe('');other.remove();visibility.mockRestore();
});
it('switching playback abandons a pending URL renewal and unmount ignores late results',async()=>{
  let resolve:((url:string)=>void)|undefined;const refresh=vi.fn(()=>new Promise<string>(r=>{resolve=r;}));const view=mount(refresh);
  const a=await start();Object.defineProperty(a,'error',{value:{code:4}});fireEvent.error(a);
  const other=document.createElement('audio');document.body.append(other);fireEvent.play(other);
  await act(async()=>resolve?.('https://media.test/obsolete'));expect(document.querySelector('.chat-playback audio')).toBeNull();expect(play).toHaveBeenCalledTimes(1);
  view.unmount();other.remove();
});
it('a cancelled pending play promise cannot restart media and a refresh failure is actionable',async()=>{
  let reject:((error:unknown)=>void)|undefined;play.mockImplementation(()=>new Promise<void>((_,r)=>{reject=r;}));
  const refresh=vi.fn(async()=>{throw Error('Synthetic network failure');});mount(refresh);await start();
  fireEvent.click(screen.getByRole('button',{name:'Cancelar carga de audio'}));await act(async()=>reject?.(new DOMException('cancelled','AbortError')));
  expect(screen.queryByRole('alert')).toBeNull();play.mockResolvedValue();await start();const a=audio();Object.defineProperty(a,'error',{value:{code:4}});fireEvent.error(a);
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar este audio');expect(screen.queryByRole('button',{name:'Renovar enlace'})).toBeNull();
});

it('preserves renewal intent when Chrome pauses loading media before reporting an expired URL',async()=>{
 const refresh=vi.fn(async()=>'https://media.test/renewed');mount(refresh);const a=await start();fireEvent.pause(a);Object.defineProperty(a,'error',{value:{code:4}});fireEvent.error(a);await waitFor(()=>expect(audio()).not.toBe(a));expect(refresh).toHaveBeenCalledOnce();expect(audio().src).toBe('https://media.test/renewed');
});

it.each(['tab visibility','another player'] as const)('preserves fractional completion and one-click replay after %s',async interruption=>{
  mount();
  const other=document.createElement('audio');
  const visibility=vi.spyOn(document,'visibilityState','get');
  document.body.append(other);
  try {
    const first=await start();
    Object.defineProperty(first,'duration',{value:2.35});
    fireEvent.loadedMetadata(first);
    fireEvent.playing(first);
    first.currentTime=2.35;
    fireEvent.ended(first);
    // A final queued event can arrive after the browser resets its time.
    first.currentTime=0;
    fireEvent.timeUpdate(first);
    fireEvent.pause(first);
    expect(screen.getByLabelText('Tiempo de audio')).toHaveTextContent('0:03 / 0:03');
    if(interruption==='tab visibility') {
      visibility.mockReturnValue('hidden');
      fireEvent(document,new Event('visibilitychange'));
      visibility.mockReturnValue('visible');
      fireEvent(document,new Event('visibilitychange'));
    } else {
      fireEvent.play(other);
    }
    expect(first.isConnected).toBe(false);
    expect(play).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Tiempo de audio')).toHaveTextContent('0:03 / 0:03');
    fireEvent.click(screen.getByRole('button',{name:'Reproducir audio de nuevo'}));
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Tiempo de audio')).toHaveTextContent('0:00 / 0:03');
    const replay=audio();
    expect(replay).not.toBe(first);
    expect(replay.currentTime).toBe(0);
    fireEvent.ended(first);
    fireEvent.timeUpdate(first);
    fireEvent.playing(replay);
    expect(screen.getByRole('button',{name:'Pausar audio'})).toBeVisible();
  } finally {
    visibility.mockRestore();
    other.remove();
  }
});

it('recognizes natural completion if hiding precedes the queued ended event',async()=>{
 const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
 try {
   mount();const first=await start();metadata(first);fireEvent.playing(first);
   first.currentTime=7;Object.defineProperty(first,'ended',{value:true});
   fireEvent(document,new Event('visibilitychange'));
   fireEvent.ended(first);
   expect(screen.getByRole('button',{name:'Reproducir audio de nuevo'})).toBeVisible();
   expect(first.isConnected).toBe(false);
 } finally {visibility.mockRestore();}
});

it.each(['playing','paused','loading','automatic renewal'])('retiring a player during %s releases its element and ignores late work', async phase => {
  let renew: ((url: string) => void) | undefined;
  let rejectPlay: ((error: Error) => void) | undefined;
  play.mockImplementation(() => new Promise<void>((_, reject) => { rejectPlay = reject; }));
  const view = mount(() => new Promise<string>(resolve => { renew = resolve; }));
  const element = await start();
  if (phase === 'playing' || phase === 'paused') fireEvent.playing(element);
  if (phase === 'paused') fireEvent.click(screen.getByRole('button',{name:'Pausar audio'}));
  if (phase.endsWith('renewal')) {
    Object.defineProperty(element,'error',{value:{code:2}});
    fireEvent.error(element);

    expect(renew).toBeDefined();
  }
  view.unmount();
  expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.contexts).toContain(element);
  expect(element.isConnected).toBe(false);
  expect(element.hasAttribute('src')).toBe(false);
  await act(async () => { renew?.('https://media.test/obsolete'); rejectPlay?.(new Error('obsolete')); });
  fireEvent.playing(element);
  fireEvent.error(element);
  expect(play).toHaveBeenCalledOnce();
  expect(document.querySelector('audio')).toBeNull();
});

it.each(['loading','renewing'] as const)('an explicit stop while %s cancels the pending intent; a late callback cannot restart playback',async stage=>{
  let renew!: (url: string) => void;
  const refresh=vi.fn(()=>new Promise<string | null>(resolve=>{renew=resolve;}));
  mount(refresh);const a=await start();
  if(stage==='renewing'){Object.defineProperty(a,'error',{value:{code:4}});fireEvent.error(a);await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());}
  expect(screen.getByRole('status',{name:'Cargando audio'})).toBeVisible();
  act(()=>stopAudioWithin(document));
  // The loading indicator settles immediately.
  expect(screen.queryByRole('status',{name:'Cargando audio'})).toBeNull();
  expect(screen.getByRole('button',{name:'Reproducir audio'})).toBeVisible();
  const plays=play.mock.calls.length;
  if(stage==='renewing') await act(async()=>{renew('https://media.test/renewed');});
  else { fireEvent.playing(a); }
  expect(play).toHaveBeenCalledTimes(plays);
  expect(screen.queryByRole('button',{name:'Pausar audio'})).toBeNull();
});

it('an explicit stop scoped to another container leaves this player alone',async()=>{
  mount();const a=await start();metadata(a);fireEvent.playing(a);
  const elsewhere=document.createElement('section');document.body.append(elsewhere);
  act(()=>stopAudioWithin(elsewhere));
  expect(screen.getByRole('button',{name:'Pausar audio'})).toBeVisible();
  elsewhere.remove();
});
// The owning chat's draft keeps its focus (and an open virtual keyboard) across playback controls.
// fireEvent.mouseDown returns false only when the browser's focus transfer was actually cancelled.
function Owned({ owner = true, preview = false }: { owner?: boolean; preview?: boolean }) {
  const draft=useRef<HTMLTextAreaElement>(null);
  return <StrictMode><MessageAudio source="https://media.test/original" durationMillis={7000} refresh={preview ? undefined : async()=>null} draft={preview ? undefined : draft}/>
    <textarea aria-label="Mensaje" ref={owner ? draft : undefined}/><textarea aria-label="Detalle ajeno"/></StrictMode>;
}
const control=(name: string)=>screen.getByRole('button',{name});
it('keeps an owning focused draft through play, cancel, pause, seek, replay and retry with one playback per action',async()=>{
  render(<Owned/>);const draft=screen.getByRole('textbox',{name:'Mensaje'});draft.focus();
  const press=async(name: string)=>{expect(fireEvent.mouseDown(control(name),{button:0})).toBe(false);fireEvent.click(control(name));await act(async()=>{});expect(draft).toHaveFocus();};
  await press('Reproducir audio');expect(play).toHaveBeenCalledTimes(1);
  await press('Cancelar carga de audio');expect(control('Reproducir audio')).toBeVisible();expect(play).toHaveBeenCalledTimes(1);
  await press('Reproducir audio');metadata(audio());fireEvent.playing(audio());expect(play).toHaveBeenCalledTimes(2);
  await press('Pausar audio');expect(control('Reproducir audio')).toBeVisible();expect(play).toHaveBeenCalledTimes(2);
  // Native range seeking keeps its own pointer, drag and keyboard behavior.
  const seek=screen.getByRole('slider');expect(fireEvent.mouseDown(seek,{button:0})).toBe(true);
  fireEvent.change(seek,{target:{value:'4'}});expect(audio().currentTime).toBe(4);draft.focus();
  await press('Reproducir audio');metadata(audio());expect(audio().currentTime).toBe(4);fireEvent.playing(audio());expect(play).toHaveBeenCalledTimes(3);
  fireEvent.ended(audio());await press('Reproducir audio de nuevo');expect(play).toHaveBeenCalledTimes(4);
  const failed=audio();Object.defineProperty(failed,'error',{value:{code:3}});fireEvent.error(failed);
  expect(screen.getByRole('alert')).toHaveTextContent('decodificar');
  await press('Reproducir audio');expect(play).toHaveBeenCalledTimes(5);expect(audio()).not.toBe(failed);
});
it('never focuses its draft, nor holds an unrelated textarea or the recording preview',async()=>{
  const view=render(<Owned/>);
  expect(fireEvent.mouseDown(control('Reproducir audio'),{button:0})).toBe(true);expect(document.body).toHaveFocus();
  fireEvent.click(control('Reproducir audio'));await act(async()=>{});expect(document.body).toHaveFocus();
  view.unmount();render(<Owned owner={false}/>);screen.getByRole('textbox',{name:'Detalle ajeno'}).focus();
  expect(fireEvent.mouseDown(control('Reproducir audio'),{button:0})).toBe(true);
  cleanup();render(<Owned preview/>);screen.getByRole('textbox',{name:'Mensaje'}).focus();
  expect(fireEvent.mouseDown(control('Reproducir audio'),{button:0})).toBe(true);
});
it('starting another player cancels a pending renewal, even before any media event fires',async()=>{
  let resolve:((url:string)=>void)|undefined;const refresh=vi.fn(()=>new Promise<string>(r=>{resolve=r;}));
  render(<StrictMode><MessageAudio label="Primero" source="https://media.test/original" durationMillis={7000} refresh={refresh}/><MessageAudio label="Segundo" source="https://media.test/second" durationMillis={7000} refresh={async()=>null}/></StrictMode>);
  const [first,second]=[screen.getByRole('group',{name:'Primero'}),screen.getByRole('group',{name:'Segundo'})];
  fireEvent.click(first.querySelector('button')!);await act(async()=>{});const a=first.querySelector('audio')!;Object.defineProperty(a,'error',{value:{code:4}});fireEvent.error(a);
  await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());
  fireEvent.click(second.querySelector('button')!);await act(async()=>{});
  await act(async()=>resolve?.('https://media.test/obsolete'));
  expect(first.querySelector('audio')).toBeNull();expect(second.querySelector('audio')?.getAttribute('src')).toBe('https://media.test/second');expect(play).toHaveBeenCalledTimes(2);
  expect(first).toHaveAttribute('data-phase','paused');
});
