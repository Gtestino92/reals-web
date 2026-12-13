// Run with local Vite on port 5174. Exercise the actual Preferencias route.
import { assertSwitchCentered } from './switch-geometry.mjs';
import assert from 'node:assert/strict';
import { withIdentityChrome } from './identity-chrome.mjs';

await withIdentityChrome(async ({ call, evaluate }) => {
  const base = 'http://127.0.0.1:5174';
  await call('Network.enable');
  await call('Network.setBlockedURLs', { urls: [base + '/src/main.tsx*'] });
  const wait = async expression => {
    for (let i = 0; i < 150; i++) {
      if (await evaluate(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw Error(expression);
  };
  for (const width of [320, 1280]) for (const theme of ['light', 'dark']) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: width === 1280 ? 1.25 : 1, mobile: width < 768 });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    await call('Page.navigate', { url: base });
    await wait("document.readyState === 'complete' && !!document.querySelector('#root')");
    await evaluate(`(async () => {
      await import('/src/styles/tokens.css');
      await import('/src/styles/global.css');
      const { default: React } = await import('/node_modules/.vite/deps/react.js');
      const { default: { createRoot } } = await import('/node_modules/.vite/deps/react-dom_client.js');

      const { Home } = await import('/src/home/Home.tsx');
      const { emptyHome } = await import('/src/home/fixtures.ts');
      const { ApiClient } = await import('/src/auth/api.ts');
      const { SessionController } = await import('/src/auth/session.ts');
      const controller = new SessionController({ observe: () => () => {}, phoneVerification: () => { throw Error("Unexpected SMS operation"); } }, new ApiClient(), false);
      const { defaults } = await import('/src/onboarding/contracts.ts');
      const profile = { ...defaults,birthDate:'1995-01-01',city:'Córdoba',authenticityVerificationStatus:'STALE', status:'ACTIVE', id:'p', userId:'u', displayName:'Ana', countryCode:'AR' };
      controller.snapshot = { ...controller.snapshot, phase:'ready', account:{status:'ACTIVE',id:'u'}, profile };
      const home = emptyHome();
      window.calls = [];
      let preferVerifiedPhone = false;
      controller.request = async (path, signal, method = 'GET', body) => {
        calls.push([path,method,body]);
        if (window.delayReads && method === 'GET' && ['/me/profile', '/me/matchmaking-preferences'].includes(path)) {
          await new Promise(resolve => { window.held[path] = resolve; });
        }
        switch(path) {
          case '/matchmaking/queue': return {userId:'u',inQueue:false};
          case '/me/legal-status': return {requirementsSatisfied:true,documents:[]};
          case '/legal/documents/current': return {documents:[]};
          case '/me/home/snapshot': return {home,profile,statusBefore:{version:1,dirty:false,nextRefreshAt:null,serverTime:new Date().toISOString()},nextRefreshAt:null,reconciled:true};
          case '/me/home': return home;
          case '/me/phone-verification': return { available:true, verified:!!window.verifiedAssociation, verifiedPhoneRankingBenefitAvailable:true,
            ...(window.verifiedAssociation ? {provider:'FIREBASE', verifiedAt:'2026-01-01T00:00:00Z',countryCode:'AR',lastDigits:'12'} : {}), supportedCountries:['AR'],
            recentAuthenticationRequired:false, recentAuthenticationMaxAgeSeconds:300, attemptTtlSeconds:600 };
          case '/me/profile/match-filters': Object.assign(profile, body); return profile;
          case '/me/profile': return profile;
          case '/me/matchmaking-preferences':
            if (body) preferVerifiedPhone = body.preferVerifiedPhone;
            return {ownerPhoneVerified:!window.unverified,verifiedPhonePreferenceAvailable:true,preferVerifiedPhone};
          default: return [];
        }
      };
      createRoot(document.querySelector('#root')).render(React.createElement(Home,{controller}));
    })()`);
    const entry = "[...document.querySelectorAll('button')].find(b => b.getClientRects().length && (b.getAttribute('aria-label') === 'Preferencias' || b.textContent.includes('Preferencias')))";
    await wait('!!' + entry);
    await wait("[...document.querySelectorAll('button')].some(b => b.textContent === 'Buscar chat' && !b.disabled)");
    assert.equal(await evaluate("calls.some(([p])=>p.endsWith('/matchmaking-preferences'))"), false);
    await evaluate('window.verifiedAssociation = ' + (theme === 'dark'));
    await evaluate("document.querySelector('button[aria-label=Cuenta]').click()");
    const phoneEntry = "document.querySelector('[data-phone-entry]')";
    await wait(phoneEntry + '?.getClientRects().length');
    const row = await evaluate(`(() => {
      const button = ${phoneEntry}, label = button.firstElementChild.getBoundingClientRect();
      const status = button.lastElementChild.getBoundingClientRect();
      return { text:button.lastElementChild.innerText, horizontal:label.right <= status.left, fits:status.right <= innerWidth };
    })()`);
    assert.ok(row.fits && row.horizontal, JSON.stringify(row));
    assert.ok(row.text.includes(theme === 'dark' ? 'Verificado' : 'Sin verificar'));
    await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Volver a Inicio' && b.getClientRects().length).click()");
    await wait('!!' + entry);
    await evaluate('window.verifiedAssociation = false');
    await evaluate('window.held = {}; window.delayReads = true');
    await evaluate(entry + '.click()');
    await wait('Object.keys(held).length === 2');
    const input = "document.querySelector('.search-preference input')";
    const skeleton = "!!document.querySelector('.management-placeholder')?.getClientRects().length";
    const initialRect = await evaluate("JSON.stringify(document.querySelector('.management-placeholder').getBoundingClientRect())");
    const [first, second] = theme === 'dark' ? ['/me/profile','/me/matchmaking-preferences'] : ['/me/matchmaking-preferences','/me/profile'];
    await evaluate('held[' + JSON.stringify(first) + ']()');
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.ok(await evaluate(skeleton));
    assert.equal(await evaluate("JSON.stringify(document.querySelector('.management-placeholder').getBoundingClientRect())"), initialRect);
    assert.equal(await evaluate("document.body.innerText.includes('Cargando preferencia…') || !!document.querySelector('.search-preference')?.getClientRects().length"), false);
    await evaluate('held[' + JSON.stringify(second) + ']()');
    await wait(input + '?.getClientRects().length');
    await wait("[...document.forms].some(form => form.getClientRects().length && form.getAttribute('aria-label') === 'Preferencias de búsqueda')");
    await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    if (width === 1280) await evaluate("document.body.style.zoom = 1.25");
    const metrics = await evaluate(`(() => {
      const input = ${input};
      input.scrollIntoView({block:'center'});
      input.focus();
      const row = input.labels[0], rect = row.getBoundingClientRect(), target = input.getBoundingClientRect(), copy = row.firstElementChild.getBoundingClientRect();
      const style = getComputedStyle(input);
      return { w:target.width,h:target.height,hit:rect.height,align:copy.right <= target.left, fits:rect.right <= innerWidth,
        outline:style.outlineStyle, color:style.backgroundColor,x:target.x+target.width/2,y:target.y+target.height/2 };
    })()`);
    await assertSwitchCentered(call, '.search-preference input');
    assert.ok(await evaluate("[...document.querySelectorAll('h3')].filter(h => h.getClientRects().length && h.textContent === 'Preferencias de búsqueda').length === 1"));
    assert.ok(await evaluate("(() => { const h = document.querySelector('.onboarding > .home-heading'); return Math.abs(h.getBoundingClientRect().right - h.querySelector('button').getBoundingClientRect().right) < 1; })()"));
    assert.equal(metrics.w, width === 1280 ? 65 : 52); assert.equal(metrics.h, width === 1280 ? 40 : 32);
    assert.ok(metrics.hit >= 48 && metrics.align && metrics.fits, JSON.stringify(metrics));
    assert.equal(metrics.outline, 'solid');
    if (width === 320) {
      await call('Emulation.setTouchEmulationEnabled', { enabled:true });
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:metrics.x,y:metrics.y}]});
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32});
    }
    await wait(input + '.checked');
    await new Promise(resolve => setTimeout(resolve, 180));
    await assertSwitchCentered(call, '.search-preference input');
    assert.notEqual(await evaluate('getComputedStyle('+input+').backgroundColor'), metrics.color);
    assert.equal(await evaluate("calls.filter(([,method])=>method==='PUT').length"), 1);
    await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === 'Volver a Inicio' && b.getClientRects().length).click()");
    await wait('!!' + entry);
    await evaluate('window.held = {}; window.delayReads = true');
    await evaluate(entry + '.click()');
    await wait('Object.keys(held).length === 2');
    assert.equal(await evaluate(skeleton), false);
    assert.ok(await evaluate(input + '?.checked && ' + input + '.getClientRects().length'));
    await evaluate('Object.values(held).forEach(resolve => resolve())');
    assert.deepEqual(await evaluate("calls.filter(([p])=>p.endsWith('/matchmaking-preferences')).map(([,m])=>m)"), ['GET', 'PUT', 'GET']);
    await evaluate('window.delayReads = false; window.unverified = true; document.dispatchEvent(new Event("visibilitychange"))');
    const verify = "document.querySelector('[data-verify-preference]')";
    await wait('!!' + verify);
    await new Promise(resolve => setTimeout(resolve, 160));
    await assertSwitchCentered(call, '.search-preference input');
    assert.ok(await evaluate(input + '.disabled && !' + input + '.checked'));
    assert.ok(await evaluate('Number(getComputedStyle(' + input + ').opacity) < 1'));
    assert.ok(await evaluate("document.querySelector('.search-preference .notification-description').getBoundingClientRect().right <= innerWidth"));
    assert.ok(await evaluate("!document.body.innerText.includes('Descartar preferencia guardada')"));
    assert.ok(await evaluate(verify + '.getBoundingClientRect().height >= 44'));
    assert.ok(await evaluate("document.body.innerText.includes('Tu preferencia está guardada y volverá a aplicarse')"));
    const countReads = "calls.filter(([p])=>p.endsWith('/matchmaking-preferences')).length";
    const reads = await evaluate(countReads);
    await evaluate(verify + '.click()');
    const back = "[...document.querySelectorAll('button')].find(b => b.textContent === 'Volver a Preferencias' && b.getClientRects().length)";
    await wait('!!' + back);
    await wait("document.body.innerText.includes('Beneficios de verificar tu número')");
    assert.equal(await evaluate(countReads), reads);
    await evaluate(width === 320 ? back + '.click()' : 'history.back()');
    await wait('document.activeElement === ' + verify + ' && !!' + verify);
    await wait(countReads + ' === ' + (reads + 1));
    await evaluate('window.unverified = false; document.dispatchEvent(new Event("visibilitychange"))');
    await wait(input + '?.checked && !' + input + '.disabled');
    assert.ok(await evaluate('document.activeElement === ' + input));
    await call('Emulation.setEmulatedMedia', { features:[{name:'forced-colors',value:'active'}, {name:'prefers-reduced-motion',value:'reduce'}] });
    assert.equal(await evaluate('getComputedStyle(' + input + ', "::before").display'), 'none');
    assert.equal(await evaluate('getComputedStyle(' + input + ').transitionDuration'), '0s');
    const form = "document.querySelector('form[aria-label=\"Preferencias de búsqueda\"]')";
    await evaluate(form + ".querySelector('input[type=checkbox]:not(:checked)').click()");
    await evaluate(form + ".querySelector('select').selectedIndex = 1; " + form + ".querySelector('select').dispatchEvent(new Event('change', {bubbles:true}))");
    await evaluate(form + ".querySelector('button[type=submit]').click()");
    await wait("calls.some(([p,m]) => p === '/me/profile/match-filters' && m === 'PUT')");
    assert.equal(await evaluate("calls.filter(([p,m]) => p === '/me/matchmaking-preferences' && m === 'PUT').length"), 1);
    console.log(width, theme, metrics);
  }
});
