import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ChatIcon } from './ChatIcon';
import { formatAudioClock as clock } from './audioDuration';
import { preserveTextDraftFocus } from './ChatControls';

type Phase = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'failed';
const STOP = 'reals-audio-stop';
// An explicit play claims playback: every other player stops and cancels its pending intent, so a
// renewal still in flight for an abandoned player cannot restart it after another one starts.
const CLAIM = 'reals-audio-claim';
/**
 * Stops every player inside `container` and cancels any pending play intent, including one waiting
 * for a load or a signed-URL renewal, so a late callback cannot restart playback.
 */
export function stopAudioWithin(container: Node | null | undefined) {
  if (!container) return;
  container.dispatchEvent(new Event(STOP));
  if (container instanceof Element || container instanceof Document) container.querySelectorAll('audio').forEach(audio => audio.pause());
}

/**
 * Accessible player for sent messages and the local draft preview. The preview passes no renewal and its own failure copy.
 * `draft` names the owning chat's text draft: a pointer on the play/pause control keeps that draft's existing focus
 * (and an open virtual keyboard) without ever focusing it. The recording preview passes none and keeps native focus.
 * `unsupportedError` replaces the copy when a freshly renewed source still reports an unsupported medium.
 */
export function MessageAudio({ source, durationMillis, refresh, label = 'Mensaje de audio', loadError, unsupportedError, draft }: {
  source: string; durationMillis: number; refresh?: (() => Promise<string | null>) | undefined; label?: string; loadError?: string;
  unsupportedError?: string | undefined; draft?: RefObject<HTMLTextAreaElement | null> | undefined;
}) {
  const slot=useRef<HTMLDivElement>(null), latest=useRef({source,refresh}); latest.current={source,refresh};
  const [state,setState]=useState({phase:'idle' as Phase,position:0,duration:durationMillis/1000,error:''});
  const owner=useRef({audio:null as HTMLAudioElement | null,serial:0,alive:false,intent:false,phase:'idle' as Phase,position:0,dispose:()=>{}});
  const update=(patch: Partial<typeof state>) => { if(owner.current.alive) { if(patch.phase)owner.current.phase=patch.phase;if(patch.position!==undefined)owner.current.position=patch.position;setState(current=>({...current,...patch})); } };
  const release=() => { const r=owner.current;r.dispose();r.dispose=()=>{};r.audio=null; };
  const complete = (audio: HTMLAudioElement) => {
    owner.current.intent = false;
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : audio.currentTime;
    update({ phase:'ended', position:duration, ...(duration > 0 ? { duration } : {}) });
  };
  const pause=(dispose=false) => {
    const r = owner.current, audio = r.audio;
    const wasLoading = r.phase === 'loading';
    if (!audio && !wasLoading) return;
    r.intent = false;
    if (audio?.ended && (r.phase === 'playing' || r.phase === 'loading')) complete(audio);
    if (r.phase === 'playing' || r.phase === 'loading') {
      update({ phase:'paused', position:r.phase === 'playing' ? audio?.currentTime ?? r.position : r.position });
    }
    if (dispose || wasLoading) {
      r.serial++;
      release();
      // A paused element can still own the seek control until it is released.
      if (audio) update({});
    } else audio?.pause();
  };
  useLayoutEffect(()=>{
    const r=owner.current;r.alive=true;
    const hide=()=>{if(document.visibilityState!=='visible')pause(true);};
    const other=(event: Event)=>{if(event.target instanceof HTMLMediaElement && event.target!==r.audio)pause(true);};
    const stop=(event: Event)=>{const node=slot.current;if(node && event.target instanceof Node && event.target.contains(node))pause(true);};
    const claim=(event: Event)=>{if(event.target!==slot.current)pause(true);};
    document.addEventListener('visibilitychange',hide);document.addEventListener('play',other,true);document.addEventListener(STOP,stop,true);document.addEventListener(CLAIM,claim,true);
    return ()=>{r.alive=false;r.intent=false;r.serial++;release();document.removeEventListener('visibilitychange',hide);document.removeEventListener('play',other,true);document.removeEventListener(STOP,stop,true);document.removeEventListener(CLAIM,claim,true);};
  },[]);
  const begin=(url: string,position: number,retried: boolean,serial: number) => {
    const r=owner.current;
    if(!r.alive || !r.intent || r.serial!==serial)return;
    release();
    const audio=document.createElement('audio');audio.hidden=true;audio.preload='none';audio.setAttribute('aria-hidden','true');
    r.audio=audio;slot.current?.append(audio);
    const owns=()=>r.alive && r.audio===audio && r.serial===serial;
    let handled=false,positioned=position===0;
    const failure=async (code=audio.error?.code ?? 0,permission=false) => {
      if(!owns() || !r.intent || handled)return;handled=true;
      const renew=latest.current.refresh;
      if(!retried && !permission && renew && [2,4].includes(code)) {
        update({phase:'loading'});
        try { const renewed=await renew();if(!owns() || !r.intent)return;
          if(renewed){begin(renewed,r.position,true,serial);return;}
        } catch { /* Show actionable failure; never expose a signed URL or raw error. */ }
      }
      if(owns()) { r.intent=false;update({phase:'failed',error:permission?'El navegador bloqueó la reproducción. Volvé a presionar reproducir.':code===4 && retried && unsupportedError ? unsupportedError : loadError ?? (code===3?'No pudimos decodificar este audio. El archivo puede estar dañado.':'No pudimos cargar este audio. Revisá tu conexión y volvé a intentar.')}); }
    };
    const metadata=()=>{if(owns() && Number.isFinite(audio.duration) && audio.duration>0){update({duration:audio.duration,...(r.phase==='ended'?{position:audio.duration}:{})});if(r.intent && !positioned){positioned=true;audio.currentTime=position<audio.duration?position:0;update({position:audio.currentTime});}}};
    const playing=()=>{if(owns() && r.intent && !handled)update({phase:'playing',error:''});else audio.pause();};
    const waiting=()=>{if(owns() && r.intent)update({phase:'loading'});};
    // Chrome pauses loading media before reporting an expired URL, so a DOM pause while loading is not
    // a cancellation. Explicit retirement uses stopAudioWithin(), which cancels the pending intent.
    const paused=()=>{if(owns() && r.intent && !audio.ended && r.phase==='playing'){r.intent=false;update({phase:'paused',position:audio.currentTime});}};
    const ended=()=>{if(owns() && r.intent && !handled)complete(audio);};
    const tick=()=>{if(owns() && r.intent && positioned && !handled)update({position:audio.currentTime});};
    const error=()=>{void failure();};
    audio.addEventListener('loadedmetadata',metadata);audio.addEventListener('durationchange',metadata);audio.addEventListener('playing',playing);audio.addEventListener('waiting',waiting);audio.addEventListener('pause',paused);audio.addEventListener('ended',ended);audio.addEventListener('timeupdate',tick);audio.addEventListener('error',error);
    r.dispose=()=>{audio.removeEventListener('loadedmetadata',metadata);audio.removeEventListener('durationchange',metadata);audio.removeEventListener('playing',playing);audio.removeEventListener('waiting',waiting);audio.removeEventListener('pause',paused);audio.removeEventListener('ended',ended);audio.removeEventListener('timeupdate',tick);audio.removeEventListener('error',error);audio.pause();audio.removeAttribute('src');audio.load();audio.remove();};
    audio.src=url;audio.load();
    void audio.play().catch((error: unknown)=>{if(!owns() || !r.intent)return;const name=error instanceof DOMException?error.name:'';if(name==='AbortError')return;void failure(audio.error?.code ?? (name==='NotSupportedError'?4:0),name==='NotAllowedError');});
  };
  const play=() => {
    const r=owner.current;
    if (r.audio?.ended && r.intent) complete(r.audio);
    if(r.phase==='loading' || r.phase==='playing'){pause();return;}
    slot.current?.dispatchEvent(new Event(CLAIM));
    document.querySelectorAll('audio').forEach(audio=>{if(audio!==r.audio)audio.pause();});
    const position=r.phase==='ended' || r.audio?.ended ? 0 : r.position;
    r.intent=true;const serial=++r.serial;
    update({phase:'loading',error:'',position});
    begin(latest.current.source,position,false,serial);
  };

  return <div className="chat-playback" role="group" aria-label={label} data-phase={state.phase}>
    <div ref={slot} hidden />
    <div className="chat-playback-row"><button type="button" className="chat-icon-button" aria-label={state.phase==='loading'?'Cancelar carga de audio':state.phase==='playing'?'Pausar audio':state.phase==='ended'?'Reproducir audio de nuevo':'Reproducir audio'} onMouseDown={event=>preserveTextDraftFocus(event,draft?.current)} onClick={play}>
      {state.phase==='loading'?<span className="chat-spinner" role="status" aria-label="Cargando audio"/>:<ChatIcon name={state.phase==='playing'?'pause':'play'}/>}</button>
      <output aria-live="off" aria-label="Tiempo de audio">{clock(Math.min(state.position,state.duration))} / {clock(state.duration)}</output></div>
    <input type="range" aria-label="Posición del audio" aria-valuetext={`${clock(Math.min(state.position,state.duration))} de ${clock(state.duration)}`} min={0} max={Math.max(state.duration,.01)} step={.01} value={Math.min(state.position,state.duration)} disabled={!owner.current.audio || state.phase==='loading' || state.phase==='failed'} onChange={event=>{const audio=owner.current.audio;if(!audio)return;try{audio.currentTime=Number(event.target.value);update({position:audio.currentTime,...(state.phase==='ended'?{phase:'paused'}:{})});}catch{update({error:'No pudimos cambiar la posición del audio.'});}}}/>
    {state.error && <div className="chat-playback-error" role="alert">{state.error}</div>}
  </div>;
}
