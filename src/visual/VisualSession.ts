import { ApiError, object } from '../auth/api';
import type { SessionController } from '../auth/session';
import { parseHome } from '../home/contracts';
import { parseVisualProfile, type VisualProfile } from './contracts';

export function normalizeMessage(value: string) {
  return value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').split('\n').map(line => line.replace(/[ \t]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,280);
}
export const validMessage = (value: string) => !!normalizeMessage(value) && !/<\s*\/?\s*[a-zA-Z][^>]*>/.test(normalizeMessage(value));
export function sessionContext(c: SessionController) { const s = c.getSnapshot(); return `${s.phase}/${s.account?.id}/${s.profile?.id}`; }
export type VisualOutcome = 'completed' | 'expired' | 'unavailable' | 'security';
type Operation = 'read' | 'save' | 'APPROVED' | 'REJECTED' | 'block';
interface State { errorSection: Operation | null; imageRetry: number; profile: VisualProfile | null; busy: boolean; concealed: boolean; error: string; terminal: boolean; pending: Operation | null; message: string | null; messageLoaded: boolean; messageError: boolean; uncertain: boolean; notice: string }
export class VisualSession {
  private state: State = { errorSection:null,imageRetry:0,profile:null,busy:true,concealed:false,error:'',terminal:false,pending:null,message:null,messageLoaded:false,messageError:false,uncertain:false,notice:'' };
  private listeners = new Set<()=>void>();
  private lifetime = new AbortController();
  private read: AbortController | null = null;
  private background = false;
  private writing = false;
  private serial = 0;
  private reconcile: Operation | null = null;
  private autoMessageAttempted = false;
  readonly context: string;
  constructor(private controller: SessionController, readonly matchId: string, private finish: (reason: VisualOutcome) => void) { this.context=sessionContext(controller); }
  subscribe = (fn:()=>void) => { this.listeners.add(fn);return()=>{this.listeners.delete(fn);}; };
  getSnapshot = () => this.state;
  private current() { return !this.lifetime.signal.aborted && sessionContext(this.controller)===this.context && this.controller.getSnapshot().phase==='ready'; }
  private install(patch: Partial<State>) { if(this.current()){this.state={...this.state,...patch};this.listeners.forEach(fn=>fn());} }
  start() { if(this.lifetime.signal.aborted) { this.lifetime=new AbortController(); this.read=null; this.background=false; this.writing=false; this.serial++; } }
  dispose() {this.serial++;this.lifetime.abort();this.read?.abort();this.state={...this.state,profile:null,message:null,messageLoaded:false};}
  private end(reason: VisualOutcome = 'completed') {if(!this.current()||this.state.terminal)return;this.install({profile:null,message:null,messageLoaded:false,terminal:true,pending:null,busy:false,concealed:true});this.finish(reason);}
  private denied(error: unknown) { return error instanceof ApiError && ((error.status===409&&error.code==='USER_PAIR_BLOCKED') || [401,403,404].includes(error.status) || ['VISUAL_CONTENT_NOT_AVAILABLE','VISUAL_REVIEW_EXPIRED'].includes(error.code)); }
  private request(path: string, signal: AbortSignal, method='GET', body?: unknown) {return this.controller.request(`/matches/${encodeURIComponent(this.matchId)}${path}`,signal,method,body);}
  conceal = () => {if(!this.writing){this.read?.abort();this.read=null;this.background=false;this.serial++;}this.install({busy:this.writing?this.state.busy:false,concealed:!!this.state.profile?.visualExpiresAt&&Date.parse(this.state.profile.visualExpiresAt)<=Date.now()});};
  resume = () => {
    const expiry=this.state.profile?.visualExpiresAt;
    // Same-session snapshot may remain visible during ordinary revalidation,
    // just as during polling. Locally expired content waits for authority.
    if(this.current()) this.install({concealed:!!expiry&&Date.parse(expiry)<=Date.now()});
    return this.refresh(false, true);
  };
  private cancelBackground() {
    if (!this.background) return;
    this.read?.abort(); this.read=null; this.background=false; this.serial++;
  }
  refresh = async (retryImages = false, background = false) => {
    if(!this.current()||document.visibilityState!=='visible'||this.state.terminal) return;
    const checkingAccess=this.writing;
    if(checkingAccess && (!background || !['read','save'].includes(this.state.pending ?? '')))return;
    if (this.read && (!this.background || background)) return;
    this.cancelBackground();
    const read=new AbortController(), ticket=++this.serial;this.read=read;
    const signal=AbortSignal.any([read.signal,this.lifetime.signal]);
    const current=()=>this.current()&&ticket===this.serial&&!signal.aborted&&!this.state.terminal;
    const concealed=!!this.state.profile?.visualExpiresAt&&Date.parse(this.state.profile.visualExpiresAt)<=Date.now();
    this.background=checkingAccess||background&&!!this.state.profile&&!concealed&&!this.state.uncertain;
    if (!this.background) this.install({busy:true,concealed});
    let autoRead=false;
    try {
      const match=await this.request('',signal);
      if(!current())return;
      const me=this.controller.getSnapshot().account?.id;
      if(!object(match)||match.id!==this.matchId||(match.userAId!==me&&match.userBId!==me))throw new ApiError('invalid');
      if(match.state!=='VISUAL_PHASE'){this.end(match.state==='EXPIRED'?'expired':'completed');return;}
      let profile=parseVisualProfile(await this.request('/visual-profile',signal));
      if(!current())return;
      if(!profile.visualExpiresAt && typeof match.visualExpiresAt==='string' && Number.isFinite(Date.parse(match.visualExpiresAt)))profile={...profile,visualExpiresAt:match.visualExpiresAt};
      if(checkingAccess){
        const retained=this.state.profile;
        if(!retained||profile.profileId!==retained.profileId){this.end('unavailable');return;}
        // A concurrent GET can predate the write-once acknowledgement.
        this.install({profile:{...profile,myPersonalMessageSubmitted:profile.myPersonalMessageSubmitted||retained.myPersonalMessageSubmitted,
          partnerPersonalMessageRead:profile.partnerPersonalMessageRead||retained.partnerPersonalMessageRead},
          concealed:!!profile.visualExpiresAt&&Date.parse(profile.visualExpiresAt)<=Date.now()});
        return;
      }
      if(this.reconcile==='APPROVED'||this.reconcile==='REJECTED'||this.reconcile==='block') {
        const home=parseHome(await this.controller.request('/me/home',signal));
        if(!current())return;
        if(!home.pendingActions.some(a=>a.type==='VISUAL_REVIEW'&&a.matchId===this.matchId)){this.end();return;}

      }
      this.reconcile=null;
      const sameProfile=this.state.profile?.profileId===profile.profileId;
      if (!sameProfile) this.autoMessageAttempted=false;
      autoRead=profile.partnerPersonalMessageSubmitted&&profile.partnerPersonalMessageRead&&(!sameProfile||!this.state.messageLoaded)&&!this.autoMessageAttempted;
      this.install({imageRetry:this.state.imageRetry+(retryImages?1:0),profile,busy:false,concealed:!!profile.visualExpiresAt&&Date.parse(profile.visualExpiresAt)<=Date.now(),uncertain:false,error:'',...(!sameProfile?{notice:''}:{}),...(!sameProfile||!profile.partnerPersonalMessageSubmitted?{message:null,messageLoaded:false,messageError:false}: {})});
    } catch(error) {
      if(current()) {
        const denied=this.denied(error);
        if(denied) { this.install({error:'El contenido visual ya no est\u00e1 disponible.'}); this.end(error instanceof ApiError&&error.code==='VISUAL_REVIEW_EXPIRED'?'expired':'unavailable'); }
        else this.install({busy:false,errorSection:this.reconcile,uncertain:true,...(error instanceof ApiError&&error.kind==='invalid'?{profile:null,message:null,messageLoaded:false}:{}),error:'No pudimos actualizar el descubrimiento. Revis\u00e1 tu conexi\u00f3n y us\u00e1 Reintentar.'});
      }
    } finally { if(ticket===this.serial){this.read=null;this.background=false;} }
    if(autoRead&&current()){this.autoMessageAttempted=true;void this.act('read');}
  };
  act = async (operation: Operation, draft='') => {
    const p=this.state.profile;
    if(document.visibilityState!=='visible'||!this.current()||this.writing||(this.read&&!this.background)||this.state.terminal||this.state.uncertain||!p||this.state.concealed|| (p.visualExpiresAt&&Date.parse(p.visualExpiresAt)<=Date.now()))return;
    if((operation==='APPROVED'||operation==='REJECTED')&&p.decisionRequiresPartnerPersonalMessageRead&&!p.partnerPersonalMessageRead)return;
    if(operation==='save'&&(p.myPersonalMessageSubmitted||!validMessage(draft)))return;
    if(operation==='read'&&(!p.partnerPersonalMessageSubmitted||this.state.messageLoaded))return;
    this.cancelBackground();
    this.writing=true;this.install({pending:operation,errorSection:operation,error:'',messageError:false,notice:''});
    const lifetime=this.lifetime, signal=lifetime.signal;
    const current=()=>this.current()&&this.lifetime===lifetime&&!signal.aborted&&!this.state.terminal;
    let reconcile=false;
    try {
      const result=await this.request(operation==='read'?'/personal-messages/partner':operation==='save'?'/personal-messages/me':operation==='block'?'/block':'/visual-decision',signal,operation==='read'?'GET':operation==='save'?'PUT':'POST',operation==='save'?{message:normalizeMessage(draft)}:operation==='APPROVED'||operation==='REJECTED'?{decision:operation}:undefined);
      if(!current())return;
      const latest=this.state.profile;
      if((operation==='read'||operation==='save') && latest?.profileId!==p.profileId){this.end('unavailable');return;}
      if(operation==='read') {
        if(!object(result)||!(result.message===null||typeof result.message==='string'))throw new ApiError('invalid');
        this.install({message:result.message,messageLoaded:true,profile:{...(latest ?? p),partnerPersonalMessageRead:true,decisionRequiresPartnerPersonalMessageRead:false}});
      } else if(operation==='save') {if(result!==undefined)throw new ApiError('invalid');this.install({profile:{...(latest ?? p),myPersonalMessageSubmitted:true},notice:'Guardamos tu mensaje personal.'});}
      else {
        if(!object(result)||typeof result.id!=='string'||(operation!=='block'&&(result.id!==this.matchId||!['VISUAL_PHASE','VISUAL_APPROVED','VISUAL_REJECTED','EXPIRED'].includes(String(result.state)))))throw new ApiError('invalid');
        this.end(operation==='block'?'security':'completed');
      }
    } catch(error) {
      if(!current())return;
      if(this.denied(error)){this.install({error:'El contenido visual ya no está disponible.'});this.end(error instanceof ApiError&&error.code==='VISUAL_REVIEW_EXPIRED'?'expired':'unavailable');}
      else if(operation==='read')this.install({messageError:true});
      else if(error instanceof ApiError && error.kind==='backend' && error.status>=400 && error.status<500 && error.status!==409) { this.install({error:'No se pudo completar la acción. Revisá los requisitos de tu cuenta o intentá más tarde.'}); }
      else {
        this.reconcile=operation;reconcile=true;
        this.install({uncertain:true,error:'No pudimos confirmar el resultado. Consultá el estado antes de volver a intentar.'});
      }
    } finally {if(current()){this.writing=false;this.install({pending:null});}}
    if((reconcile||this.state.uncertain||this.state.concealed)&&current()&&document.visibilityState==='visible')void this.refresh();
  };
}
