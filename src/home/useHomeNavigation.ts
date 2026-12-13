import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { QuestionContext } from '../profile/affinities/presentation';
import { object } from '../auth/api';

const destinations = ['home', 'activity', 'profile', 'preferences', 'affinities', 'account', 'contacts', 'notifications', 'phone-verification', 'affinity-categories', 'affinity-review', 'affinity-question', 'my-profile-preview', 'setup-details', 'profile-questions', 'profile-question-list', 'profile-question-editor', 'profile-question-selection', 'admin', 'visual-review', 'scheduling', 'partner-profile', 'second-chat'] as const;
export type HomeDestination = typeof destinations[number];
// Surfaces that only an ACTIVE profile's Home management hosts. DRAFT/INACTIVE setup retires them.
const activeManagement: readonly HomeDestination[] = ['profile', 'preferences', 'affinities', 'affinity-categories', 'affinity-review', 'affinity-question', 'account', 'contacts', 'notifications', 'phone-verification'];
export const activeManagementDestination = (value: HomeDestination) => activeManagement.includes(value);
interface Entry { owner: string; trail: HomeDestination[]; question?: QuestionContext; profileQuestionId?: string; matchId?: string; connectionId?: string; partnerName?: string | null }
function destination(value: unknown): value is HomeDestination {
  return destinations.some(item => item === value);
}
function entry(value: unknown): Entry | null {
  if (!object(value) || typeof value.owner !== 'string' || !Array.isArray(value.trail) || !value.trail.length || value.trail[0] !== 'home' || !value.trail.every(destination)) return null;
  if (value.matchId !== undefined && (typeof value.matchId !== 'string' || !value.matchId.trim())) return null;
  if (value.trail.at(-1) === 'visual-review' && typeof value.matchId !== 'string') return null;
  if (value.trail.some(v => v === 'scheduling' || v === 'partner-profile' || v === 'second-chat') && (typeof value.connectionId !== 'string' || !value.connectionId.trim() || typeof value.matchId !== 'string')) return null;
  if (value.partnerName != null && typeof value.partnerName !== 'string') return null;
  const q = value.question;
  if (value.profileQuestionId !== undefined && typeof value.profileQuestionId !== 'string') return null;
  if (q !== undefined && (!object(q) || typeof q.questionId !== 'string' || !['continue', 'category', 'review'].includes(String(q.source)) || typeof q.categoryId !== 'string' || typeof q.reviewAll !== 'boolean')) return null;
  return { owner: value.owner, trail: value.trail, ...(typeof value.connectionId === 'string' ? { connectionId: value.connectionId, partnerName: typeof value.partnerName === 'string' ? value.partnerName : null } : {}), ...(typeof value.matchId === 'string' ? { matchId: value.matchId } : {}), ...(typeof value.profileQuestionId === 'string' ? { profileQuestionId: value.profileQuestionId } : {}), ...(q === undefined ? {} : { question: { questionId: String(q.questionId), source: q.source === 'category' ? 'category' : q.source === 'review' ? 'review' : 'continue', categoryId: String(q.categoryId), reviewAll: q.reviewAll === true } }) };
}

