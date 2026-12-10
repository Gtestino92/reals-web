// WEB-LINKS-01 clickable chat links and YouTube thumbnails in real Chromium, against the real First Chat
// (tools/chat-links-fixture.tsx: synthetic in-page API, no backend). Genuine CDP input: emulated touch at
// 320/390 px and 844x390 landscape, mouse and keyboard at 1440 px, light and dark schemes.
// No third-party traffic: every host except loopback resolves to NOTFOUND, i.ytimg.com thumbnails are served
// or failed by Fetch interception, and opened tabs are only inspected (their URL and opener access) and closed.
// Not evidence for Safari, iOS, installed apps, physical devices or the native long-press menu.
// Usage: start Vite (`npm run dev -- --host 127.0.0.1 --port 5191 --strictPort`), then
//        node tools/chat-links-browser.mjs [--url=http://127.0.0.1:5191]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { withIdentityChrome } from './identity-chrome.mjs';

const base = process.argv.find(arg => arg.startsWith('--url='))?.slice(6) ?? 'http://127.0.0.1:5191';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const thumbnail = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
const served = thumbnail('AAAAAAAAAAA'), failing = thumbnail('BBBBBBBBBBB');
const output = 'artifacts/chat-links';
mkdirSync(output, { recursive: true });
const viewports = [
  { name: '320-touch-light', width: 320, height: 640, touch: true, scheme: 'light' },
  { name: '390-touch-dark', width: 390, height: 844, touch: true, scheme: 'dark' },
  { name: 'landscape-844x390-touch-dark', width: 844, height: 390, touch: true, scheme: 'dark' },
  { name: '1440-mouse-light', width: 1440, height: 900, touch: false, scheme: 'light' },
];

