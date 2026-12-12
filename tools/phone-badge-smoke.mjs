import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(process.env.CONTACT_PLAYWRIGHT_ANCHOR || import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [320, 390, 1280]) {
    for (const colorScheme of ['light', 'dark']) {
      const touch = width < 500;
      const page = await browser.newPage({ viewport: { width, height: 800 }, colorScheme, hasTouch: touch, isMobile: touch });
      await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
      await page.goto('http://127.0.0.1:5179/tools/chat-links-fixture.html?phone-badge');
      const badge = page.getByRole('button', { name: 'Teléfono verificado' });
      const draft = page.getByRole('textbox', { name: 'Mensaje' });
      await draft.fill('Borrador');
      if (touch) await badge.tap(); else await badge.click();
      const tip = page.getByRole('tooltip');
      await tip.waitFor();
      assert(await draft.evaluate(el => el === document.activeElement));
      for (const locator of [badge, tip]) {
        const rect = await locator.boundingBox();
        assert(rect && rect.x >= 0 && rect.x + rect.width <= width && rect.y >= 0);
      }
      assert(await badge.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }));
      await page.keyboard.press('Escape');
      await tip.waitFor({ state: 'detached' });
      assert(await draft.evaluate(el => el === document.activeElement));
      await badge.focus();
      await page.keyboard.press('Enter');
      await tip.waitFor();
      await page.keyboard.press('Escape');
      assert(await badge.evaluate(el => el === document.activeElement));
      assert.equal(await draft.inputValue(), 'Borrador');
      await page.close();
      console.log(width, colorScheme, 'passed');
    }
  }
} finally { await browser.close(); }
