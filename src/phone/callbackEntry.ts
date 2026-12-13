import { channelName, digest, popupKey, restartMessage, telegramOrigin } from './telegram';

async function handleReturn() {
  const query = window.realsTelegramReturn;
  delete window.realsTelegramReturn;
  const clean = location.pathname === '/' && !location.search && !location.hash;
  if (!clean) history.replaceState(null, '', '/');
  document.body.textContent = restartMessage;
  if (!clean || !query || location.origin !== telegramOrigin || window.opener || window.top !== window) return;

  const marker = sessionStorage.getItem(popupKey);
  if (marker === null) {
    if (!sessionStorage.getItem('reals:telegram-attempt')) return;
    document.body.replaceChildren(Object.assign(document.createElement('div'), { id: 'root' }));
    window.realsTelegramReturn = query;
    await import('../main');
    return;
  }
  sessionStorage.removeItem(popupKey);
  const states = new URLSearchParams(query).getAll('state');
  if (states.length !== 1 || !states[0] || !/^[A-Za-z0-9_-]{43}$/.test(states[0]) ||
      await digest(states[0]) !== marker) return;
  const channel = new BroadcastChannel(channelName(marker));
  const timeout = setTimeout(() => channel.close(), 5000);
  channel.onmessage = event => {
    if (event.origin !== telegramOrigin || event.data !== 'received') return;
    clearTimeout(timeout);
    channel.close();
    document.body.textContent = 'Volvé a la pestaña original de Reals para ver el resultado.';
    window.close();
  };
  channel.postMessage(query);
}
void handleReturn().catch(() => { document.body.textContent = restartMessage; });
