// WEB_DIR=<Expo web export> node tests/test-album-preview/drive.mjs
// safeAreaSim enables the mobile layout. Picker files, transport and Hub are local fixtures.
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  page.setDefaultTimeout(8000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    window.uploads = [];
    window.sent = 0;
    const append = FormData.prototype.append;
    FormData.prototype.append = function (...args) {
      if (args[0] === 'file' && args[1] instanceof Blob) {
        window.uploads.push(createImageBitmap(args[1]).then(b => [b.width, b.height]));
      }
      return append.apply(this, args);
    };
    window.__routeOverride = (url, body, method) => {
      if (url.pathname === '/api/upload') {
        return { ok: true, file_id: 'fixture-' + window.uploads.length, path: 'fixture', url: '/fixture', size: 600, mime: 'image/png' };
      }
      if (method === 'POST' && ['/api/task', '/api/dm'].includes(url.pathname)) {
        window.sent++;
        if (url.pathname === '/api/dm') {
          return { ok: true, message: { message_id: 'fixture', content: '', created_at: new Date().toISOString() }, delivered: true };
        }
      }
    };
  });
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await page.waitForFunction(() => !!window.__anetLayoutSweep);
  const id = name => page.getByTestId(name);
  const click = name => id(name).click();
  const visit = screen => page.evaluate(s => window.__anetLayoutSweep.setScreen(s), screen);
  const files = await Promise.all([96, 120].map(async width => {
    const data = await page.evaluate(w => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = w === 96 ? '#519a8c' : '#645cb6';
      ctx.fillRect(0, 0, w, 64);
      ctx.fillStyle = '#f6cd67';
      ctx.fillRect(0, 0, 30, 16);
      return canvas.toDataURL().split(',')[1];
    }, width);
    return { name: width + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
  }));
  const choose = async (prefix, entry = 'albumPreview') => {
    await click('composer-plus');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click(prefix + '-plus-' + entry)]);
    await chooser.setFiles(files);
  };
  const rotate = async () => {
    await click('album-edit');
    await click('annotator-tool-crop');
    await click('annotator-rotate-90');
    await click('annotator-done');
    await id('album-preview').waitFor();
  };
  let sends = 0;
  for (const [screen, prefix] of [
    [{ name: 'chat', alias: '示例-A' }, 'composer'],
    [{ name: 'dm', alias: 'peer', userId: 'user_a', displayName: 'Peer' }, 'dm'],
  ]) {
    await visit(screen);
    await choose(prefix);
    await click('album-open');
    assert.equal(await id('album-position').innerText(), '1 / 2');
    const box = await id('album-stage').boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.width * 0.75, y);
    await page.mouse.down();
    await page.mouse.move(box.width * 0.25, y, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('[data-testid="album-position"]')?.textContent === '2 / 2');
    await click('album-original');
    assert.equal(await id('album-original').getAttribute('aria-checked'), 'false');
    await click('album-edit');
    await click('annotator-cancel');
    await id('album-preview').waitFor();
    await click('album-back');
    await click('album-cancel');
    assert.equal(await id(prefix + '-draft-strip').count(), 0);
    assert.equal(await page.evaluate(() => window.uploads.length), sends * 2);

    await choose(prefix, prefix === 'dm' ? 'album' : 'albumPreview');
    if (prefix === 'composer') await click('album-confirm');
    assert.match(await id(prefix + '-draft-count').innerText(), /2/);
    await click(prefix + '-draft-preview');
    await click('album-next');
    await rotate();
    await click('album-back');
    assert.equal(await id(prefix + '-draft-edit').count(), 2);
    await click(prefix + '-draft-preview');
    await click('album-next');
    await rotate();
    await click('album-prev');
    assert.equal(await page.evaluate(() => window.uploads.length), sends * 2);
    await click('album-send');
    await page.waitForFunction(n => window.sent === n, ++sends);
    await id(prefix + '-draft-strip').waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(async () => (await Promise.all(window.uploads)).slice(-2).sort((a, b) => b[0] - a[0])),
      [[96, 64], [64, 120]], 'only the second image is rotated');

    await choose(prefix);
    await click('album-open');
    if (prefix === 'composer') await rotate();
    await click('album-send');
    await page.waitForFunction(n => window.sent === n, ++sends);
    assert.equal(await page.evaluate(() => window.uploads.length), sends * 2);
    assert.deepEqual(await page.evaluate(async () => (await Promise.all(window.uploads)).slice(-2).sort((a, b) => b[0] - a[0])),
      [[120, 64], prefix === 'composer' ? [64, 96] : [96, 64]]);
    console.log('PASS preview, back, confirm, draft, rotate and send', prefix);
  }
  await click('composer-plus');
  const [mixed] = await Promise.all([page.waitForEvent('filechooser'), click('dm-plus-album')]);
  await mixed.setFiles([files[0], { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fixture') }]);
  assert.match(await id('dm-draft-count').innerText(), /2/);
  assert.match(await id('dm-draft-preview').innerText(), /\(1\)/);
  await click('dm-draft-preview');
  assert.equal(await id('album-position').innerText(), '1 / 1');
  assert.match(await id('album-send').innerText(), /\(2\)/);
  await click('album-back');
  assert.equal(await page.evaluate(() => window.sent), sends);
  await page.setViewportSize({ width: 1280, height: 850 });
  await id('dm-desktop-plus').waitFor();
  assert.equal(await id('dm-plus-albumPreview').count(), 0);
} finally {
  await browser.close();
  web.close();
}
