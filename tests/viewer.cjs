// Run with Playwright against a static server. BASE_URL may include a Pages subdirectory.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://localhost:4196/';
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 660, height: 460 } });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.text().includes('INVALID_')) errors.push(m.text());
    });
    page.setDefaultTimeout(65000);
    async function ready() {
      await page.waitForFunction(
        () => window.__hike && document.querySelector('#v').width >= window.innerWidth,
      );
      assert.equal(
        await page.evaluate(() => document.querySelector('#v').getContext('webgl2').getError()),
        0,
      );
      assert.deepEqual(errors, []);
    }
    async function snap(name) {
      if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE + '/' + name + '.png' });
    }
    for (const id of ['zion', 'mara', 'giza', 'stonehenge']) {
      await page.goto(base + '?scene=' + id);
      await ready();
      console.log(id, await page.title());
      assert.equal(await page.locator('#gallery').isVisible(), id === 'zion');
      await snap(id);
      if (id === 'zion') {
        await page.click('#gallery');
        await page.click('#thumbs button[data-photo="5"]');
        await page.click('#explore');
        await page.waitForSelector('body.parallax');
        await ready();
        await snap('photo');
        await page.locator('#slide').evaluate((e) => {
          e.value = '1.5';
          e.dispatchEvent(new Event('input'));
        });
        await page.waitForTimeout(450);
        await ready();
        await snap('slide');
        await page.click('#cNext');
        await page.click('#cClose');
        assert.equal(await page.locator('#cmp').isVisible(), false);
        await page.click('#gear');
        await page.selectOption('#tQual', 'fast');
        await page.selectOption('#tSeason', 'mar');
        await page.click('#gear');
        await page.click('#play');
        await page.waitForFunction(() => window.__hike.st.s > 0);
        await page.click('#play');
        assert.equal(await page.evaluate(() => window.__hike.st.playing), false);
        await page.click('#mDrone');
        await page.click('#mFree');
        await page.click('#mVista');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('#prof').press('ArrowRight');
        assert.equal(await page.evaluate(() => window.__hike.st.mode), 'hike');
        await page.setViewportSize({ width: 660, height: 460 });
      }
      await page.click('#location');
      assert.equal(await page.locator('#places a').count(), 4);
      await page.click('#views button[data-i="1"]');
      assert.equal(await page.locator('#mVista').getAttribute('aria-pressed'), 'true');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})();