await withIdentityChrome(async ({ call, evaluate, socket }) => {
  const page = (await call('Target.getTargetInfo')).targetInfo.targetId;
  // Opened tabs by target ID with every URL they reported (a blocked destination can later show an error page).
  const tabs = new Map(), closed = new Set(), requests = [];
  let image = '';
  socket.addEventListener('message', event => {
    const { method, params } = JSON.parse(event.data);
    if ((method === 'Target.targetCreated' || method === 'Target.targetInfoChanged') && params.targetInfo.type === 'page' && params.targetInfo.targetId !== page && !closed.has(params.targetInfo.targetId)) {
      const { targetId, url, canAccessOpener } = params.targetInfo, tab = tabs.get(targetId) ?? { urls: [], opener: canAccessOpener };
      if (url && url !== 'about:blank' && !tab.urls.includes(url)) tab.urls.push(url);
      tabs.set(targetId, { ...tab, opener: tab.opener || canAccessOpener });
    }
    if (method === 'Network.requestWillBeSent' && !/^(https?:\/\/(127\.0\.0\.1|localhost)[:/]|data:|blob:)/.test(params.request.url))
      requests.push({ url: params.request.url, policy: params.request.referrerPolicy, referer: Object.entries(params.request.headers).find(([name]) => name.toLowerCase() === 'referer')?.[1] || null });
    if (method === 'Fetch.requestPaused') void (async () => {
      // The served thumbnail arrives late, so the reserved frame can be measured before and after it loads.
      if (params.request.url === served) { await sleep(700); await call('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: image }); }
      else await call('Fetch.failRequest', { requestId: params.requestId, errorReason: 'ConnectionRefused' });
    })();
  });
  await call('Target.setDiscoverTargets', { discover: true });
  await call('Fetch.enable', { patterns: [{ urlPattern: 'https://i.ytimg.com/*' }] });
  image = await evaluate(`(()=>{const c=document.createElement('canvas');c.width=480;c.height=360;const g=c.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,480,360);g.fillStyle='#3a6ea5';g.fillRect(0,45,480,270);g.fillStyle='#fff';g.font='48px sans-serif';g.fillText('Miniatura',120,200);return c.toDataURL('image/png').split(',')[1];})()`);

  const closeTabs = async () => { for (const id of tabs.keys()) { closed.add(id); await call('Target.closeTarget', { targetId: id }).catch(() => {}); } tabs.clear(); };
  // The first destination each new tab reported and whether it could reach this page (rel=noopener).
  const openedUrls = async (wait = 900) => { await sleep(wait); const urls = [...tabs.values()].map(tab => ({ url: tab.urls[0], opener: tab.opener })); await closeTabs(); return urls; };
  const state = () => evaluate(`(()=>{const t=document.querySelector('.chat-timeline'),d=document.getElementById('chat-draft');return {draft:d.value,draftFocused:document.activeElement===d,
    active:document.activeElement?.tagName,reply:!!document.querySelector('[aria-label="Respuesta seleccionada"]'),scrollTop:Math.round(t.scrollTop),pending:document.querySelectorAll('[data-delivery]').length,
    unseen:!!document.querySelector('.chat-new-messages'),docOverflow:document.documentElement.scrollWidth-innerWidth,timelineOverflow:t.scrollWidth-t.clientWidth};})()`);
  // Scrolls an element into the timeline's center and returns the center of its first line box.
  const point = selector => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('missing '+${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getClientRects()[0];return {x:r.x+Math.min(r.width/2,40),y:r.y+r.height/2};})()`);
  const textLink = 'a.chat-link[href="https://example.com/nota?ref=chat#parte"]';
  const preview = '[data-message-id="msg20"] .chat-link-preview';

  for (const viewport of viewports) {
    const { name, width, height, touch, scheme } = viewport;
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
    await call('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    const press = async (type, x, y) => {
      if (touch) await call('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : [{ x, y }] });
      else await call('Input.dispatchMouseEvent', { type: { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' }[type], x, y, button: 'left', buttons: type === 'up' ? 0 : 1, clickCount: type === 'move' ? 0 : 1 });
    };
    const tap = async ({ x, y }) => { await press('down', x, y); await sleep(40); await press('up', x, y); };
    const drag = async ({ x, y }, dx, dy) => {
      await press('down', x, y);
      for (let step = 1; step <= 10; step++) { await sleep(16); await press('move', x + dx * step / 10, y + dy * step / 10); }
      await sleep(16); await press('up', x + dx, y + dy);
    };
    const load = async () => {
      await closeTabs(); requests.length = 0;
      await call('Page.navigate', { url: `${base}/tools/chat-links-fixture.html` });
      for (let waited = 0; !(await evaluate(`!!document.querySelector('[data-message-id="msg23"]') && !!document.getElementById('chat-draft') && !document.getElementById('chat-draft').disabled`)); waited += 100) {
        assert(waited < 10000, `${name}: fixture did not load`); await sleep(100);
      }
    };

    // Reserved frame: identical height before and after the late thumbnail; the failed one keeps its frame.
    await load();
    const frames = () => evaluate(`(()=>{const f=id=>document.querySelector('[data-message-id="'+id+'"] .chat-link-preview-media');const row=document.querySelector('[data-message-id="msg20"]');
      const img=f('msg20').querySelector('img');return {served:f('msg20').getBoundingClientRect().height,row:row.getBoundingClientRect().height,loaded:!!img&&img.complete&&img.naturalWidth===480,
      failed:f('msg21').hasAttribute('data-failed')&&!f('msg21').querySelector('img'),failedHeight:f('msg21').getBoundingClientRect().height};})()`);
    const before = await frames();
    assert(!before.loaded, `${name}: the thumbnail is measured before it loads`);
    for (let waited = 0; !((await frames()).loaded && (await frames()).failed); waited += 100) { assert(waited < 6000, `${name}: thumbnail load/failure settled`); await sleep(100); }
    const after = await frames();
    assert(before.served > 0 && after.served === before.served && after.row === before.row && after.failedHeight === before.served, `${name}: reserved 16:9 frame (${before.served} → ${after.served}, failed ${after.failedHeight})`);
    // Earlier viewports may leave the thumbnail in Chromium's caches; nothing else is ever requested off-host.
    assert(requests.every(request => request.url === served || request.url === failing), `${name}: only validated thumbnail URLs are requested`);
    assert(requests.filter(request => request.url === served).length <= 1 && requests.filter(request => request.url === failing).length <= 1, `${name}: no thumbnail retry`);
    assert(requests.every(request => request.referer === null && request.policy === 'no-referrer'), `${name}: thumbnails are requested without a referrer`);
    let s = await state();
    assert(s.docOverflow <= 0 && s.timelineOverflow <= 0, `${name}: no horizontal overflow (${s.docOverflow}/${s.timelineOverflow})`);
    const bounds = await evaluate(`(()=>{const t=document.querySelector('.chat-timeline').getBoundingClientRect();return [...document.querySelectorAll('.chat-message')].every(m=>{const r=m.getBoundingClientRect();return r.left>=t.left-0.5&&r.right<=t.right+0.5;})
      &&[...document.querySelectorAll('.chat-link-preview')].every(p=>p.getBoundingClientRect().right<=p.closest('.chat-message').getBoundingClientRect().right+0.5);})()`);
    assert(bounds, `${name}: bubbles, long URLs and previews stay inside the timeline`);
    await point(preview);
    writeFileSync(`${output}/${name}-preview.png`, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await point('[data-message-id="msg22"]');
    writeFileSync(`${output}/${name}-long-url.png`, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    console.log(`PASS ${name}: reserved frame ${after.served}px, failed thumbnail replaced, ${requests.length} validated no-referrer thumbnail request(s), no overflow`);

    // A late thumbnail never scrolls the timeline to the newest message.
    await load();
    await evaluate(`document.querySelector('.chat-timeline').scrollTop=0`);
    for (let waited = 0; !(await frames()).loaded; waited += 100) { assert(waited < 6000, `${name}: late thumbnail loaded`); await sleep(100); }
    s = await state();
    assert(s.scrollTop === 0 && !s.unseen, `${name}: the thumbnail load kept the reader's position`);
    console.log(`PASS ${name}: thumbnail load keeps the scroll position`);

    // Tap/click on a text link with a focused, unsent draft: opens a no-opener tab; draft kept, nothing sent.
    await evaluate(`(()=>{const d=document.getElementById('chat-draft');d.focus();})()`);
    await call('Input.insertText', { text: 'Borrador en curso' });
    await tap(await point(textLink));
    let opened = await openedUrls();
    s = await state();
    assert.deepEqual(opened, [{ url: 'https://example.com/nota?ref=chat#parte', opener: false }], `${name}: the link opens its destination in a new tab without opener access`);
    assert(s.draft === 'Borrador en curso' && !s.reply && s.pending === 0, `${name}: draft kept, no reply, nothing sent`);
    assert(!s.draftFocused && s.active === 'A', `${name}: the link took focus from the draft (keyboard closes and does not reopen)`);
    await tap(await point(preview));
    opened = await openedUrls();
    assert.deepEqual(opened, [{ url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA&t=10s', opener: false }], `${name}: the preview opens the original video URL`);
    console.log(`PASS ${name}: link and preview open validated destinations; draft intact`);

    // Horizontal swipes starting on a link or the preview select a reply and open nothing.
    for (const [label, selector] of [['link', textLink], ['preview', preview]]) {
      await drag(await point(selector), 110, 4);
      opened = await openedUrls(500); s = await state();
      assert(s.reply && opened.length === 0, `${name}: a swipe from the ${label} selects a reply without opening it`);
      await evaluate(`document.querySelector('[aria-label="Quitar respuesta"]').click()`);
    }
    await drag(await point(textLink), 30, 0);
    opened = await openedUrls(500); s = await state();
    assert(!s.reply && opened.length === 0, `${name}: a cancelled swipe neither replies nor opens`);
    console.log(`PASS ${name}: swipes from links reply; cancelled swipes do nothing`);

    if (touch) {
      const top = (await state()).scrollTop;
      await drag(await point(textLink), 0, 160);
      await sleep(400); opened = await openedUrls(300); s = await state();
      assert(s.scrollTop < top && !s.reply && opened.length === 0, `${name}: a vertical drag from a link scrolls (${top} → ${s.scrollTop})`);
      console.log(`PASS ${name}: vertical drag on a link scrolls without reply or navigation`);
    } else {
      await evaluate(`document.querySelector(${JSON.stringify(textLink)}).focus()`);
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      opened = await openedUrls();
      assert.deepEqual(opened.map(tab => tab.url), ['https://example.com/nota?ref=chat#parte'], `${name}: Enter on a focused link opens it`);
      console.log(`PASS ${name}: keyboard activation`);
    }

    // Sending a link: pending and confirmed rows render it; the cached thumbnail is not requested again.
    await evaluate(`(()=>{const d=document.getElementById('chat-draft');d.focus();d.select();})()`);
    await call('Input.insertText', { text: 'Te paso https://youtu.be/AAAAAAAAAAA' });
    await tap(await point('button[aria-label="Enviar mensaje"]'));
    for (let waited = 0; !(await evaluate(`!!document.querySelector('[data-delivery] .chat-link-preview img')`)); waited += 100) { assert(waited < 4000, `${name}: pending preview`); await sleep(100); }
    const pendingHeight = await evaluate(`document.querySelector('[data-delivery] .chat-link-preview-media').getBoundingClientRect().height`);
    await evaluate(`linksFixture.confirm()`);
    for (let waited = 0; (await state()).pending; waited += 100) { assert(waited < 4000, `${name}: confirmation`); await sleep(100); }
    const confirmed = await evaluate(`(()=>{const rows=[...document.querySelectorAll('[data-message-id]')];const row=rows.at(-1);return {link:row.querySelector('a.chat-link')?.getAttribute('href'),height:row.querySelector('.chat-link-preview-media').getBoundingClientRect().height};})()`);
    assert(confirmed.link === 'https://youtu.be/AAAAAAAAAAA' && confirmed.height === pendingHeight, `${name}: confirmed row keeps the link and the frame (${pendingHeight} → ${confirmed.height})`);
    assert(requests.filter(request => request.url === served).length <= 1, `${name}: delivery transitions reuse the loaded thumbnail`);
    console.log(`PASS ${name}: pending → confirmed link and preview without a new thumbnail request`);
  }
}, { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] });
