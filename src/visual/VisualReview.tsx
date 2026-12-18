import { SongRow } from '../profile/music/SongRow';
import { PhoneVerificationBadge } from '../phone/PhoneVerificationBadge';
import { PublicProfileLocation } from '../profile/PublicProfileLocation';
import type { HomeNavigation } from '../home/useHomeNavigation';
import type { VisualOutcome } from './VisualSession';
import { photoIdentity } from './photoIdentity';
import { useLayoutEffect, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionController } from '../auth/session';
import { VisualSession, normalizeMessage, sessionContext, validMessage } from './VisualSession';
import { deadline, useVisualNow } from './deadline';
import { ProfileImage } from './ProfileImage';
import { ProfilePlaceholder } from './ProfilePlaceholder';
import { ChatIcon } from '../chat/ChatIcon';
import { activityId } from '../notifications/activityPolicy';
import { usePresentedActivity } from '../notifications/usePresentedActivity';
import './visual.css';

export function VisualReview({ controller, matchId, onBack, onFinished = onBack, onBlocked, navigation }: { controller: SessionController; matchId: string; onBack: () => void; onFinished?: (reason: VisualOutcome) => void; onBlocked?: (value: boolean) => void; navigation?: HomeNavigation }) {
  const session = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const context = sessionContext(controller), finish = useRef(onFinished); finish.current=onFinished;
  const model=useMemo(()=>new VisualSession(controller,matchId,reason=>finish.current(reason)),[controller,context,matchId]);
  const state=useSyncExternalStore(model.subscribe,model.getSnapshot);
  const now=useVisualNow();
  const [draft,setDraft]=useState(''), [menu,setMenu]=useState(false), [dialog,setDialog]=useState(false), [leaving,setLeaving]=useState(false);
  const continueLeave=useRef<(() => void) | null>(null), dirty=useRef(false), leaveDialog=useRef<HTMLDialogElement>(null), leaveFocus=useRef<HTMLElement | null>(null);
  const heading=useRef<HTMLHeadingElement>(null), menuButton=useRef<HTMLButtonElement>(null), menuItem=useRef<HTMLButtonElement>(null), dialogRef=useRef<HTMLDialogElement>(null);
  useEffect(()=>{setDraft('');setMenu(false);setDialog(false);setLeaving(false);continueLeave.current=null;},[context,matchId]);
  useEffect(()=>{heading.current?.focus({preventScroll:true});},[]);
  useEffect(()=>{if(menu)menuItem.current?.focus();},[menu]);
  useEffect(()=>{if(!dialog)return;const d=dialogRef.current;d?.showModal();return()=>{d?.close();menuButton.current?.focus();};},[dialog]);
  useEffect(()=>{onBlocked?.(!!state.pending);return()=>onBlocked?.(false);},[state.pending,onBlocked]);
  useEffect(()=>{
    model.start();void model.refresh();
    const resume=()=>{if(document.visibilityState==='visible')void model.resume();else model.conceal();};
    const poll=setInterval(()=>{if(document.visibilityState==='visible')void model.refresh(false,true);},30000);
    document.addEventListener('visibilitychange',resume);window.addEventListener('online',resume);
    return()=>{model.dispose();clearInterval(poll);document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume);};
  },[model]);
  useEffect(()=>{void model.refresh(false,true);},[model,session.authContextVersion]);
  const expiry=state.profile?.visualExpiresAt;
  useEffect(()=>{if(!expiry)return;const ms=Date.parse(expiry)-Date.now();if(ms<=0)return;const timer=setTimeout(()=>{model.conceal();void model.refresh();},Math.min(ms,2147483647));return()=>clearTimeout(timer);},[model,expiry]);
  const visible=model.context===context&&session.phase==='ready';
  const profile=visible?state.profile:null;
  const expired=!!expiry&&Date.parse(expiry)<=now;
  // Interaction eligibility is separate from visual stability. `locked` is genuine ineligibility.
  // VisualSession still serializes every operation internally (a decision can retire access, and the
  // personal message is write-once), but a control that only waits for another section's operation
  // keeps its appearance: aria-disabled, unchanged label, no pending animation.
  const locked=state.busy||state.uncertain||state.concealed||expired||!profile;
  const disabled=locked||!!state.pending;
  const control=(owned: readonly string[], extra=false)=>{
    const mine=!!state.pending&&owned.includes(state.pending), waiting=!!state.pending&&!mine;
    return { disabled: locked||mine||extra, 'aria-disabled': waiting||undefined, 'data-waiting': waiting||undefined };
  };
  const concealed=state.concealed||expired||!visible;
  const profileCard = useRef<HTMLElement>(null);
  usePresentedActivity(profileCard, profile && !concealed ? activityId('VISUAL_REVIEW', matchId) : null);
  const draftProfile=useRef<string | undefined>(undefined);
  useLayoutEffect(()=>{
    if (profile && draftProfile.current !== profile.profileId) {
      draftProfile.current=profile.profileId;
      setDraft('');
    }
  },[profile]);
  dirty.current=!!draft.trim()&&!profile?.myPersonalMessageSubmitted&&!state.terminal&&!expired&&visible;
  const requestLeave=useCallback((proceed:()=>void)=>{
    if(model.getSnapshot().pending)return false;
    if(!dirty.current)return true;
    if(!continueLeave.current){continueLeave.current=proceed;leaveFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setLeaving(true);}
    return false;
  },[model]);
  const register=navigation?.registerVisualReview;
  useLayoutEffect(()=>register?.(requestLeave),[register,requestLeave]);
  useEffect(()=>{if(profile?.myPersonalMessageSubmitted)setDraft('');},[profile?.myPersonalMessageSubmitted]);
  useEffect(()=>{if(state.terminal||expired||!visible){setLeaving(false);setMenu(false);setDialog(false);continueLeave.current=null;}},[state.terminal,expired,visible]);
  useEffect(()=>{if(!leaving)return;const d=leaveDialog.current;d?.showModal();return()=>{d?.close();if(leaveFocus.current?.isConnected)leaveFocus.current.focus({preventScroll:true});};},[leaving]);
  const defer=()=>{if(model.getSnapshot().pending)return;if(navigation)onBack();else if(requestLeave(onBack))onBack();};
  const returnAction=<section className="visual-defer"><p>{profile&&!expired?'Pod\u00e9s retomar este descubrimiento desde Actividad antes de que venza el plazo.':'Pod\u00e9s volver a Actividad para consultar el estado o reintentar.'}</p><button className="login-button login-outlined" aria-disabled={!!state.pending||undefined} data-waiting={!!state.pending||undefined} onClick={defer}>Decidir más tarde</button></section>;
  const feedback=state.error&&<><p role="alert" className="home-error">{state.error}</p>{!state.terminal&&<button className="login-button login-outlined" disabled={state.busy||!!state.pending} onClick={()=>void model.refresh()}>Reintentar</button>}</>;
  const localSaveError=state.errorSection==='save'&&profile&&!concealed;
  // Errors appear in the section that owns the failed operation.
  const localDecisionError=(state.errorSection==='APPROVED'||state.errorSection==='REJECTED')&&profile&&!concealed;
  const localError=localSaveError||localDecisionError;
  // A successful write-once save replaces the editor by its acknowledgement. Keep the section's
  // footprint (filled with the saved text) so content below and the scroll position do not jump.
  const ownMessage=useRef<HTMLElement>(null), ownStatus=useRef<HTMLParagraphElement>(null);
  const [saved,setSaved]=useState<{text:string;height:number}|null>(null);
  // The acknowledgement mirrors only a submission VisualSession actually started (it serializes and
  // may ignore the activation); the textarea is locked while that save is pending.
  const save=()=>{const height=ownMessage.current?.offsetHeight??0,text=normalizeMessage(draft);const task=model.act('save',draft);if(model.getSnapshot().pending==='save')setSaved({text,height});void task;};
  // The measured footprint is valid for one layout width only; a width or orientation change drops it.
  useEffect(()=>{if(!saved?.height)return;const width=window.innerWidth;const resize=()=>{if(window.innerWidth!==width)setSaved(s=>s&&{...s,height:0});};window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[saved?.height]);
  const acknowledged=!!saved&&!!profile?.myPersonalMessageSubmitted;
  useLayoutEffect(()=>{if(acknowledged&&ownMessage.current?.contains(document.activeElement)===false&&document.activeElement===document.body)ownStatus.current?.focus({preventScroll:true});},[acknowledged]);
  useEffect(()=>{if(!state.pending&&saved&&!profile?.myPersonalMessageSubmitted)setSaved(null);},[state.pending,saved,profile?.myPersonalMessageSubmitted]);
  const photo=(index:number)=>{const p=profile?.photos[index];return p&&<ProfileImage key={JSON.stringify([context,matchId,profile.profileId,photoIdentity(p.id,p.url)])} retryEpoch={state.imageRetry} onRetry={()=>void model.refresh(true)} url={p.url} label={`Foto ${index+1} de ${profile.photos.length} de ${profile.displayName}`} eager={index===0}/>;};
  return <section className="visual-review" aria-busy={state.busy&&!profile}>
    <header className="visual-header"><div className="home-heading visual-toolbar"><h2 ref={heading} tabIndex={-1}>Descubrimiento</h2><div className="chat-overflow" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setMenu(false);}} onKeyDown={e=>{if(e.key==='Escape'){setMenu(false);menuButton.current?.focus();}}}>
      <button ref={menuButton} className="login-button login-outlined" aria-label="Más acciones" aria-haspopup="menu" aria-expanded={menu} disabled={concealed||!profile} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setMenu(true);}}} onClick={()=>setMenu(v=>!v)}><ChatIcon name="more"/></button>
      {menu&&<div className="chat-menu" role="menu"><button ref={menuItem} role="menuitem" onClick={()=>{setMenu(false);setDialog(true);}}>Bloquear a esta persona</button></div>}
    </div></div></header>
    <p>Conocé su perfil antes de decidir si querés continuar.</p>
    {expiry&&<p>{deadline(expiry,now,true)}</p>}
    {!profile&&state.busy&&<ProfilePlaceholder label="Cargando descubrimiento…"/>}
    {!localError&&feedback}
    {expired?<p role="status">El descubrimiento venció. Actualizando estado...</p>:expiry&&Date.parse(expiry)-now<=600000&&<aside className="home-notice">Descubrimiento por vencer. El descubrimiento vence pronto. Completá tu decisión para no perder esta oportunidad.</aside>}
    {(!profile||concealed)&&returnAction}
    <div className={`visual-content${concealed ? ' visual-concealed' : ''}`} style={{ visibility: concealed ? 'hidden' : 'visible' }} inert={concealed} aria-hidden={concealed}>
    {profile&&!concealed&&<>
      <article ref={profileCard} className="home-card visual-profile">
        <header><h3>{profile.displayName}<PhoneVerificationBadge key={profile.profileId} phoneVerified={profile.phoneVerified}/></h3><p>{profile.age} años</p><PublicProfileLocation city={profile.city} countryCode={profile.countryCode}/></header>
        {!profile.photos.length&&<p role="status">No hay fotos aprobadas disponibles.</p>}
        {photo(0)}{profile.bio&&<section className="visual-insert"><h4>Bio</h4><p>{profile.bio}</p></section>}{photo(1)}
        {!!profile.affinityIndicators.length&&<section className="visual-insert"><h4>Afinidades compartidas</h4><p>Temas en los que encontraron afinidad.</p><ul className="visual-affinities">{profile.affinityIndicators.map(a=><li key={a.categoryId}>{a.title}</li>)}</ul></section>}
        {photo(2)}{!!profile.profileQuestions.length&&<section className="visual-insert"><h4>Preguntas del perfil</h4>{profile.profileQuestions.map((q,i)=><div key={`${q.questionId}/${i}`}><h5>{q.prompt}</h5><p>{q.answer}</p></div>)}</section>}{profile.photos.slice(3).map((_,i)=>photo(i+3))}
      </article>
      {profile.favoriteSong && <section className="home-card visual-section"><h3>Canción favorita</h3><SongRow key={`${matchId}/${context}/${profile.profileId}/${profile.favoriteSong.videoId}`} song={profile.favoriteSong}/></section>}
      {profile.partnerPersonalMessageSubmitted&&<section className={`home-card visual-section ${!profile.partnerPersonalMessageRead?'visual-unread':''}`}><h3>Mensaje personal de {profile.displayName || 'la otra persona'}</h3>
        <div className="visual-message-badge">{profile.partnerPersonalMessageSubmitted&&!profile.partnerPersonalMessageRead&&<strong>Mensaje nuevo</strong>}</div>
        <p className={`visual-message-body${state.messageLoaded ? ' visual-message-loaded' : ''}`} aria-live="polite">{state.pending==='read'?'Leyendo mensaje...':state.messageError?'No pudimos cargar el mensaje personal. Intentá nuevamente.':state.messageLoaded?state.message||'No dejó un mensaje personal.':'Te dejó un mensaje personal.'}</p>
        <div className="visual-message-action">{profile.partnerPersonalMessageSubmitted&&!state.messageLoaded&&<button className="login-button login-outlined" {...control(['read'])} onClick={()=>void model.act('read')}>{state.messageError?'Reintentar lectura':'Leer mensaje'}</button>}</div>
      </section>}
      <section ref={ownMessage} className="home-card visual-section" style={acknowledged&&saved.height?{minHeight:`${saved.height}px`}:undefined}><h3>Mi mensaje personal</h3>
        {profile.myPersonalMessageSubmitted?<><p ref={ownStatus} tabIndex={-1}>Ya guardaste tu mensaje personal. No se puede modificar.</p>{acknowledged&&saved.text&&<blockquote className="visual-saved-message">{saved.text}</blockquote>}</>:<><label>Mensaje personal<textarea value={draft} maxLength={280} rows={3} disabled={state.pending==='save'||state.uncertain} onChange={e=>setDraft(e.target.value.slice(0,280))}/></label><p>{draft.length}/280</p>{draft&&!validMessage(draft)&&<p>El mensaje personal no es válido.</p>}<button className="login-button login-outlined" {...control(['save'],!validMessage(draft))} onClick={save}>{state.pending==='save'?'Guardando...':'Guardar mensaje'}</button></>}
        {localSaveError&&feedback}
        {state.notice&&<p role="status">{state.notice}</p>}
      </section>
      <section className="home-card visual-section"><h3>Tu decisión</h3><p>Si vos y {profile.displayName || 'la otra persona'} aprueban, se crea la conexión para la siguiente etapa.</p><div className="visual-decisions"><button className="login-button login-primary" {...control(['APPROVED','REJECTED'],profile.decisionRequiresPartnerPersonalMessageRead&&!profile.partnerPersonalMessageRead)} onClick={()=>void model.act('APPROVED')}>{state.pending==='APPROVED'?'Aprobando...':'Aprobar'}</button><button className="login-button login-outlined" {...control(['APPROVED','REJECTED'],profile.decisionRequiresPartnerPersonalMessageRead&&!profile.partnerPersonalMessageRead)} onClick={()=>void model.act('REJECTED')}>{state.pending==='REJECTED'?'Rechazando...':'Rechazar'}</button></div>{localDecisionError&&feedback}</section>
    </>}
    </div>
    {profile&&!concealed&&returnAction}
    {leaving&&<dialog ref={leaveDialog} aria-labelledby="visual-leave-title" onCancel={()=>{continueLeave.current=null;setLeaving(false);}}><h3 id="visual-leave-title">Mensaje sin guardar</h3><p>Si salís, se descarta tu borrador de mensaje personal.</p><button className="login-button login-outlined" onClick={()=>{continueLeave.current=null;setLeaving(false);}}>Seguir editando</button><button className="login-button login-primary" disabled={!!state.pending} onClick={()=>{if(model.getSnapshot().pending)return;const proceed=continueLeave.current;continueLeave.current=null;dirty.current=false;setDraft('');setLeaving(false);proceed?.();}}>Salir sin guardar</button></dialog>}
    {dialog&&<dialog ref={dialogRef} aria-labelledby="visual-block-title" onCancel={e=>{if(state.pending)e.preventDefault();else setDialog(false);}}><h3 id="visual-block-title">¿Bloquear a esta persona?</h3><p>Esta acción es definitiva y no se puede deshacer. Se cerrará la interacción actual y no volverán a ser emparejados. Bloquear no envía un reporte.</p>{state.error&&<p role="alert">{state.error}</p>}<button className="login-button login-outlined" disabled={!!state.pending} onClick={()=>setDialog(false)}>Cancelar</button><button className="login-button login-primary" disabled={disabled} onClick={()=>void model.act('block')}>{state.pending==='block'?'Bloqueando...':'Bloquear definitivamente'}</button></dialog>}
  </section>;
}
