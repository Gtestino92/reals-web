import { useEffect, useState } from 'react';
import type { SessionController } from '../auth/session';
import { parseStatus, statusPath } from '../phone/contracts';
import { invitationBenefits, takePhoneBenefits } from '../phone/invitationBenefits';

const dismissed = new Set<string>();
const key = (account: string) => 'reals:phone-invitation:v1:' + account;
function isDismissed(account: string) {
  if (dismissed.has(account)) return true;
  try { return localStorage.getItem(key(account)) === 'dismissed'; } catch { return false; }
}

export function PhoneInvitation({ controller, account, disabled, open }: { controller: SessionController; account: string; disabled: boolean; open: () => void }) {
  const [benefits, setBenefits] = useState<string[]>([]);
  const generation = controller.sessionGeneration;
  useEffect(() => {
    let attached = true;
    let pending: AbortController | undefined;
    const current = () => controller.sessionGeneration === generation && controller.snapshot.account?.id === account &&
      controller.snapshot.phase === 'ready' && controller.snapshot.account.status === 'ACTIVE' && !isDismissed(account);
    async function refresh() {
      if (!attached || document.visibilityState === 'hidden' || !current() || pending) return;
      const recent = takePhoneBenefits(controller);
      if (recent) { setBenefits(recent); return; }
      const read = new AbortController();
      pending = read;
      try {
        const status = parseStatus(await controller.request(statusPath, read.signal));
        if (!read.signal.aborted && current()) setBenefits(invitationBenefits(status));
      } catch {
        if (!read.signal.aborted && current()) setBenefits([]);
      } finally { if (pending === read) pending = undefined; }
    }
    function visibility() {
      if (document.visibilityState === 'hidden') { pending?.abort(); pending = undefined; }
      else void refresh();
    }
    queueMicrotask(() => void refresh());
    document.addEventListener('visibilitychange', visibility);
    return () => { attached = false; pending?.abort(); document.removeEventListener('visibilitychange', visibility); };
  }, [account, controller, generation]);
  if (!benefits.length || isDismissed(account)) return null;
  function dismiss() {
    dismissed.add(account);
    try { localStorage.setItem(key(account), 'dismissed'); } catch { /* The document retains the dismissal. */ }
    setBenefits([]);
  }
  return <aside className="home-card contact-invite"><h3>Verificá tu número</h3>
    <p>{benefits.join(' ')}</p>
    <div className="contact-bulk"><button type="button" className="contact-primary" disabled={disabled} onClick={open}>Verificar mi número</button>
      <button type="button" disabled={disabled} onClick={dismiss}>Ahora no</button></div></aside>;
}
