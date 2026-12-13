// If the early capture failed to load, discard the exchange and scrub before importing the application.
if (typeof window.realsTelegramReturn !== 'string' || location.pathname !== '/' || location.search || location.hash) {
  history.replaceState(null, '', '/');
  window.realsTelegramReturn = '';
}
void import('../main');
