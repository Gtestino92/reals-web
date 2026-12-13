// Parser-blocking entry, before the application and every other resource.
(() => {
  const valid = location.pathname === '/phone-verification/telegram/callback' &&
    !location.hash && location.search.length <= 8192 && !window.opener && window.top === window;
  const query = valid ? location.search : '';
  history.replaceState(null, '', '/');
  window.realsTelegramReturn = query;
})();
