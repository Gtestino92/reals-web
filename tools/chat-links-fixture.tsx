// WEB-LINKS-01 browser fixture: the real First Chat over a synthetic in-page API (no network, no backend).
// Messages carry links, a YouTube preview whose thumbnail the harness serves, one whose thumbnail fails,
// a long URL and literal markup. Text sends stay pending until `linksFixture.confirm()`.
import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { bootstrapSample } from '../src/test/startupSamples';
import { ApiClient, object } from '../src/auth/api';
import { SessionController } from '../src/auth/session';
import { FirstChat } from '../src/chat/FirstChat';
import '../src/styles/tokens.css';
import '../src/styles/global.css';

const start = Date.now() - 3600_000;
const message = (index: number, senderId: string, content: string) => ({
  id: `msg${index}`, chatSessionId: 'c', senderId, clientMessageId: null as string | null, sentAt: new Date(start + index * 60_000).toISOString(),
  messageType: 'TEXT', content, audio: null, reactionType: null, replyTo: null,
});
const messages = [
  ...Array.from({ length: 16 }, (_, index) => message(index + 1, index % 2 ? 'me' : 'them', `Mensaje de relleno ${index + 1} para desplazar la conversación.`)),
  message(20, 'them', 'Mirá este video https://www.youtube.com/watch?v=AAAAAAAAAAA&t=10s y la nota https://example.com/nota?ref=chat#parte.'),
  message(21, 'them', 'Este no tiene miniatura: https://youtu.be/BBBBBBBBBBB'),
  message(22, 'me', `Enlace largo https://example.com/${'segmento-largo/'.repeat(14)}fin?parametro=${'x'.repeat(40)}#ancla`),
  message(23, 'them', 'Texto <b>literal</b> y www.example.org/ruta (entre paréntesis).'),
];
let release: (() => void)[] = [];
Object.assign(window, { linksFixture: { confirm() { const pending = release; release = []; pending.forEach(resolve => resolve()); } } });
const api = new ApiClient(async (url, init) => {
  const path = new URL(String(url), location.origin).pathname.replace(/^\/api/, '');
  const method = init?.method ?? 'GET';
  const json = (body: unknown) => Response.json(body, { headers: { 'X-Reals-Counterpart-Audio-Access': 'ALLOWED' } });
  if (path === '/me/bootstrap') return json(bootstrapSample({ id: 'me', status: 'ACTIVE' }, { id: 'p', userId: 'me', status: 'ACTIVE', displayName: 'Ejemplo' }));
  if (path === '/me') return json({ id: 'me', status: 'ACTIVE' });
  if (path === '/me/profile') return json({ id: 'p', userId: 'me', status: 'ACTIVE', displayName: 'Ejemplo', countryCode: 'AR' });
  if (path === '/matches/m') return json({ id: 'm', userAId: 'me', userBId: 'them', state: 'CHAT_ACTIVE' });
  if (path === '/matches/m/chat') return json({ id: 'c', matchId: 'm', chatType: 'FIRST_CHAT', status: 'ACTIVE', partner: { userId: 'them', displayName: location.search.includes('phone-badge') ? 'Alicia '.repeat(14).trim() : 'Alicia Ejemplo', phoneVerified: location.search.includes('phone-badge') },
    myDecision: 'PENDING', partnerDecision: 'PENDING', timeoutAt: new Date(Date.now() + 3600_000), serverTime: new Date(), sharedContactRange: null,
    guidance: { question: { id: 'q', instanceId: 'q1', text: '¿Qué te gusta hacer en tu tiempo libre?' }, questionOrdinal: 1, maxQuestions: 3,
      requiredParticipationScore: 100, directQuestionReplyMultiplier: 2, progressionAction: 'NEXT_QUESTION', canRequestNext: false, myNextRequested: false, completed: false } });
  if (path === '/chats/c/exit-requests') return json([]);
  if (path === '/chats/c/messages' && method === 'GET') return json(messages);
  if (path === '/chats/c/messages' && method === 'POST') {
    const body: unknown = JSON.parse(String(init?.body));
    if (!object(body) || typeof body.content !== 'string' || typeof body.clientMessageId !== 'string') throw Error('Unexpected synthetic send');
    await new Promise<void>(resolve => release.push(resolve));
    const sent = { ...message(messages.length + 30, 'me', body.content), clientMessageId: body.clientMessageId, sentAt: new Date().toISOString() };
    messages.push(sent);
    return json(sent);
  }
  throw Error('Unexpected synthetic route');
});
const identity = { uid: 'synthetic', emailVerified: true, getIdToken: async () => 'synthetic', reload: async () => {} };
const controller = new SessionController({ observe: next => { next(identity); return () => {}; }, signIn: async () => identity, signUp: async () => identity, google: async () => identity, verify: async () => {}, signOut: async () => {} }, api, false);
function Fixture() {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  if (state.phase !== 'ready') return <p>Preparando sesión sintética…</p>;
  return <main className="chat-page"><section className="chat-shell"><FirstChat controller={controller} chatId="c" matchId="m" onHome={() => {}}/></section></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
