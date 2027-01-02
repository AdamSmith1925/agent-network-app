// WEB_DIR=<Expo web export> node tests/test-photo-presend/drive.mjs
// Only native pickers enter pre-send. Desktop and Web must still stage a draft.
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, locale: 'zh-CN' });
  page.setDefaultTimeout(8000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    window.mediaUploads = 0;
    window.__routeOverride = url => {
      if (url.pathname === '/api/upload') window.mediaUploads++;
    };
  });
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await page.waitForFunction(() => !!window.__anetLayoutSweep);
  const id = name => page.getByTestId(name);
  const visit = screen => page.evaluate(s => window.__anetLayoutSweep.setScreen(s), screen);
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#239853';
    ctx.fillRect(0, 0, 96, 64);
    return canvas.toDataURL().split(',')[1];
  });
  const image = name => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const choose = async (trigger, files) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), trigger.click()]);
    await chooser.setFiles(files);
  };
  const modal = id('image-annotator-modal');
  for (const [screen, prefix] of [
    [{ name: 'chat', alias: '示例-A' }, 'composer'],
    [{ name: 'dm', alias: 'peer', userId: 'user_a', displayName: 'Peer' }, 'dm'],
  ]) {
    await visit(screen);
    await choose(id(prefix + '-desktop-plus'), [image('first.png'), image('second.png')]);
    const strip = id(prefix + '-draft-strip');
    const edit = id(prefix + '-draft-edit');
    await strip.waitFor();
    await edit.nth(1).waitFor();
    assert.equal(await modal.count(), 0);
    assert.equal(await edit.count(), 2);
    await edit.first().click();
    await modal.waitFor();
    await id('annotator-cancel').click();
    await modal.waitFor({ state: 'detached' });
    assert.equal(await edit.count(), 2, 'cancel preserves the existing draft');
    await edit.first().click();
    await id('annotator-tool-crop').click();
    await id('annotator-rotate-90').click();
    await id('annotator-done').click();
    await modal.waitFor({ state: 'detached' });
    assert.equal(await edit.count(), 2, 'editing replaces only the selected photo and does not send');
    assert.equal(await page.evaluate(() => window.mediaUploads), 0);
    console.log('PASS desktop multi-file draft, cancel and rotate without sending', prefix);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await id('desktop-rail').waitFor({ state: 'detached' });
  await visit({ name: 'chat', alias: '示例-B' });
  await id('composer-plus').click();
  await choose(id('composer-plus-album'), [image('web.png')]);
  await id('composer-draft-strip').waitFor();
  assert.equal(await modal.count(), 0, 'Web keeps draft-first behavior even on narrow screens');
  assert.equal(await page.evaluate(() => window.mediaUploads), 0);
  console.log('PASS narrow Web picker and no upload');
} finally {
  await browser.close();
  web.close();
}
