import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AudioComposer } from './AudioComposer';
import { chatFixture } from './fixtures';
import { admittedAudioFixture } from './audio.test-support';
import { inspectAudio } from './audio';
import { StrictMode } from 'react';
import { MessageAudio } from './MessageAudio';
import { replyPreview } from './ReplyQuote';
import type { ReservationOutcome } from './audioReservation';
import { AUDIO_FAILURE_COPY } from './audioFailure';
type Options={mimeType?:string;audioBitsPerSecond?:number};
class Recorder {
  static isTypeSupported:((type:string)=>boolean)|undefined = () => true;
  static last:Recorder;
  static output:BlobPart='incompatible bytes';
  /** Every construction attempt, including refused candidates. */
  static attempts:Options[]=[];
  static refuse:(options:Options)=>Error|null=()=>null;
  static refuseStart:(options:Options)=>Error|null=()=>null;
  static reportedMime='audio/mp4';
  static instances:Recorder[]=[];
  state='inactive'; mimeType=Recorder.reportedMime;
  onstop:(()=>void)|null=null; onerror:(()=>void)|null=null; ondataavailable:((e:{data:Blob})=>void)|null=null;
  constructor(_stream:unknown,readonly options:Options={}){Recorder.attempts.push(options);const refused=Recorder.refuse(options);if(refused)throw refused;Recorder.last=this;Recorder.instances.push(this);}
  start(){const refused=Recorder.refuseStart(this.options);if(refused){this.state='recording';throw refused;}this.state='recording';}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([Recorder.output])});this.onstop?.();}
}
let stop:ReturnType<typeof vi.fn>, get:ReturnType<typeof vi.fn>, send:ReturnType<typeof vi.fn<(file: Blob, durationMillis: number) => boolean>>;
let handoff:{fulfil:ReturnType<typeof vi.fn<(file: Blob, durationMillis: number) => ReservationOutcome>>;abandon:ReturnType<typeof vi.fn<() => void>>}, reserve:ReturnType<typeof vi.fn<() => typeof handoff | null>>;
beforeEach(()=>{stop=vi.fn();send=vi.fn(()=>true);handoff={fulfil:vi.fn((): ReservationOutcome => 'queued'),abandon:vi.fn()};reserve=vi.fn(()=>handoff);get=vi.fn().mockResolvedValue({getTracks:()=>[{stop}]});Recorder.output='incompatible bytes';Recorder.isTypeSupported=()=>true;Recorder.attempts=[];Recorder.instances=[];Recorder.refuse=()=>null;Recorder.refuseStart=()=>null;Recorder.reportedMime='audio/mp4';vi.stubGlobal('MediaRecorder',Recorder);Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:get}});
  Object.defineProperty(Blob.prototype,'arrayBuffer',{configurable:true,value:function(this:Blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsArrayBuffer(this);});}});
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=> 'blob:synthetic-audio')});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();Reflect.deleteProperty(navigator,'mediaDevices');});
const mount=()=>render(<AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);
it('requests only microphone access after an explicit gesture',async()=>{mount();expect(get).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');expect(get).toHaveBeenCalledWith({audio:true,video:false});});
it('permission denial is actionable and never uploads',async()=>{get.mockRejectedValue(new DOMException('denied','NotAllowedError'));mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));expect(await screen.findByRole('alert')).toHaveTextContent('Permití su uso');expect(send).not.toHaveBeenCalled();});
it('stops all microphone tracks on cancel',async()=>{mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Cancelar grabación'}));expect(stop).toHaveBeenCalled();expect(screen.queryByRole('timer')).toBeNull();expect(send).not.toHaveBeenCalled();});
it('stops tracks on unmount and ignores late callbacks',async()=>{const view=mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');view.unmount();expect(stop).toHaveBeenCalled();expect(send).not.toHaveBeenCalled();});
it('releases permission results arriving after unmount',async()=>{let resolve:((stream:unknown)=>void)|undefined;get.mockImplementation(()=>new Promise(r=>{resolve=r;}));const view=mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));view.unmount();await act(async()=>resolve?.({getTracks:()=>[{stop}]}));expect(stop).toHaveBeenCalled();});
it('does not claim that isTypeSupported proves byte compatibility, and a rejected recording never blocks a later valid one',async()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Detener'}));
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('no produjo un audio MP4/AAC compatible'));
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();expect(URL.createObjectURL).not.toHaveBeenCalled();expect(send).not.toHaveBeenCalled();
  // The failure is per attempt: the microphone stays available and the next explicit attempt clears the error.
  Recorder.output=admittedAudioFixture();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');
  expect(screen.queryByRole('alert')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Detener'}));
  expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();expect(get).toHaveBeenCalledTimes(2);
});
it('honors server guidance gate before asking for permissions',()=>{render(<AudioComposer policy={{...chatFixture().audioPolicy,enabled:false,unavailableReason:'GUIDANCE_REQUIRED'}} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);expect(screen.getByRole('button',{name:'Grabar audio'})).toBeDisabled();expect(screen.getByRole('button',{name:'Grabar audio'})).toHaveAccessibleDescription(/Avancen en las preguntas/);expect(get).not.toHaveBeenCalled();});
it('admits the structural fixture and exposes a preview only after byte inspection',async()=>{
  Recorder.output=admittedAudioFixture();expect(inspectAudio(Recorder.output,60000,2097152)).toBe(1000);
  mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Detener'}));
  expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Eliminar grabación'}));expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-audio');expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
});
it('hands composer focus to the next mode control when a mode switch removes the focused one',async()=>{
  Recorder.output=admittedAudioFixture();mount();
  const activate=(name:string)=>{const control=screen.getByRole('button',{name});control.focus();fireEvent.click(control);};
  activate('Grabar audio');await screen.findByRole('timer');
  expect(screen.getByRole('button',{name:'Detener'})).toHaveFocus();
  activate('Detener');await screen.findByLabelText('Vista previa del audio');
  expect(screen.getByRole('button',{name:'Enviar audio'})).toHaveFocus();
  activate('Eliminar grabación');
  expect(screen.getByRole('button',{name:'Grabar audio'})).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});
