// PHONE-UX browser fixture: the real PhoneVerification (summary and modal) over a synthetic controller and a
// synthetic phone factory. No network, Firebase, reCAPTCHA or SMS. `sendCode` simulates only the *placement* of
// a provider challenge: a body-level element with a very high z-index (as Google appends its challenge), which
// must be clicked to continue. It is not evidence of real reCAPTCHA behavior.
// Query: `?verified=1` starts with a fictional verified association.
import { createRoot } from 'react-dom/client';
import type { SessionController } from '../src/auth/session';
import { AccountSection } from '../src/home/AccountSection';
import { useHomeNavigation } from '../src/home/useHomeNavigation';
import { useRef } from 'react';
import '../src/home/home.css';
import type { PhoneAuthFactory } from '../src/phone/secondaryAuth';
import '../src/styles/tokens.css';
import '../src/styles/global.css';
import '../src/auth/login.css';

const verified = new URLSearchParams(location.search).has('verified');
const base = { availableProviders: ['FIREBASE', 'TELEGRAM'], publicBadgeEnabled: new URLSearchParams(location.search).has('badge'), activeMatchBonusMax: 1, available: true, provider: null, verifiedAt: null, countryCode: null, lastDigits: null, supportedCountries: ['AR'], recentAuthenticationMaxAgeSeconds: 300, attemptTtlSeconds: 600 };
const unverifiedStatus = { ...base, verified: false, recentAuthenticationRequired: false };
const verifiedStatus = (lastDigits: string) => ({ ...base, verified: true, provider: 'FIREBASE', verifiedAt: new Date().toISOString(), countryCode: 'AR', lastDigits, recentAuthenticationRequired: true });
let status: unknown = verified ? verifiedStatus('81') : unverifiedStatus;
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const controller = {
  snapshot: {account:{id:"synthetic"}},
  get phoneVerification() { return factory; },
  sessionGeneration: 1,
  hasPasswordProvider: true,
  subscribe: () => () => {},
  primaryAuthentication: async () => ({ provider: 'password', authTime: Date.now() - 30_000 }),
  reauthenticatePrimary: async () => {},
  request: async (path: string, _signal?: AbortSignal, method = 'GET', body?: unknown) => {
    await delay(250);
    if (path === '/me/phone-verification' && method === 'GET') {
      document.body.dataset.statusReads = String(Number(document.body.dataset.statusReads ?? 0) + 1);
      return status;
    }
    if (path === '/me/phone-verification/attempts' && method === 'POST') {
      const now = Date.now(), requested = (body as { phoneNumber: string }).phoneNumber;
      return { attemptId: '00000000-0000-4000-8000-000000000001', phoneNumber: requested, countryCode: 'AR', expiresAt: new Date(now + 600_000).toISOString(), serverTime: new Date(now).toISOString() };
    }
    if (path.endsWith('/completion') && method === 'POST') { status = verifiedStatus('42'); return status; }
    if (path === '/me/phone-verification' && method === 'DELETE') { status = unverifiedStatus; return undefined; }
    throw new Error(`Unexpected ${method} ${path}`);
  },
} as unknown as SessionController;
const factory: PhoneAuthFactory = () => ({
  sendCode: (_phoneNumber, host) => new Promise<void>(resolve => {
    host.dataset.used = 'true';
    const challenge = document.createElement('div');
    challenge.id = 'simulated-challenge';
    challenge.setAttribute('style', `position:absolute;z-index:2000000000;left:50%;top:${scrollY + 80}px;transform:translateX(-50%);width:min(300px,90vw);height:240px;background:#fff;color:#000;border:1px solid #888;display:grid;place-items:center;`);
    const solve = document.createElement('button');
    solve.textContent = 'Desafío simulado';
    solve.addEventListener('click', () => { challenge.remove(); resolve(); });
    challenge.append(solve);
    document.body.append(challenge);
  }),
  confirmCode: async () => { await delay(300); return 'synthetic-proof'; },
  dispose: async () => {},
});
// Record painted frames where any part of the primary action falls outside the visual viewport.
function observeFooter() {
  const button = document.querySelector('.phone-dialog-primary');
  if (button && visualViewport) {
    const rect = button.getBoundingClientRect();
    if (rect.top < visualViewport.offsetTop || rect.bottom > visualViewport.offsetTop + visualViewport.height) {
      document.body.dataset.footerClipped = 'true';
    }
  }
  requestAnimationFrame(observeFooter);
}
requestAnimationFrame(observeFooter);
function AccountFixture() {
  const locked = useRef(false);
  const navigation = useHomeNavigation(() => !locked.current);
  const page = navigation.destination === 'phone-verification';
  const active = page || navigation.destination === 'account';
  return <main className="home home-management-page">
    {!active && <button onClick={() => navigation.open('account')}>Cuenta</button>}
    <div hidden={!active}><AccountSection controller={controller} disabled={false} phoneActive={active} phonePage={page}
      onPhonePage={() => navigation.open('phone-verification')} onBack={() => navigation.backTo(page ? 'account' : 'home')}
      onNavigationBlockedChange={value => { locked.current = value; }}/></div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<AccountFixture/>);