// One authenticated Home owns its same-document entries, including nested Account.
export function useHomeNavigation(canLeave: (target?: HomeDestination) => boolean, enabled = true, phoneReturn = false) {
  const [initial] = useState<Entry>(() => ({ owner: crypto.randomUUID(), trail: phoneReturn ? ['home', 'phone-verification'] : window.location.pathname === '/admin' ? ['home', 'admin'] : ['home'] }));
  const [state, setState] = useState(initial);
  const current = useRef(initial), guard = useRef(canLeave), moving = useRef(false);
  guard.current = canLeave;
  // The queue belongs to the server. History records only that Search is visible.
  const searchBack = useRef<(() => void) | null>(null);
  const setSearchBack = useCallback((back: (() => void) | null) => {
    searchBack.current = back;
    const installed: unknown = window.history.state;
    const release = () => { if (searchBack.current === back) searchBack.current = null; };
    if (moving.current || !object(installed) || installed.owner !== current.current.owner) return release;
    if (back && installed.search !== true) {
      window.history.pushState({ ...current.current, search: true }, '', '/');
    } else if (!back && installed.search === true) {
      moving.current = true;
      window.history.back();
    }
    return release;
  }, []);
  const contactDialog = useRef<(() => void) | null>(null);
  const registerContactDialog = useCallback((close: () => void) => {
    contactDialog.current = close;
    return () => { if (contactDialog.current === close) contactDialog.current = null; };
  }, []);
  // `back` lets an in-place chat surface (the partner profile) consume Back before leaving the chat.
  type SecondChatPolicy = { canLeave: () => boolean; leave: () => void; back?: () => boolean };
  const secondChat = useRef<SecondChatPolicy | null>(null);
  const registerSecondChat = useCallback((policy: SecondChatPolicy) => {
    secondChat.current = policy;
    return () => { if (secondChat.current === policy) secondChat.current = null; };
  }, []);
  const visualReview = useRef<((proceed: () => void) => boolean) | null>(null);
  // A confirmed empty Activity must not flash when traversing its older entries.
  // An explicit Activity open resets this after new engagement appears.
  const retiredActivity = useRef(false);
  const afterMove = useRef<(() => void) | null>(null), approvedVisualPop = useRef(false), alive = useRef(false);
  const registerVisualReview = useCallback((policy: (proceed: () => void) => boolean) => {
    visualReview.current=policy;
    return()=>{if(visualReview.current===policy){visualReview.current=null;afterMove.current=null;}};
  },[]);
  const afterRestoration = (action: () => void) => { if(moving.current)afterMove.current=action;else if(alive.current)action(); };
  const path = (value: Entry) => value.trail.at(-1) === 'admin' ? '/admin' : '/';
  useLayoutEffect(() => {
    if (!enabled) return;
    alive.current=true;
    if (initial.trail.at(-1) === 'phone-verification' && window.history.state?.owner !== initial.owner) {
      window.history.replaceState({ owner: initial.owner, trail: ['home'] }, '', '/');
      window.history.pushState(initial, '', '/');
    } else window.history.replaceState(current.current, '', path(current.current));
    const pop = (event: PopStateEvent) => {
      const previous = current.current;
      let incoming = entry(event.state);
      const closeDialog = contactDialog.current;
      if (!moving.current && closeDialog && previous.trail.at(-1) === 'contacts' &&
          incoming?.owner === previous.owner && (incoming.trail.length === 1 || incoming.trail.at(-1) === 'account') &&
          incoming.trail.join('/') === previous.trail.slice(0, -1).join('/')) {
        // Restore the existing Contacts slot before returning focus to the review.
        // A retired review releases its callback even if traversal is still pending.
        moving.current = true;
        afterMove.current = () => { if (contactDialog.current === closeDialog) closeDialog(); };
        window.history.forward();
        return;
      }
      if (searchBack.current && incoming?.owner === previous.owner && event.state.search !== true) {
        // Keep repeated Back inside Search until cancellation or reconciliation settles.
        window.history.pushState({ ...previous, search: true }, '', '/');
        searchBack.current();
        return;
      }
      if (incoming?.owner === previous.owner && event.state.search === true && !searchBack.current) {
        // Forward into a finished search never repeats admission.
        window.history.replaceState(incoming, '', path(incoming));
      }
      if(retiredActivity.current&&incoming?.owner===previous.owner&&incoming.trail.at(-1)==='activity'){
        incoming={owner:previous.owner,trail:['home']};window.history.replaceState(incoming,'','/');
      }
      moving.current = false;
      try {
      const leavingVisual=previous.trail.at(-1)==='visual-review'&&(incoming?.trail.join('/')!==previous.trail.join('/')||incoming.matchId!==previous.matchId);
      if(leavingVisual&&visualReview.current&&!approvedVisualPop.current){
        const delta=previous.trail.length-(incoming?.trail.length??1),owned=incoming?.owner===previous.owner;
        const proceed=()=>afterRestoration(()=>{
          if(!visualReview.current||!guard.current(incoming?.trail.at(-1)))return;
          approvedVisualPop.current=true;
          if(owned&&delta)window.history.go(-delta);
          else { const next:Entry={owner:previous.owner,trail:['home']};window.history.replaceState(next,'','/');current.current=next;setState(next);approvedVisualPop.current=false; }
        });
        if(!visualReview.current(proceed)){
          // Restore the owned entry while the component asks about its draft.
          // Confirmation waits for this traversal before replaying the Back.
          if(owned&&delta){moving.current=true;window.history.go(delta);}else window.history.replaceState(previous,'',path(previous));
          return;
        }
      }
      if(leavingVisual)approvedVisualPop.current=false;
      if (previous.trail.at(-1) === 'second-chat' && incoming?.trail.at(-1) !== 'second-chat' && secondChat.current) {
        if (secondChat.current.back?.() || !secondChat.current.canLeave()) {
          const delta = previous.trail.length - (incoming?.trail.length ?? 1);
          if (incoming?.owner === previous.owner && delta) { moving.current = true; window.history.go(delta); }
          else window.history.replaceState(previous, '', path(previous));
          return;
        }
        const policy = secondChat.current; secondChat.current = null;
        const next: Entry = { owner: previous.owner, trail: ['home'] };
        window.history.replaceState(next, '', path(next)); current.current = next; setState(next); policy.leave(); return;
      }
      if (incoming?.trail.at(-1) === 'second-chat' && !secondChat.current) {
        if (!guard.current('home') && previous.trail.at(-1) !== 'home') {
          const delta = previous.trail.length - incoming.trail.length;
          if (incoming.owner === previous.owner && delta) { moving.current = true; window.history.go(delta); }
          else window.history.replaceState(previous, '', path(previous));
          return;
        }
        const next: Entry = { owner: previous.owner, trail: ['home'] };
        window.history.replaceState(next, '', path(next)); current.current = next; setState(next); return;
      }
      if (incoming?.owner === previous.owner) {
        if (!guard.current(incoming.trail.at(-1)) && incoming.trail.join('/') !== previous.trail.join('/')) {
          const delta = previous.trail.length - incoming.trail.length;
          if (delta) { moving.current = true; window.history.go(delta); }
          else window.history.replaceState(previous, '', path(previous));
          return;
        }
        current.current = incoming; setState(incoming);
      } else {
        // A stale identity's entry cannot restore its screens into this account.
        const next: Entry = guard.current() ? { owner: previous.owner, trail: ['home'] } : previous;
        window.history.replaceState(next, '', path(next)); current.current = next; setState(next);
      }
    } finally { if(!moving.current&&afterMove.current){const next=afterMove.current;afterMove.current=null;queueMicrotask(()=>{if(alive.current)next();});} }
    };
    window.addEventListener('popstate', pop);
    return () => {alive.current=false;afterMove.current=null;window.removeEventListener('popstate', pop);};
  }, [enabled]);
  const open = (next: HomeDestination, question?: QuestionContext, replace = false) => {
    if (moving.current || !guard.current(next) || (current.current.trail.at(-1) === next && !replace)) return;
    if(next==='activity')retiredActivity.current=false;
    const value: Entry = { owner: initial.owner, trail: replace ? [...current.current.trail.slice(0, -1), next] : [...current.current.trail, next], ...(question ? { question } : {}) };
    if (replace) window.history.replaceState(value, '', path(value)); else window.history.pushState(value, '', path(value)); current.current = value; setState(value);
  };
  const backTo = (target: HomeDestination, replace = false, confirmed = false) => {
    if (moving.current || !guard.current(target)) return;
    if(!confirmed&&current.current.trail.at(-1)==='visual-review'&&visualReview.current&&!visualReview.current(()=>afterRestoration(()=>backTo(target,replace,true))))return;
    const value = current.current, index = value.trail.lastIndexOf(target);
    const installed = entry(window.history.state);
    if (!replace && index >= 0 && index < value.trail.length - 1 && installed?.owner === value.owner) {
      moving.current = true; window.history.go(index - value.trail.length + 1);
    } else if (value.trail.at(-1) !== target) {
      const next: Entry = { owner: value.owner, trail: target === 'home' ? ['home'] : ['home', target] };
      window.history.replaceState(next, '', path(next)); current.current = next; setState(next);
    }
  };
  const openProfileQuestion = (profileQuestionId: string) => {
    if (moving.current || !guard.current() || current.current.trail.at(-1) === 'profile-question-editor') return;
    const value: Entry = { owner: initial.owner, trail: [...current.current.trail, 'profile-question-editor'], profileQuestionId };
    window.history.pushState(value, '', path(value)); current.current = value; setState(value);
  };
  const openVisualReview = (matchId: string) => {
    if (moving.current || !matchId.trim() || !guard.current('visual-review') || current.current.trail.at(-1) === 'visual-review') return;
    const value: Entry = { owner: initial.owner, trail: [...current.current.trail, 'visual-review'], matchId };
    window.history.pushState(value, '', path(value)); current.current = value; setState(value);
  };
  const openScheduling = (connectionId: string, matchId: string, partnerName: string | null, browse = false) => {
    if (moving.current || !connectionId.trim() || !matchId.trim() || !guard.current('scheduling')) return;
    const value: Entry = { owner: initial.owner, trail: [...current.current.trail, browse ? 'partner-profile' : 'scheduling'], connectionId, matchId, partnerName };
    window.history.pushState(value, '', path(value)); current.current = value; setState(value);
  };
  const openPartnerProfile = () => {
    if (moving.current || !current.current.connectionId || !guard.current('partner-profile')) return;
    const value: Entry = { ...current.current, trail: [...current.current.trail, 'partner-profile'] };
    window.history.pushState(value, '', path(value)); current.current = value; setState(value);
  };
  const openSecondChat = (connectionId: string, matchId: string) => {
    if (moving.current || current.current.trail.at(-1) === 'second-chat' || !connectionId.trim() || !matchId.trim() || !guard.current('second-chat')) return false;
    const value: Entry = { owner: initial.owner, trail: [...current.current.trail, 'second-chat'], connectionId, matchId };
    window.history.pushState(value, '', '/'); current.current = value; setState(value); return true;
  };
  // Authoritative bootstrap replaces History without creating an entry intent.
  const restoreSecondChat = (connectionId: string, matchId: string) => {
    const value: Entry = { owner: initial.owner, trail: ['home','second-chat'], connectionId, matchId };
    window.history.replaceState(value,'','/'); current.current = value; setState(value);
  };
  const closeSecondChat = () => {
    secondChat.current = null; moving.current = false;
    const value: Entry = { owner: initial.owner, trail: ['home'] };
    window.history.replaceState(value, '', '/'); current.current = value; setState(value);
  };
  // A confirmed non-ACTIVE profile retires ACTIVE management in place: no entry intent, guard or new entry.
  const retireToHome = () => {
    const value: Entry = { owner: initial.owner, trail: ['home'] };
    window.history.replaceState(value, '', '/'); current.current = value; setState(value);
  };
  const finishInteraction = (target: 'home' | 'activity') => {
    retiredActivity.current=target==='home';
    visualReview.current=null;afterMove.current=null;approvedVisualPop.current=false;moving.current=false;
    const value:Entry={owner:initial.owner,trail:target==='home'?['home']:['home','activity']};
    window.history.replaceState(value,'','/');current.current=value;setState(value);
  };
  return { registerContactDialog, setSearchBack, registerVisualReview, finishInteraction, finishVisualReview: finishInteraction, registerSecondChat, openSecondChat, restoreSecondChat, closeSecondChat, trailIncludesScheduling: state.trail.includes('scheduling'), connectionId: state.connectionId, partnerName: state.partnerName, openScheduling, openPartnerProfile, trailIncludesActivity: state.trail.includes('activity'), trailIncludesActiveManagement: state.trail.some(activeManagementDestination), retireToHome, matchId: state.matchId, openVisualReview, previousDestination: state.trail.at(-2), destination: state.trail.at(-1) ?? 'home', question: state.question, profileQuestionId: state.profileQuestionId, open, openProfileQuestion, backTo };
}
export type HomeNavigation = ReturnType<typeof useHomeNavigation>;
