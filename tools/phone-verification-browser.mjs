// PHONE-UX modal layout and provider-challenge placement in real Chromium, against the real PhoneVerification
// (tools/phone-verification-fixture.tsx: synthetic controller and phone factory, no backend, Firebase or SMS).
// Checks per viewport: the application root is inert while the modal is open; a body-level element with a very
// high z-index (standing in for Google's challenge) stays on top and receives a genuine CDP click; the primary
// action stays reachable across number, code and outcome steps; no horizontal overflow; focus returns
// to the opener; screenshots and results.json in artifacts/phone-verification.
// Not evidence for real reCAPTCHA, SMS, OTP autofill, Safari, iOS or physical devices.
// Usage: start Vite (`npm run dev -- --host 127.0.0.1 --port 5193 --strictPort`), then
//        node tools/phone-verification-browser.mjs [--url=http://127.0.0.1:5193]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { withIdentityChrome } from './identity-chrome.mjs';

const base = process.argv.find(arg => arg.startsWith('--url='))?.slice(6) ?? 'http://127.0.0.1:5193';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const output = 'artifacts/phone-verification';
mkdirSync(output, { recursive: true });
const viewports = [
  { name: '320-light', width: 320, height: 640, mobile: true, scheme: 'light' },
  { name: '390-dark', width: 390, height: 844, mobile: true, scheme: 'dark' },
  { name: '320-dark', width: 320, height: 640, mobile: true, scheme: 'dark' },
  { name: '390-light', width: 390, height: 844, mobile: true, scheme: 'light' },
  { name: '1440-dark', width: 1440, height: 900, mobile: false, scheme: 'dark' },
  { name: 'landscape', width: 720, height: 320, mobile: true, scheme: 'light' },
  { name: '1440-light', width: 1440, height: 900, mobile: false, scheme: 'light' },
];
const results = [];
await withIdentityChrome(async ({ call, evaluate }) => {
  await call('Page.enable');
  const until = async (expression, label, timeout = 5000) => {
    for (const start = Date.now(); Date.now() - start < timeout; await sleep(50)) if (await evaluate(expression)) return;
    throw Error(`Timed out waiting for ${label}`);
  };
  const shot = async name => { const { data } = await call('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${output}/${name}.png`, Buffer.from(data, 'base64')); };
  const clickText = text => evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!b)throw Error('missing '+${JSON.stringify(text)});b.click();})()`);
  const type = async (selector, text) => { await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`); await call('Input.insertText', { text }); };
  const primary = () => evaluate(`(()=>{const r=document.querySelector('.phone-dialog-primary').getBoundingClientRect(),b=document.querySelector('.phone-dialog-body');return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),content:Math.round([...b.children].reduce((sum,e)=>sum+e.getBoundingClientRect().height,0))};})()`);
  const overflow = () => evaluate(`(()=>{const p=document.querySelector('.phone-dialog');return {document:Math.max(0, document.documentElement.scrollWidth-document.documentElement.clientWidth),panel:p?p.scrollWidth-p.clientWidth:0};})()`);
  if (process.argv.includes('--telegram')) {
    // Inspect the parser-blocking capture in isolation, before any Firebase initialization.
    await call('Network.enable');
    await call('Network.setBlockedURLs', { urls: ['*/src/phone/callbackEntry.ts*', 'https://*'] });
    await call('Page.navigate', { url: base + '/phone-verification/telegram/callback?code=fixture&state=test' });
    await until("location.pathname === '/' && window.realsTelegramReturn === '?code=fixture&state=test'", 'scrubbed callback');
    assert.equal(await evaluate("location.search + location.hash"), '');
    assert.equal(await evaluate("document.querySelector('meta[name=referrer]').content"), 'no-referrer');
    await call('Network.setBlockedURLs', { urls: ['https://*'] });
  }
  for (const viewport of viewports) {
    await call('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: viewport.scheme }] });
    await call('Page.navigate', { url: `${base}/tools/phone-verification-fixture.html${viewport.mobile ? '?badge=1' : ''}` });
    await until(`[...document.querySelectorAll('button')].some(e=>e.textContent==='Cuenta')`, 'account entry');
    await clickText('Cuenta');
    await until("document.querySelector('.account-placeholder')?.getClientRects().length", 'Account loading');
    assert.equal(await evaluate("document.querySelectorAll('.account-phone-skeleton').length"), 0);
    assert.equal(await evaluate("document.querySelector('#account-options').getClientRects().length"), 0);
    await until("document.querySelector('[data-phone-entry]')?.getClientRects().length", 'phone entry');
    const entryBox = "JSON.stringify(document.querySelector('[data-phone-entry]').getBoundingClientRect())";
    const settledBox = await evaluate(entryBox);
    if (viewport.width >= 768) {
      const entryGeometry = await evaluate(`(()=>{
        const button = document.querySelector('[data-phone-entry]');
        const outer = button.getBoundingClientRect(), title = button.firstElementChild.getBoundingClientRect(), status = button.lastElementChild.getBoundingClientRect();
        return { gap: status.left - title.right, offset: Math.abs((title.left + status.right - outer.left - outer.right) / 2) };
      })()`);
      assert.ok(entryGeometry.gap >= 0 && entryGeometry.gap <= 16 && entryGeometry.offset <= 1, JSON.stringify(entryGeometry));
    }
    await evaluate("document.dispatchEvent(new Event('visibilitychange'))");
    await until("document.body.dataset.statusReads === '2'", 'background refresh');
    assert.equal(await evaluate(entryBox), settledBox);
    assert.equal(await evaluate("document.querySelector('.account-placeholder')"), null);
    await evaluate("document.querySelector('[data-phone-entry]').click()");
    await evaluate('history.back()');
    await until("document.activeElement.matches('[data-phone-entry]')", 'Back focus');
    await evaluate("document.activeElement.click()");
    await until("document.querySelector('.account-phone-back')?.getClientRects().length", 'phone Back button');
    const backAlignment = await evaluate(`(()=>{
      const button = document.querySelector('.account-phone-back');
      const r = button.getBoundingClientRect(), header = button.parentElement.getBoundingClientRect();
      return { rightAligned: Math.abs(r.right - header.right) <= 1, fits: r.left >= header.left - 1 && r.right <= innerWidth };
    })()`);
    assert.deepEqual(backAlignment, { rightAligned: true, fits: true }, `phone Back alignment: ${viewport.name}`);
    await clickText('Volver a Cuenta');
    await until("document.activeElement.matches('[data-phone-entry]')", 'explicit Back focus');
    await evaluate("document.activeElement.click()");
    assert.equal(await evaluate('document.body.dataset.statusReads'), '2');
    assert.ok(await evaluate("!!document.querySelector('.account-phone-actions .login-primary') && !!document.querySelector('.phone-benefits-trigger.phone-link-button:not(.login-outlined)')"));
    await evaluate("document.querySelector('.phone-benefits-trigger').focus()");
    for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent', {type,key:' ',code:'Space',windowsVirtualKeyCode:32,...(type === 'keyDown' ? {text:' '} : {})});
    await until("!!document.querySelector(':popover-open')", 'keyboard benefits activation');
    assert.ok(await evaluate(`(()=>{const r=document.querySelector(':popover-open').getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && document.querySelector('[popovertarget]').getBoundingClientRect().height>=44})()`));
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until("!document.querySelector(':popover-open')", 'benefits dismissed');
    await clickText('Beneficios de verificar tu número');
    await until("!!document.querySelector(':popover-open')", 'benefits reopened');
    assert.ok(await evaluate(`(()=>{const panel=document.querySelector('.phone-benefits:popover-open'),r=panel.getBoundingClientRect(),title=panel.querySelector('h4').getBoundingClientRect(),list=panel.querySelector('ul').getBoundingClientRect();return r.left>=15&&r.right<=innerWidth-15&&list.top-title.bottom>=12&&panel.scrollWidth<=panel.clientWidth})()`));
    await clickText('Cerrar');
    await until("!document.querySelector(':popover-open')", 'explicit benefits close');
    await clickText('Verificar número');
    await until("!!document.querySelector('[role=dialog]')", 'dialog before browser Back');
    await evaluate('history.back()');
    await until("!document.querySelector('[role=dialog]') && document.activeElement.textContent === 'Verificar número'", 'dialog dismissed before subsection');
    await shot(`${viewport.name}-summary`);
    await clickText('Verificar número');
    await until(`!!document.querySelector('[role=dialog][aria-modal=true]')`, 'modal');
    const methods = await evaluate("document.querySelector('.phone-dialog select')?.value");
    if (methods || process.argv.includes('--telegram')) {
      assert.equal(methods, 'TELEGRAM');
      assert.equal(await evaluate("document.querySelector('.phone-dialog-primary').textContent"), 'Continuar con Telegram');
      assert.equal(await evaluate("document.querySelectorAll('.phone-dialog input, .account-phone-country select:not(:first-child)').length > 1"), false);
      assert.equal(await evaluate("document.querySelector('.phone-dialog input')"), null);
      await shot(viewport.name + '-telegram');
      await evaluate("const select = document.querySelector('.phone-dialog select'); select.value = 'FIREBASE'; select.dispatchEvent(new Event('change', { bubbles: true }))");
    }
    const inert = await evaluate(`document.getElementById('root').hasAttribute('inert')`);
    const number = await primary();
    const panelHeight = await evaluate("document.querySelector('.phone-dialog').getBoundingClientRect().height");
    if (!viewport.mobile) assert.ok(panelHeight < (methods ? 510 : 400), `compact desktop panel: ${panelHeight}px`);
    if (viewport.mobile) {
      await clickText('Enviar código');
      await until("!!document.querySelector('.phone-field-error')", 'validation error');
      const keyboard = await evaluate(`(()=>{
        Object.defineProperty(visualViewport,'height',{configurable:true,value:240});
        visualViewport.dispatchEvent(new Event('resize'));
        const error=document.querySelector('.phone-field-error');
        error.textContent=error.textContent.repeat(10);
        error.scrollIntoView({block:'end'});
        const footer=document.querySelector('.phone-dialog-actions').getBoundingClientRect();
        const scroll=document.querySelector('.phone-dialog-scroll');
        const metrics={scale:visualViewport.scale,offset:visualViewport.offsetTop,overlay:document.querySelector(".phone-dialog-overlay").getBoundingClientRect().toJSON(),panel:document.querySelector(".phone-dialog").getBoundingClientRect().toJSON()};
        const visible=footer.bottom<=visualViewport.offsetTop+240 && error.getBoundingClientRect().bottom<=footer.top && scroll.scrollTop>0;
        delete visualViewport.height;
        visualViewport.dispatchEvent(new Event('resize'));
        return {visible, metrics, footer: footer.toJSON(), errorBottom:error.getBoundingClientRect().bottom, scrolled:scroll.scrollTop, height:scroll.clientHeight};
      })()`);
      assert.ok(keyboard.visible,JSON.stringify(keyboard));
    }
    const numberRow = await evaluate(`(()=>{const [p,a,n]=[...document.querySelectorAll('.phone-number-row > *')].map(e=>e.getBoundingClientRect());return {aligned:Math.abs(p.top-a.top)<1&&Math.abs(a.top-n.top)<1&&Math.abs(p.height-a.height)<1,fits:n.right<=document.querySelector('.phone-dialog').getBoundingClientRect().right};})()`);
    await shot(`${viewport.name}-number`);
    await type('input[autocomplete="tel-area-code"]', '11');
    await type('input[autocomplete="tel-local"]', '00000042');
    await clickText('Enviar código');
    await until(`!!document.getElementById('simulated-challenge')`, 'challenge');
    assert.ok(await evaluate("!!document.querySelector('.phone-dialog-primary[aria-disabled=true] .phone-spinner')"));
    // Genuine hit test and click at the challenge's control: it must be above the overlay and not inert.
    const point = await evaluate(`(()=>{const r=document.querySelector('#simulated-challenge button').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    const onTop = await evaluate(`document.elementFromPoint(${point.x},${point.y})?.closest('#simulated-challenge')!==null`);
    await shot(`${viewport.name}-challenge`);
    for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await until(`!!document.querySelector('input[autocomplete="one-time-code"]')`, 'code step');
    await type('input[autocomplete="one-time-code"]', '012345');
    await sleep(100);
    const slots = await evaluate(`[...document.querySelectorAll('.phone-otp-slots span')].map(e=>e.textContent).join('')`);
    const code = await primary();
    const automatic = await evaluate(`document.querySelector('.phone-dialog-primary').textContent`);
    await shot(`${viewport.name}-code`);
    await clickText('Verificar código');
    await until(`[...document.querySelectorAll('button')].some(e=>e.textContent==='Listo')`, 'outcome');
    const outcome = await primary();
    const flow = await overflow();
    await shot(`${viewport.name}-outcome`);
    await clickText('Listo');
    await until(`!document.querySelector('[role=dialog]')`, 'closed');
    await sleep(50);
    const restored = await evaluate(`!document.getElementById('root').hasAttribute('inert')&&document.activeElement?.textContent==='Cambiar número'`);
    if (viewport.mobile) {
      await call('Emulation.setTouchEmulationEnabled', {enabled:true});
      const point = await evaluate(`(()=>{const b=document.querySelector('[popovertarget]'); b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else await clickText('Beneficios de tu verificación');
    await until("!!document.querySelector(':popover-open')", 'verified benefits');
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x:2,y:2,button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:2,y:2,button:'left',clickCount:1});
    await until("!document.querySelector(':popover-open')", 'outside dismissal');
    const result = { viewport: viewport.name, inert, panelHeight, numberRow, challengeOnTop: onTop, slots, codeLabelBeforeClick: automatic, primary: { number, code, outcome }, overflow: flow, restored };
    assert.equal(await evaluate("document.body.dataset.footerClipped === 'true'"), false, 'primary action visible throughout operation');
    results.push(result);
    assert.equal(inert, true); assert.equal(onTop, true); assert.equal(slots, '012345'); assert.equal(automatic, 'Verificar código');
    assert.deepEqual(numberRow, { aligned: true, fits: true }); assert.deepEqual(flow, { document: 0, panel: 0 }); assert.equal(restored, true);
    // The footer stays reachable as the panel adapts to each step.
    assert.equal(number.w, code.w); assert.equal(number.h, code.h); assert.equal(number.w, outcome.w);
    for (const r of [number, code, outcome]) assert.ok(r.y >= 0 && r.y+r.h <= viewport.height);
    assert.ok(code.y + code.h <= viewport.height, 'primary action visible');
  }
});
writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
