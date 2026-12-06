import { useEffect, useState } from 'react';
const STALE_MS = 1000;
// Advisory presentation clock only. Authoritative lifecycle stays in Home polling.
// An inactive or hidden Home freezes this clock; the first frame after it becomes
// active or visible again must not classify deadlines with that frozen value.
export function useHomeTime(active = true) {
  const [clock,setClock] = useState(() => ({ now: Date.now(), active }));
  let now = clock.now;
  if (clock.active !== active) {
    // Render-phase correction: the first committed active frame already uses a fresh time.
    const next = { now: active ? Date.now() : clock.now, active };
    setClock(next); now = next.now;
  } else if (active && document.visibilityState === 'visible') {
    const current = Date.now();
    if (current - clock.now >= STALE_MS) { setClock({ now: current, active }); now = current; }
  }
  useEffect(() => {
    if (!active) return;
    const update = () => { if (document.visibilityState === 'visible') setClock({ now: Date.now(), active: true }); };
    update(); const timer = window.setInterval(update,1000);
    document.addEventListener('visibilitychange',update); window.addEventListener('pageshow',update);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange',update); window.removeEventListener('pageshow',update); };
  },[active]);
  return now;
}
