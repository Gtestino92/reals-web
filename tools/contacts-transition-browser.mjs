// W4-R contact transitions. Start Vite on 5174; synthetic fixture rows and fake API only (no real contacts).
// node tools/contacts-transition-browser.mjs — delete reconciliation (delayed and failing), import focus, placement.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { withIdentityChrome } from './identity-chrome.mjs';

const fixture = 'http://127.0.0.1:5174/tools/shared-contacts-fixture.html';
await mkdir('artifacts/contacts-transition', { recursive: true });
await withIdentityChrome(async ({ call, evaluate }) => {
  const wait = async (expression, label) => {
    for (let attempt = 0; attempt < 160; attempt++) { if (await evaluate(`Boolean(${expression})`)) return; await new Promise(r => setTimeout(r, 50)); }
    throw Error('Timed out waiting for ' + label);
  };
  const button = label => `[...document.querySelectorAll('button')].find(b => b.getClientRects().length && !b.disabled && ${label instanceof RegExp ? `${label}.test(b.textContent)` : `b.textContent === ${JSON.stringify(label)}`})`;
  const click = async label => { await wait(button(label), String(label)); await evaluate(`${button(label)}.click()`); };
  const shot = async name => writeFile(`artifacts/contacts-transition/${name}.png`, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  for (const [width, scheme, mode] of [[390, 'light', 'settle-delay'], [1440, 'dark', 'settle-delay'], [390, 'dark', 'settle-fail']]) {
    const tag = `${width}-${scheme}-${mode}`;
    await call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 600 });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
    // Choosing to import records the synthetic account's invitation dismissal; start each run fresh.
    await call('Page.navigate', { url: fixture });await wait('document.readyState === "complete"', 'fixture');await evaluate('localStorage.clear()');
    await call('Page.navigate', { url: `${fixture}?${mode}` });
    await click('Importar mis contactos');
    await click('Acepto participar');
    await click(/^Elegir /);
    await wait("document.querySelector('.contact-rows input')", 'review');
    await evaluate(`${button('Importar contactos')}.focus()`);
    await click('Importar contactos');
    await wait("document.querySelector('.contact-notice')?.textContent.startsWith('Sincronizaste')", 'import outcome');
    assert.equal(await evaluate("document.activeElement?.textContent"), 'Contactos', 'import hands focus to the Contacts heading');
    assert.ok(await evaluate("(() => { const r = document.querySelector('.contact-notice').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()"), 'import outcome is in view');
    await shot(`import-${tag}`);
    // Per-frame recorder for the delete transition.
    await evaluate(`(() => {
      const privacy = document.querySelector('.contact-privacy'); privacy.dataset.identity = 'kept';
      const log = window.transition = { skeleton: false, settling: false, staleData: false, overflow: false, privacyTops: new Set(), frames: 0 };
      const sample = () => {
        log.frames++;
        if (document.querySelector('.contact-skeleton .home-card')) log.skeleton = true;
        const settling = document.querySelector('.contact-settling');
        if (settling) { log.settling = true; if (/teléfono|Contactos sincronizados|Última sincronización/.test(document.querySelector('.contacts').textContent)) log.staleData = true; }
        if (document.documentElement.scrollWidth > innerWidth) log.overflow = true;
        const p = document.querySelector('.contact-privacy'); if (p) log.privacyTops.add(Math.round(p.getBoundingClientRect().top + scrollY) - Math.round(document.querySelector('.contacts .home-card').getBoundingClientRect().top + scrollY));
        if (!log.done) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    })()`);
    await click('Borrar contactos compartidos');
    await click('Borrar contactos');
    await wait("document.querySelector('.contact-settling')", 'settling shell');
    await shot(`delete-settling-${tag}`);
    if (mode === 'settle-fail') {
      await wait(button('Reintentar'), 'retry after failed reconciliation');
      assert.ok(await evaluate("!!document.querySelector('.contact-settling') && !document.querySelector('.contact-settling [role=status]')"), 'failed read keeps the withdrawn shell without progress');
      await shot(`delete-failed-${tag}`);
      await click('Reintentar');
    }
    await wait("[...document.querySelectorAll('h3')].some(h => h.textContent === 'Todavía no importaste contactos')", 'reconciled empty state');
    const log = await evaluate("(() => { window.transition.done = true; const t = window.transition; return { ...t, privacyTops: [...t.privacyTops] }; })()");
    assert.equal(log.skeleton, false, 'no initial-load skeleton after delete');
    assert.equal(log.settling, true, 'operation-local settling shell rendered');
    assert.equal(log.staleData, false, 'deleted data never shown while settling');
    assert.equal(log.overflow, false, 'no horizontal overflow');
    assert.equal(await evaluate("document.querySelector('.contact-privacy').dataset.identity"), 'kept', 'privacy section keeps its node');
    assert.ok(await evaluate("document.querySelector('.contact-privacy .contact-operation-notice')?.textContent.startsWith('Borraste')"), 'delete outcome beside the privacy actions');
    assert.equal(await evaluate("document.activeElement?.textContent"), 'Privacidad', 'delete hands focus to the privacy heading');
    await shot(`delete-settled-${tag}`);
    console.log('PASS', tag, JSON.stringify({ frames: log.frames, privacyOffsets: log.privacyTops }));
  }
});