it('leaves an intentional blur and focus outside the composer alone across mode switches',async()=>{
  Recorder.output=admittedAudioFixture();
  render(<><input aria-label="Fuera del compositor"/><AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/></>);
  const mic=screen.getByRole('button',{name:'Grabar audio'});mic.focus();fireEvent.click(mic);await screen.findByRole('timer');
  // The person dismisses focus: a later switch must not take it back.
  act(()=>screen.getByRole('button',{name:'Detener'}).blur());await act(async()=>{});
  fireEvent.click(screen.getByRole('button',{name:'Detener'}));await screen.findByLabelText('Vista previa del audio');
  expect(document.body).toHaveFocus();
  const outside=screen.getByRole('textbox',{name:'Fuera del compositor'});outside.focus();
  fireEvent.click(screen.getByRole('button',{name:'Eliminar grabación'}));
  expect(outside).toHaveFocus();
});
it('never restores composer focus for a mode switch caused by the document becoming hidden',async()=>{
  mount();const mic=screen.getByRole('button',{name:'Grabar audio'});mic.focus();fireEvent.click(mic);await screen.findByRole('timer');
  expect(screen.getByRole('button',{name:'Detener'})).toHaveFocus();
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
  fireEvent(document,new Event('visibilitychange'));
  // The hidden-document cancellation removed the focused control; nothing takes focus while hidden or on return.
  expect(screen.queryByRole('timer')).toBeNull();expect(document.body).toHaveFocus();
  visibility.mockReturnValue('visible');fireEvent(document,new Event('visibilitychange'));await act(async()=>{});
  expect(document.body).toHaveFocus();expect(send).not.toHaveBeenCalled();visibility.mockRestore();
});
/** A pending permission prompt and a rendering update that runs the HTML focus-fixup rule on the disabled microphone. */
async function focusFixupDuringPermission(){
  let grant:((stream:unknown)=>void)|undefined,deny:((error:unknown)=>void)|undefined;
  get.mockImplementation(()=>new Promise((resolve,reject)=>{grant=resolve;deny=reject;}));
  mount();const mic=screen.getByRole('button',{name:'Grabar audio'});mic.focus();fireEvent.click(mic);
  expect(mic).toBeDisabled();expect(mic).toHaveFocus();
  // The next rendering update runs animation frames, then the focus-fixup rule: the disabled control loses focus.
  await act(()=>new Promise<void>(resolve=>{requestAnimationFrame(()=>resolve());}));
  expect(document.activeElement,'focus fixup needs the lockfile jsdom (31+): reinstall with npm ci').toBe(document.body);
  return {mic,grant:()=>act(async()=>{grant?.({getTracks:()=>[{stop}]});}),deny:()=>act(async()=>{deny?.(new DOMException('denied','NotAllowedError'));})};
}
it('focus fixup while permission is pending keeps ownership, so the recording hands focus to Detener',async()=>{
  const prompt=await focusFixupDuringPermission();
  await prompt.grant();
  expect(screen.getByRole('timer')).toBeVisible();expect(screen.getByRole('button',{name:'Detener'})).toHaveFocus();
});
it('ownership kept across focus fixup ends when the microphone is enabled again without focus',async()=>{
  const prompt=await focusFixupDuringPermission();
  await prompt.deny();
  expect(screen.getByRole('alert')).toHaveTextContent('Permití su uso');expect(prompt.mic).toBeEnabled();expect(document.body).toHaveFocus();
  // A later recording started without focusing the control (a tap that does not focus buttons) takes no focus.
  get.mockResolvedValue({getTracks:()=>[{stop}]});fireEvent.click(prompt.mic);await screen.findByRole('timer');
  expect(document.body).toHaveFocus();
});
it('a replaced composer owner never takes focus from its predecessor',async()=>{
  const props={policy:chatFixture().audioPolicy,disabled:false,onSend:send,reserve,onDirtyChange:()=>{}};
  const view=render(<AudioComposer key="one" {...props}/>);
  const mic=screen.getByRole('button',{name:'Grabar audio'});mic.focus();fireEvent.click(mic);await screen.findByRole('timer');
  expect(screen.getByRole('button',{name:'Detener'})).toHaveFocus();
  // Chat identity replacement remounts the composer (new key): the old owner is retired and releases the microphone.
  view.rerender(<AudioComposer key="two" {...props}/>);await act(async()=>{});
  expect(stop).toHaveBeenCalled();expect(screen.queryByRole('timer')).toBeNull();
  expect(screen.getByRole('button',{name:'Grabar audio'})).not.toHaveFocus();expect(document.body).toHaveFocus();
});
it('a detached recording returning as a preview later does not pull focus back from outside the composer',async()=>{
  Recorder.output=admittedAudioFixture();handoff.fulfil.mockReturnValue('rejected');
  render(<><input aria-label="Fuera del compositor"/><AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/></>);
  let finish:(()=>void)|undefined;const native=Blob.prototype.arrayBuffer;
  Object.defineProperty(Blob.prototype,'arrayBuffer',{configurable:true,value:function(this:Blob){const pending=native.call(this);return new Promise(resolve=>{finish=()=>resolve(pending);});}});
  const mic=screen.getByRole('button',{name:'Grabar audio'});mic.focus();fireEvent.click(mic);await screen.findByRole('timer');
  const direct=screen.getByRole('button',{name:'Enviar audio'});direct.focus();fireEvent.click(direct);
  const outside=screen.getByRole('textbox',{name:'Fuera del compositor'});outside.focus();
  await act(async()=>{finish?.();});
  expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();
  expect(outside).toHaveFocus();
  Object.defineProperty(Blob.prototype,'arrayBuffer',{configurable:true,value:native});
});
it('reserves a direct send at stop, releases the composer and hands the validated bytes to the reservation',async()=>{
  Recorder.output=admittedAudioFixture();const dirty=vi.fn();
  render(<AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={dirty}>{mic=><div><input aria-label="Texto"/>{mic}</div>}</AudioComposer>);
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));
  // The queue position is reserved synchronously; the text box is available while bytes are prepared.
  expect(reserve).toHaveBeenCalledTimes(1);expect(screen.queryByRole('timer')).toBeNull();expect(screen.getByRole('textbox',{name:'Texto'})).toBeEnabled();
  await waitFor(()=>expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  const [file,duration]=handoff.fulfil.mock.calls[0]!;expect(file.type).toBe('audio/mp4');expect(duration).toBe(1000);
  expect(send).not.toHaveBeenCalled();expect(handoff.abandon).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(dirty).toHaveBeenLastCalledWith(false);
});
it('abandons a direct-send reservation when the recorded bytes are incompatible',async()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));
  await waitFor(()=>expect(handoff.abandon).toHaveBeenCalledTimes(1));
  expect(handoff.fulfil).not.toHaveBeenCalled();expect(screen.getByRole('alert')).toHaveTextContent('El audio no se envió. Este navegador no produjo un audio MP4/AAC compatible');
  expect(screen.getByRole('button',{name:'Grabar audio'})).toBeEnabled();
});it('keeps the preview and explains when the queue refuses a previewed audio',async()=>{
  Recorder.output=admittedAudioFixture();send.mockReturnValue(false);mount();
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Detener'}));await screen.findByLabelText('Vista previa del audio');
  fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos agregar el audio');
  expect(screen.getByLabelText('Vista previa del audio')).toBeVisible();expect(screen.getByRole('button',{name:'Eliminar grabación'})).toBeEnabled();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
});
it('applies local backpressure without discarding a preview or a recording',async()=>{
  Recorder.output=admittedAudioFixture();const props={policy:chatFixture().audioPolicy,disabled:false,onSend:send,reserve,onDirtyChange:()=>{}};
  const view=render(<AudioComposer {...props} capacity={false}/>);
  const mic=screen.getByRole('button',{name:'Grabar audio'});expect(mic).toBeDisabled();expect(mic).toHaveAccessibleDescription('Esperá a que se envíen los mensajes pendientes para grabar otro audio.');
  view.rerender(<AudioComposer {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');
  view.rerender(<AudioComposer {...props} capacity={false}/>);expect(screen.getByRole('timer')).toBeVisible();
  // Without capacity a direct send keeps the recording as a preview instead of reserving.
  fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();
  expect(reserve).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Enviar audio'})).toBeDisabled();
  view.rerender(<AudioComposer {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));expect(send).toHaveBeenCalledTimes(1);
});it('cancels recording and stops tracks on background transition',async()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));
  expect(stop).toHaveBeenCalled();expect(screen.queryByRole('timer')).toBeNull();expect(send).not.toHaveBeenCalled();visibility.mockRestore();
});
it('cancels a pending permission request and releases the late stream without recording',async()=>{
  vi.useFakeTimers();
  let resolve:((stream:unknown)=>void)|undefined;get.mockImplementation(()=>new Promise(r=>{resolve=r;}));mount();
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));
  // The composer's hidden announcement region is always present; the permission notice is not, until 500 ms.
  expect(screen.queryByText(/Esperando permiso/)).toBeNull();
  await act(async()=>{await vi.advanceTimersByTimeAsync(500);});
  expect(screen.getByText(/Esperando permiso/)).toHaveAttribute('role','status');
  expect(screen.queryByRole('button',{name:'Cancelar grabación'})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Cancelar solicitud'}));await act(async()=>resolve?.({getTracks:()=>[{stop}]}));
  expect(stop).toHaveBeenCalled();expect(screen.queryByRole('timer')).toBeNull();expect(send).not.toHaveBeenCalled();
});
it('releases the preview once the queue admits it, without upload animation or a second send',async()=>{
  Recorder.output=admittedAudioFixture();
  mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Detener'}));await screen.findByLabelText('Vista previa del audio');
  const button=screen.getByRole('button',{name:'Enviar audio'});fireEvent.click(button);fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(1);expect(send.mock.calls[0]?.[1]).toBe(1000);expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-audio');
  expect(screen.getByRole('button',{name:'Grabar audio'})).toBeEnabled();
});it('disables recording when the server quota is exhausted',()=>{
  render(<AudioComposer policy={{...chatFixture().audioPolicy,remainingMessages:0}} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);
  expect(screen.getByRole('button',{name:'Grabar audio'})).toBeDisabled();expect(get).not.toHaveBeenCalled();
});
it('does not duplicate permission or recording under StrictMode and cancels cleanly',async()=>{
  const view=render(<StrictMode><AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/></StrictMode>);
  const mic=screen.getByRole('button',{name:'Grabar audio'});expect(mic.querySelector('svg')).not.toBeNull();expect(mic.textContent).toBe('');
  fireEvent.click(mic);await screen.findByRole('timer');expect(get).toHaveBeenCalledTimes(1);view.unmount();expect(stop).toHaveBeenCalledTimes(1);
});
it('uses the inspected Android send disposition at the recording limit after validating bytes',async()=>{
  vi.useFakeTimers();Recorder.output=admittedAudioFixture();
  render(<AudioComposer policy={{...chatFixture().audioPolicy,maxDurationMillis:2000}} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));});
  expect(screen.getByRole('timer')).toHaveTextContent('/ 2 s');
  await act(async()=>{await vi.advanceTimersByTimeAsync(1600);});vi.useRealTimers();
  await waitFor(()=>expect(handoff.fulfil).toHaveBeenCalledTimes(1));expect(reserve).toHaveBeenCalledTimes(1);expect(stop).toHaveBeenCalled();
});
it('cancels active recording when a refreshed authoritative quota removes eligibility',async()=>{
  const view=mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');const old=Recorder.last;
  view.rerender(<AudioComposer policy={{...chatFixture().audioPolicy,remainingMessages:0}} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);
  expect(screen.queryByRole('timer')).toBeNull();expect(stop).toHaveBeenCalled();await act(async()=>old.onstop?.());expect(send).not.toHaveBeenCalled();
});
it('keeps a direct send owned by its reservation while stop/byte validation is asynchronous',async()=>{
  Recorder.output=admittedAudioFixture();const other=vi.fn(()=>true),otherReserve=vi.fn(()=>null);const view=mount();
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));
  view.rerender(<AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={other} reserve={otherReserve} onDirtyChange={()=>{}}/>);
  await waitFor(()=>expect(handoff.fulfil).toHaveBeenCalledTimes(1));expect(other).not.toHaveBeenCalled();expect(otherReserve).not.toHaveBeenCalled();
});it('reports preview playback errors without discarding the validated audio',async()=>{
  Recorder.output=admittedAudioFixture();mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Detener'}));
  vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();vi.spyOn(HTMLMediaElement.prototype,'load').mockImplementation(()=>{});
  const preview=await screen.findByRole('group',{name:'Vista previa del audio'});fireEvent.click(within(preview).getByRole('button',{name:'Reproducir audio'}));
  const audio=preview.querySelector('audio')!;Object.defineProperty(audio,'error',{value:{code:4}});fireEvent.error(audio);
  // The local preview has no signed URL to renew: it fails once with draft-specific, actionable copy.
  expect(await within(preview).findByRole('alert')).toHaveTextContent('No pudimos reproducir la vista previa');expect(preview).toBeVisible();expect(screen.getByRole('button',{name:'Eliminar grabación'})).toBeEnabled();expect(send).not.toHaveBeenCalled();
});
it('keeps text messaging available during permission and lets Escape abandon it',async()=>{
  get.mockImplementation(()=>new Promise(()=>{}));const dirty=vi.fn();
  render(<AudioComposer policy={chatFixture().audioPolicy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={dirty}>{mic=><div><input aria-label="Texto"/>{mic}</div>}</AudioComposer>);
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));fireEvent.change(screen.getByRole('textbox'),{target:{value:'Texto pendiente'}});
  expect(screen.getByRole('textbox')).toHaveValue('Texto pendiente');expect(dirty).not.toHaveBeenCalledWith(true);expect(screen.queryByRole('button',{name:'Cancelar grabación'})).toBeNull();
  fireEvent.keyDown(screen.getByRole('textbox'),{key:'Escape'});expect(screen.queryByText(/Esperando permiso/)).toBeNull();expect(screen.getByRole('textbox')).toHaveValue('Texto pendiente');
});
it('times out an unresolved permission request and releases a late grant without recording',async()=>{
  vi.useFakeTimers();let grant:((stream:unknown)=>void)|undefined;get.mockImplementation(()=>new Promise(r=>{grant=r;}));mount();
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
  expect(screen.getByRole('alert')).toHaveTextContent('sin respuesta');expect(screen.getByRole('button',{name:'Grabar audio'})).toBeEnabled();
  await act(async()=>grant?.({getTracks:()=>[{stop}]}));expect(stop).toHaveBeenCalled();expect(screen.queryByRole('timer')).toBeNull();
});
it('shows finite available quota and allows dismissal without hiding a changed count', () => {
  const props = { disabled: false, onSend: send, reserve, onDirtyChange: () => {} };
  const policy = { ...chatFixture().audioPolicy, remainingMessages: 2 };
  const view = render(<AudioComposer {...props} policy={policy}/>);
  expect(screen.getByText('Te quedan 2 audios disponibles.')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Ocultar aviso de audio' }));
  view.rerender(<AudioComposer {...props} policy={{ ...policy }}/>);
  expect(screen.queryByText('Te quedan 2 audios disponibles.')).toBeNull();
  expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeEnabled();

  view.rerender(<AudioComposer {...props} policy={{ ...policy, remainingMessages: 1 }}/>);
  expect(screen.getByText('Te queda 1 audio disponible.')).toBeVisible();

  view.rerender(<AudioComposer {...props} policy={{ ...policy, remainingMessages: 0 }}/>);
  expect(screen.queryByText('Te queda 1 audio disponible.')).toBeNull();
  expect(screen.getByText('Alcanzaste el límite de audios.', { selector: 'p' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeDisabled();
  expect(get).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
});
it('marks only the positive quota notice as optional for the compact chat viewport', () => {
  const props = { disabled: false, onSend: send, reserve, onDirtyChange: () => {} };
  const policy = { ...chatFixture().audioPolicy, remainingMessages: 1 };
  const view = render(<AudioComposer {...props} policy={policy}/>);
  expect(screen.getByText('Te queda 1 audio disponible.').closest('.chat-composer-support')).toHaveAttribute('data-optional-notice');
  view.rerender(<AudioComposer {...props} policy={{ ...policy, remainingMessages: 0 }}/>);
  expect(screen.getByText('Alcanzaste el límite de audios.', { selector: 'p' }).closest('.chat-composer-support')).not.toHaveAttribute('data-optional-notice');
});

it('does not invent available quota during admission, recovery or policy restrictions', () => {
  const props = { disabled: false, onSend: send, reserve, onDirtyChange: () => {} };
  const policy = { ...chatFixture().audioPolicy, remainingMessages: 1 };
  const copy = 'Te queda 1 audio disponible.';
  const view = render(<AudioComposer {...props} policy={policy}/>);
  expect(screen.getByText(copy)).toBeVisible();

  view.rerender(<AudioComposer {...props} policy={policy} quotaUnsettled/>);
  expect(screen.queryByText(copy)).toBeNull();

  view.rerender(<AudioComposer {...props} policy={policy} capacity={false}/>);
  expect(screen.queryByText(copy)).toBeNull();

  view.rerender(<AudioComposer {...props} policy={policy} writeUnverified/>);
  expect(screen.queryByText(copy)).toBeNull();

  view.rerender(<AudioComposer {...props} policy={policy} disabled/>);
  expect(screen.queryByText(copy)).toBeNull();

  view.rerender(<AudioComposer {...props} policy={{ ...policy, remainingMessages: null }}/>);
  expect(screen.queryByText(/audios? disponibles/)).toBeNull();

  view.rerender(<AudioComposer {...props} policy={null}/>);
  expect(screen.queryByText(/audios? disponibles/)).toBeNull();

  view.rerender(<AudioComposer {...props} policy={{ ...policy, enabled: false, unavailableReason: 'GUIDANCE_REQUIRED' }}/>);
  expect(screen.queryByText(copy)).toBeNull();
  expect(screen.getByText('Avancen en las preguntas guiadas para habilitar audios.', { selector: 'p' })).toBeVisible();

  view.rerender(<AudioComposer {...props} policy={{ ...policy, enabled: false, unavailableReason: 'FEATURE_DISABLED' }}/>);
  expect(screen.queryByText(copy)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Grabar audio' })).toBeNull();

  view.rerender(<AudioComposer {...props} policy={policy}/>);
  expect(screen.getByText(copy)).toBeVisible();
  expect(get).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
});

it('dismisses quota copy without changing eligibility and does not show it again on polling',()=>{
  const policy={...chatFixture().audioPolicy,enabled:false,remainingMessages:0,unavailableReason:'LIMIT_REACHED'};
  const view=render(<AudioComposer policy={policy} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);
  expect(screen.getByRole('button',{name:'Grabar audio'})).toHaveAccessibleDescription('Alcanzaste el límite de audios.');
  fireEvent.click(screen.getByRole('button',{name:'Ocultar aviso de audio'}));
  view.rerender(<AudioComposer policy={{...policy}} disabled={false} onSend={send} reserve={reserve} onDirtyChange={()=>{}}/>);
  expect(screen.queryByRole('button',{name:'Ocultar aviso de audio'})).toBeNull();expect(screen.getByRole('button',{name:'Grabar audio'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));expect(get).not.toHaveBeenCalled();
});
it('hides quota information only after a subsequent text confirmation and preserves other policy copy',()=>{
  const policy={...chatFixture().audioPolicy,enabled:false,remainingMessages:0,unavailableReason:'LIMIT_REACHED'};
  const props={disabled:false,onSend:send, reserve,onDirtyChange:()=>{}};
  const view=render(<AudioComposer {...props} policy={policy} textConfirmationVersion={2}/>);
  expect(screen.getByRole('button',{name:'Ocultar aviso de audio'})).toBeVisible();
  view.rerender(<AudioComposer {...props} policy={{...policy}} textConfirmationVersion={2}/>);expect(screen.getByRole('button',{name:'Ocultar aviso de audio'})).toBeVisible();
  view.rerender(<AudioComposer {...props} policy={{...policy}} textConfirmationVersion={3}/>);expect(screen.queryByRole('button',{name:'Ocultar aviso de audio'})).toBeNull();
  expect(screen.getByRole('button',{name:'Grabar audio'})).toBeDisabled();
  view.rerender(<AudioComposer {...props} policy={{...policy,remainingMessages:1,unavailableReason:'GUIDANCE_REQUIRED'}} textConfirmationVersion={4}/>);
  expect(screen.getByRole('button',{name:'Ocultar aviso de audio'})).toBeVisible();expect(screen.getByRole('button',{name:'Grabar audio'})).toBeDisabled();
});

it.each([
  ['rejected', 'No pudimos agregar el audio'],
  ['expired', 'tardó demasiado en prepararse'],
] as const)('restores a recoverable recording as the preview when its reservation is %s', async (outcome, copy) => {
  Recorder.output = admittedAudioFixture();
  handoff.fulfil.mockReturnValue(outcome);
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  await waitFor(() => expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  // Nothing was admitted: the recording is offered back instead of being silently lost.
  expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent(copy);
  expect(send).not.toHaveBeenCalled();
});
it.each([
  ['cancelled', null],
  ['retired', null],
  ['restricted', 'El chat ya no admite este audio'],
] as const)('never resurrects a %s reservation as a preview', async (outcome, copy) => {
  Recorder.output = admittedAudioFixture();
  handoff.fulfil.mockReturnValue(outcome);
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  await waitFor(() => expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  if (copy) expect(screen.getByRole('alert')).toHaveTextContent(copy); else expect(screen.queryByRole('alert')).toBeNull();
});
/** Gate only the first byte read: the detached recording's preparation stays pending until released. */
function deferFirstPreparation() {
  const original = Blob.prototype.arrayBuffer;
  let release!: () => void, calls = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: function (this: Blob) {
    return ++calls === 1 ? gate.then(() => original.call(this)) : original.call(this);
  } });
  return release;
}
it('never overwrites a newer recording draft with an older detached outcome', async () => {
  Recorder.output = admittedAudioFixture();
  const release = deferFirstPreparation();
  handoff.fulfil.mockReturnValue('rejected');
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  // A newer generation records and previews while the older bytes are still being prepared.
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
  await screen.findByLabelText('Vista previa del audio');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  await act(async () => { release(); });
  await waitFor(() => expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  expect(await screen.findByRole('alert')).toHaveTextContent('Conservamos tu grabación actual');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
});
it('abandons a deferred preparation with feedback when the policy withdraws audio meanwhile', async () => {
  Recorder.output = admittedAudioFixture();
  const release = deferFirstPreparation();
  const view = mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  view.rerender(<AudioComposer policy={{ ...chatFixture().audioPolicy, enabled: false, unavailableReason: 'CHAT_NOT_WRITABLE' }} disabled={false} onSend={send} reserve={reserve} onDirtyChange={() => {}}/>);
  await act(async () => { release(); });
  await waitFor(() => expect(handoff.abandon).toHaveBeenCalledTimes(1));
  expect(handoff.fulfil).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Los audios ya no están disponibles');
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
});
it('lets a disposed composer hand late bytes to the session without presenting them', async () => {
  Recorder.output = admittedAudioFixture();
  const release = deferFirstPreparation();
  handoff.fulfil.mockReturnValue('retired');
  const view = mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  view.unmount();
  await act(async () => { release(); });
  // The reservation, not the unmounted composer, decides; retired bytes are dropped.
  await waitFor(() => expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});
it('keeps recording through connection loss and submits the preview only on explicit send after recovery', async () => {
  Recorder.output = admittedAudioFixture();
  const props = {policy:chatFixture().audioPolicy, disabled:false, onSend:send, reserve, onDirtyChange:()=>{}};
  const view = render(<AudioComposer {...props}/>);
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));
  await screen.findByRole('timer');
  view.rerender(<AudioComposer {...props} writeUnverified/>);
  expect(stop).not.toHaveBeenCalled();
  expect(screen.getByRole('button',{name:'Enviar audio'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Detener'}));
  const preview = await screen.findByLabelText('Vista previa del audio');
  expect(screen.getByRole('button',{name:'Enviar audio'})).toBeDisabled();
  view.rerender(<AudioComposer {...props}/>);
  expect(screen.getByLabelText('Vista previa del audio')).toBe(preview);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));
  expect(send).toHaveBeenCalledTimes(1);
});

it('keeps the limit-stop result as a draft while offline', async () => {
  vi.useFakeTimers();
  Recorder.output = admittedAudioFixture();
  const props = {policy:{...chatFixture().audioPolicy,maxDurationMillis:2000}, disabled:false, onSend:send, reserve, onDirtyChange:()=>{}};
  const view = render(<AudioComposer {...props}/>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Grabar audio'})));
  view.rerender(<AudioComposer {...props} writeUnverified/>);
  await act(async()=>{ await vi.advanceTimersByTimeAsync(1600); });
  vi.useRealTimers();
  expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();
  view.rerender(<AudioComposer {...props}/>);
  expect(send).not.toHaveBeenCalled();
});

it('leaves a reserved direct send to the session when the connection drops during byte preparation', async () => {
  const bytes = admittedAudioFixture();
  let finish!: () => void;
  vi.spyOn(Blob.prototype,'arrayBuffer').mockImplementation(() => new Promise(resolve => {
    finish = () => resolve(bytes);
  }));
  const props = {policy:chatFixture().audioPolicy, disabled:false, onSend:send, reserve, onDirtyChange:()=>{}};
  const view = render(<AudioComposer {...props}/>);
  fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));
  await screen.findByRole('timer');
  fireEvent.click(screen.getByRole('button',{name:'Enviar audio'}));
  expect(reserve).toHaveBeenCalledTimes(1);
  // The session's offline hold, not the composer, decides whether the reserved intent may be uploaded.
  view.rerender(<AudioComposer {...props} writeUnverified/>);
  view.rerender(<AudioComposer {...props}/>);
  await act(async () => finish());
  expect(handoff.fulfil).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull();
  expect(send).not.toHaveBeenCalled();
});it('labels the draft preview with the same encoded-duration policy as the sent message player and reply quote',async()=>{
  Recorder.output=admittedAudioFixture();mount();fireEvent.click(screen.getByRole('button',{name:'Grabar audio'}));await screen.findByRole('timer');fireEvent.click(screen.getByRole('button',{name:'Detener'}));
  const preview=await screen.findByRole('group',{name:'Vista previa del audio'});
  // One accessible player: no native <audio controls> label that could contradict the clock.
  expect(document.querySelector('audio[controls]')).toBeNull();
  expect(within(preview).getByLabelText('Tiempo de audio')).toHaveTextContent('0:00 / 0:01');
  expect(screen.getByText('Audio listo para enviar')).toBeVisible();
  render(<MessageAudio source="blob:sent" durationMillis={1000}/>);
  expect(within(screen.getByRole('group',{name:'Mensaje de audio'})).getByLabelText('Tiempo de audio')).toHaveTextContent('0:00 / 0:01');
  expect(replyPreview({type:'MESSAGE',targetId:'a',previewText:null,senderId:'me',messageType:'AUDIO',audioDurationMillis:1000},'me',undefined,undefined).text).toBe('Mensaje de audio (0:01)');
});

// IOS-01A — native recording negotiation and per-attempt recovery. Mocked recorders exercise the
// composer's ownership and fallback logic only; they say nothing about real browser codecs.
const preferred = { mimeType: 'audio/mp4;codecs=mp4a.40.2', audioBitsPerSecond: 64000 };
const domError = (name: string) => new DOMException('synthetic', name);
const record = async () => { fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' })); await screen.findByRole('timer'); };

it.each([
  ['MediaRecorder is missing', () => vi.stubGlobal('MediaRecorder', undefined), 'unsupported'],
  ['getUserMedia is missing', () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined }), 'unsupported'],
  ['the context is insecure', () => vi.stubGlobal('isSecureContext', false), 'insecure'],
] as const)('explains visibly and accessibly, without requesting the microphone, when %s', (_case, arrange, kind) => {
  // Exact copy strings: no regular expressions built from text.
  const copy = AUDIO_FAILURE_COPY[kind];
  arrange(); mount();
  const mic = screen.getByRole('button', { name: 'Grabar audio' });
  expect(mic).toBeDisabled(); expect(mic).toHaveAccessibleDescription(copy);
  // Visible on touch devices, not only in the disabled button's tooltip.
  expect(screen.getByText(copy, { selector: 'p' })).toBeVisible();
  expect(screen.queryByText(/audios? disponibles/)).toBeNull();
  fireEvent.click(mic); expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Ocultar aviso de audio' }));
  expect(screen.queryByText(copy, { selector: 'p' })).toBeNull();
});
it('keeps the established Chromium MP4/AAC configuration as the first and only attempt when it works', async () => {
  mount(); await record();
  expect(Recorder.attempts).toEqual([preferred]); expect(get).toHaveBeenCalledTimes(1);
});
it('records when isTypeSupported is missing, and a throwing probe never breaks rendering', async () => {
  Recorder.isTypeSupported = undefined; const view = mount(); await record();
  expect(Recorder.attempts).toEqual([preferred]);
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar grabación' })); view.unmount();
  Recorder.attempts = []; Recorder.isTypeSupported = () => { throw new Error('probe'); };
  mount(); expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeEnabled(); await record();
  expect(Recorder.attempts).toEqual([preferred]);
});
it('tries the native default once when every MP4 probe answers false, and admits only validated bytes', async () => {
  Recorder.isTypeSupported = () => false; Recorder.reportedMime = ''; Recorder.output = admittedAudioFixture();
  mount(); await record();
  expect(Recorder.attempts).toEqual([{}]);
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  await waitFor(() => expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  // An empty native label does not block genuine MP4/AAC; the admitted file is normalized afterwards.
  expect(handoff.fulfil.mock.calls[0]?.[0].type).toBe('audio/mp4'); expect(reserve).toHaveBeenCalledTimes(1);
});
it('falls back from a refused bitrate to the bitrate-free candidate on the same stream after one permission request', async () => {
  Recorder.refuse = options => options.audioBitsPerSecond ? domError('NotSupportedError') : null;
  mount();
  const mic = screen.getByRole('button', { name: 'Grabar audio' }); fireEvent.click(mic); fireEvent.click(mic);
  await screen.findByRole('timer');
  expect(Recorder.attempts).toEqual([preferred, { mimeType: 'audio/mp4;codecs=mp4a.40.2' }]);
  expect(get).toHaveBeenCalledTimes(1); expect(stop).not.toHaveBeenCalled();
});
it('detaches and stops a candidate whose start() fails, so it cannot install chunks, previews or errors', async () => {
  Recorder.refuseStart = options => options.mimeType === 'audio/mp4;codecs=mp4a.40.2' ? domError('NotSupportedError') : null;
  Recorder.output = admittedAudioFixture(); mount(); await record();
  expect(Recorder.attempts).toEqual([preferred, { mimeType: 'audio/mp4;codecs=mp4a.40.2' }, { mimeType: 'audio/mp4', audioBitsPerSecond: 64000 }]);
  const failed = Recorder.instances.slice(0, 2);
  expect(failed).toHaveLength(2);
  for (const candidate of failed) {
    expect(candidate.state).toBe('inactive');
    expect(candidate.ondataavailable).toBeNull(); expect(candidate.onstop).toBeNull(); expect(candidate.onerror).toBeNull();
  }
  // The shared microphone stream survived the failed candidates.
  expect(stop).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
  expect(await screen.findByLabelText('Vista previa del audio')).toBeVisible();
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1); expect(screen.queryByRole('alert')).toBeNull();
});
it('releases every track when all candidates are refused and lets a later explicit attempt succeed', async () => {
  Recorder.refuse = () => domError('NotSupportedError'); mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos iniciar la grabación');
  expect(Recorder.attempts).toEqual([preferred, { mimeType: 'audio/mp4;codecs=mp4a.40.2' }, { mimeType: 'audio/mp4', audioBitsPerSecond: 64000 }, { mimeType: 'audio/mp4' }, {}]);
  expect(get).toHaveBeenCalledTimes(1); expect(stop).toHaveBeenCalledTimes(1); expect(screen.queryByRole('timer')).toBeNull();
  Recorder.refuse = () => null; await record(); expect(get).toHaveBeenCalledTimes(2);
});
it.each([
  ['NotAllowedError', 'Permití su uso'],
  ['NotFoundError', 'No encontramos un micrófono disponible'],
  ['NotReadableError', 'No encontramos un micrófono disponible'],
  ['UnknownError', 'No pudimos usar el micrófono'],
] as const)('reports a %s microphone failure distinctly, once, without recorder fallback', async (name, copy) => {
  get.mockRejectedValue(domError(name)); mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(copy);
  expect(get).toHaveBeenCalledTimes(1); expect(Recorder.attempts).toEqual([]);
  expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeEnabled();
});
it('does not fall back after a non-option recorder failure', async () => {
  Recorder.refuse = () => domError('SecurityError'); mount();
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos iniciar la grabación');
  expect(Recorder.attempts).toHaveLength(1); expect(stop).toHaveBeenCalledTimes(1);
});
it.each([
  ['the policy is withdrawn', { policy: { ...chatFixture().audioPolicy, enabled: false, unavailableReason: 'CHAT_NOT_WRITABLE' as const } }],
  ['local capacity is exhausted', { capacity: false }],
])('starts no recorder when %s during the permission prompt and releases the late stream', async (_case, change) => {
  let grant: ((stream: unknown) => void) | undefined; get.mockImplementation(() => new Promise(resolve => { grant = resolve; }));
  const props = { policy: chatFixture().audioPolicy, disabled: false, onSend: send, reserve, onDirtyChange: () => {} };
  const view = render(<AudioComposer {...props}/>);
  fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  view.rerender(<AudioComposer {...props} {...change}/>);
  await act(async () => grant?.({ getTracks: () => [{ stop }] }));
  expect(stop).toHaveBeenCalledTimes(1); expect(Recorder.attempts).toEqual([]); expect(screen.queryByRole('timer')).toBeNull();
});
it('releases the microphone and allows a new attempt after an established recording is interrupted', async () => {
  mount(); await record(); const interrupted = Recorder.last;
  act(() => interrupted.onerror?.());
  expect(await screen.findByRole('alert')).toHaveTextContent('La grabación se interrumpió');
  expect(stop).toHaveBeenCalledTimes(1); expect(screen.queryByRole('timer')).toBeNull();
  // No automatic restart; the late stop of the interrupted recorder cannot produce a preview.
  expect(Recorder.attempts).toHaveLength(1); await act(async () => interrupted.onstop?.());
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  await record(); expect(get).toHaveBeenCalledTimes(2);
});
it.each([
  ['empty output', '', 'La grabación quedó vacía'],
  ['WebM bytes labelled as MP4', new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]), 'no produjo un audio MP4/AAC compatible'],
  ['a truncated MP4', admittedAudioFixture().slice(0, 60), 'no tiene audio válido'],
] as const)('rejects %s with specific feedback and keeps recording available', async (_case, output, copy) => {
  Recorder.output = output; mount(); await record();
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(copy);
  expect(screen.queryByLabelText('Vista previa del audio')).toBeNull(); expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeEnabled();
});
it('shows a privacy-preserving admission detail beside a rejected recording and clears it on the next attempt (WEB-AUDIO-03)', async () => {
  Recorder.reportedMime = 'audio/webm;codecs=opus'; Recorder.output = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);
  mount(); await record(); fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(AUDIO_FAILURE_COPY.format);
  expect(alert).toHaveTextContent('Detalle técnico: admisión container · pedido audio/mp4;codecs=mp4a.40.2 · grabador audio/webm;codecs=opus · contenedor webm · 8 bytes');
  Recorder.reportedMime = 'audio/mp4'; Recorder.output = admittedAudioFixture(); await record();
  expect(screen.queryByText(/Detalle técnico/)).toBeNull();
});
it('keeps the admission detail for a direct send whose recording is rejected after detaching', async () => {
  Recorder.isTypeSupported = () => false; Recorder.reportedMime = ''; Recorder.output = new TextEncoder().encode('OggS\0\u0002\0\0');
  mount(); await record(); fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  await waitFor(() => expect(handoff.abandon).toHaveBeenCalledTimes(1));
  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent(`El audio no se envió. ${AUDIO_FAILURE_COPY.format}`);
  expect(alert).toHaveTextContent('Detalle técnico: admisión container · pedido predeterminado · grabador sin tipo · contenedor ogg · 8 bytes');
  expect(handoff.fulfil).not.toHaveBeenCalled();
});
it('enforces the encoded-duration limit and the size limit before reading the bytes', async () => {
  Recorder.output = admittedAudioFixture(3000);
  const view = render(<AudioComposer policy={{ ...chatFixture().audioPolicy, maxDurationMillis: 2000 }} disabled={false} onSend={send} reserve={reserve} onDirtyChange={() => {}}/>);
  await record(); fireEvent.click(screen.getByRole('button', { name: 'Detener' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('supera la duración permitida'); view.unmount();
  const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
  Recorder.output = admittedAudioFixture();
  render(<AudioComposer policy={{ ...chatFixture().audioPolicy, maxFileSizeBytes: 10 }} disabled={false} onSend={send} reserve={reserve} onDirtyChange={() => {}}/>);
  await record(); act(() => { Recorder.last.ondataavailable?.({ data: new Blob([Recorder.output]) }); });
  expect(await screen.findByRole('alert')).toHaveTextContent('supera el tamaño permitido');
  expect(read).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
});
it('lets an older detached failure abandon only its own reservation without touching a newer recording', async () => {
  const release = deferFirstPreparation();
  const second = { fulfil: vi.fn((): ReservationOutcome => 'queued'), abandon: vi.fn() };
  reserve.mockReturnValueOnce(handoff).mockReturnValueOnce(second);
  mount(); await record();
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  Recorder.output = admittedAudioFixture(); await record();
  await act(async () => { release(); });
  await waitFor(() => expect(handoff.abandon).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('alert')).toHaveTextContent('El audio no se envió');
  // The newer recording keeps running and is still sent through its own reservation.
  expect(screen.getByRole('timer')).toBeVisible(); expect(stop).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  await waitFor(() => expect(second.fulfil).toHaveBeenCalledTimes(1));
  expect(handoff.fulfil).not.toHaveBeenCalled(); expect(second.abandon).not.toHaveBeenCalled(); expect(handoff.abandon).toHaveBeenCalledTimes(1);
});
it('never abandons a reservation that was already fulfilled when later presentation fails', async () => {
  Recorder.output = admittedAudioFixture(); handoff.fulfil.mockReturnValue('rejected');
  vi.mocked(URL.createObjectURL).mockImplementation(() => { throw new Error('quota'); });
  mount(); await record(); fireEvent.click(screen.getByRole('button', { name: 'Enviar audio' }));
  await waitFor(() => expect(handoff.fulfil).toHaveBeenCalledTimes(1));
  await act(async () => { await Promise.resolve(); });
  expect(handoff.abandon).not.toHaveBeenCalled();
});
it.each([
  ['throws', function (this: Recorder) { throw domError('InvalidStateError'); }],
  ['leaves it active', function (this: Recorder) { /* state stays 'recording' */ }],
] as const)('aborts negotiation, releases the microphone and stays retryable when stopping a failed candidate %s', async (_case, failingStop) => {
  Recorder.refuseStart = options => options.audioBitsPerSecond ? domError('NotSupportedError') : null;
  const spy = vi.spyOn(Recorder.prototype, 'stop').mockImplementation(failingStop);
  mount(); fireEvent.click(screen.getByRole('button', { name: 'Grabar audio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos iniciar la grabación');
  // No second recorder shares the stream; every track is released; permission is not requested again.
  expect(Recorder.attempts).toEqual([preferred]); expect(stop).toHaveBeenCalledTimes(1); expect(get).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('timer')).toBeNull(); expect(screen.getByRole('button', { name: 'Grabar audio' })).toBeEnabled();
  spy.mockRestore(); Recorder.refuseStart = () => null;
  await record(); expect(get).toHaveBeenCalledTimes(2);
});
