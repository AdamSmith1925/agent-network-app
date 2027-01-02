// WEB_DIR=<web export> [OUT=<screenshots>] node tests/test-node-avatar/drive.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { initScript, serveExport, ANDROID_UA, findChromium } from '../test-layout-sweep/harness.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const out = process.env.OUT;
const file = fileURLToPath(new URL('../../assets/avatars/avatar-08.webp', import.meta.url));

function transport() {
  const shell = window.__TAURI_INTERNALS__;
  const invoke = shell.invoke;
  const profiles = ['net-sweep', 'net-other'].map((networkId, i) => ({
    profileId: i === 0 ? 'p-sweep' : 'other', networkId, username: i ? 'second' : 'tester',
    serverUrl: 'http://mock-hub.invalid', createdAt: i, updatedAt: 3 - i,
  }));
  let current = profiles[0];
  const revoke = URL.revokeObjectURL.bind(URL);
  window.released = [];
  URL.revokeObjectURL = uri => { window.released.push(uri); revoke(uri); };
  window.calls = [];
  shell.invoke = async (cmd, data) => {
    if (cmd === 'list_desktop_profiles') return JSON.stringify({ active_profile_id: current.profileId, profiles });
    if (cmd === 'switch_desktop_profile') current = profiles.find(p => p.profileId === data.profileId);
    if (['switch_desktop_profile', 'load_active_desktop_profile', 'load_desktop_profile'].includes(cmd)) {
      return JSON.stringify({ ...current, token: 'fixture-' + current.profileId });
    }
    if (cmd !== 'pooled_fetch_bin') return invoke(cmd, data);
    const bytes = new Uint8Array(data);
    const pos = 4 + new DataView(bytes.buffer).getUint32(0);
    const { url, method, headers } = JSON.parse(new TextDecoder().decode(bytes.slice(4, pos)));
    const u = new URL(url);
    const path = u.pathname + u.search;
    if (u.pathname !== '/api/nodes' && !u.pathname.includes('/avatar') && u.pathname !== '/api/auth/me') return invoke(cmd, data);
    const h = new Headers(headers);
    window.calls.push({ path, method, authorized: h.has('authorization') });
    const body = bytes.slice(pos);
    const type = h.get('content-type');
    let png;
    if (method === 'POST') {
      const form = await new Response(body, { headers: h }).formData();
      const file = form.get('file');
      const bitmap = await createImageBitmap(file);
      window.upload = { type: file.type, fields: [...form.keys()], edge: Math.max(bitmap.width, bitmap.height) };
      bitmap.close();
      png = [...new Uint8Array(await file.arrayBuffer())];
    }
    const result = method === 'POST' && window.rejectUpload ? { status: 404, body: [] } :
      await window.avatarFixture({ path, method, type, other: current.profileId === 'other', body: btoa(Array.from(body, b => String.fromCharCode(b)).join('')), png });
    const head = new TextEncoder().encode(JSON.stringify({ url, status: result.status, statusText: '', headers: [['content-type', result.type || 'application/json']] }));
    const response = new Uint8Array(4 + head.length + result.body.length);
    new DataView(response.buffer).setUint32(0, head.length);
    response.set(head, 4);
    response.set(result.body, 4 + head.length);
    return response;
  };
}

// fixture-start
let photo = null, png = [], revoked = false;
async function request({ who, path, method, body, png: pixels, cmd }) {
  if (cmd === 'revoke') { revoked = true; return; }
  const json = data => ({ status: 200, body: [...Buffer.from(JSON.stringify(data))] });
  const node = who === 'other' ? { alias: '示例-A', node_id: 'n_sweep_x', avatar_url: null }
    : { alias: '示例-A', node_id: 'n_sweep_a', avatar_url: photo };
  const network = who === 'other' ? 'net-other' : 'net-sweep';
  if (path.startsWith('/api/auth/me')) return json({ user: { user_id: 'tester', username: 'tester' },
    networks: [{ network_id: network, member_role: who === 'owner' ? 'owner' : 'viewer' }] });
  if (path.split('?')[0] === '/api/nodes') return json({ nodes: revoked && who === 'viewer' ? [] : [node] });
  if (method === 'GET' && path.split('?')[0] === photo) return { status: 200, body: png, type: 'image/png' };
  assert.equal(who, 'owner');
  if (method === 'POST') {
    photo = '/api/nodes/n_sweep_a/avatar/' + 'a'.repeat(32) + '.png';
    png = pixels;
  } else photo = JSON.parse(Buffer.from(body, 'base64').toString()).avatar_url;
  return json({ ...node, ok: true, avatar_url: photo });
}
function finish() {}
// fixture-end
let browser;
const errors = [];
async function setup(who, mobile) {
  browser = await chromium.launch({ executablePath: findChromium() });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    ...(mobile ? { userAgent: ANDROID_UA, hasTouch: true, isMobile: true } : {}) });
  page.setDefaultTimeout(12000);
  await page.route('**/*', route => route.request().url().startsWith(web.url) ? route.continue() : route.abort());
  page.on('pageerror', e => errors.push(e.message.slice(0, 80)));
  await page.exposeFunction('avatarFixture', m => request({ ...m, who: m.other ? 'other' : who }));
  await page.addInitScript({ content: 'localStorage.setItem("theme_mode_v1", "' + (mobile ? 'dark' : 'light') + '");(' + initScript.toString() + ')(' + JSON.stringify({ theme: mobile ? 'dark' : 'light' }) + ');(' + transport.toString() + ')();' });
  await page.goto(web.url);
  await page.waitForFunction(() => !!window.__anetLayoutSweep);
  const visit = (name, alias = '示例-A') => page.evaluate(screen => window.__anetLayoutSweep.setScreen(screen), { name, alias });
  await visit('nodeDetail');
  const id = key => page.getByTestId(key);
  const shot = async name => {
    if (out) { await page.waitForTimeout(250); await page.screenshot({ path: out + '/' + name + '.png' }); }
  };
  const decoded = () => page.waitForFunction(() => [...document.querySelectorAll('[data-testid="node-avatar-photo"] img')].some(img => img.complete && img.naturalWidth > 0));
  const pick = async () => {
    const choosing = page.waitForEvent('filechooser');
    await id('node-avatar-upload').click();
    await (await choosing).element().setInputFiles(file);
    await id('node-avatar-preview-file').waitFor();
  };
  const camera = id('node-avatar-camera');
  const save = id('node-avatar-save');
  const dialog = id('node-avatar-dialog');
  await id('node-header-alias').waitFor();
  return { page, id, visit, shot, pick, decoded, camera, save, dialog };
}

try {
  const { page, id, visit, shot, pick, decoded, camera, save, dialog } = await setup('owner', false);
  await camera.hover();
  await camera.getByText('更换头像', { exact: true }).waitFor();
  await shot('desktop-entry');
  await camera.press('Enter');
  await dialog.waitFor();
  await pick();
  await shot('desktop-preview');
  await id('node-avatar-cancel').click();
  assert.equal(await page.evaluate(() => window.calls.some(x => x.method !== 'GET')), false);
  await id('node-avatar-overview').click();
  await id('node-avatar-pick-3').click();
  await save.click();
  await dialog.waitFor({ state: 'detached' });
  await camera.click();
  const ring = index => id('node-avatar-pick-' + index).evaluate(el => getComputedStyle(el).borderColor);
  assert.notEqual(await ring(3), await ring(4));
  await pick();
  await page.evaluate(() => { window.rejectUpload = true; });
  await save.click();
  await id('avatar-save-error').waitFor();
  await shot('desktop-legacy');
  await page.evaluate(() => { window.rejectUpload = false; });
  await save.click();
  await dialog.waitFor({ state: 'detached' });
  await decoded();
  const upload = await page.evaluate(() => window.upload);
  assert.equal(upload.type, 'image/png');
  assert.deepEqual(upload.fields, ['file']);
  assert.ok(upload.edge > 0 && upload.edge <= 512);
  await shot('desktop-saved');
  console.log('PASS desktop file, cancel, preset, old Hub, retry and decoded image');
  await id('node-detail-avatar-chat').click();
  await id('chat-header').waitFor();
  await decoded();
  await visit('nodeInfo');
  await id('node-header-alias').waitFor();
  assert.equal(await camera.count(), 0);
  const calls = await page.evaluate(() => window.calls);
  assert.ok(calls.every(c => c.authorized));
  assert.ok(calls.filter(c => c.method !== 'GET').every(c => /^\/api\/nodes\/n_sweep_a\/avatar(\/upload)?\?network_id=net-sweep$/.test(c.path)));
  console.log('PASS chat, read-only and scoped writes');
  await visit('agents');
  await decoded();
  const displayed = await page.getByTestId('node-avatar-photo').first().locator('img').getAttribute('src');
  await id('desktop-rail-account').click();
  await id('account-switch-row-other').click();
  await page.waitForFunction(() => window.calls.some(c => c.path.includes('/api/nodes?') && c.path.includes('network_id=net-other')));
  await page.waitForFunction(uri => window.released.includes(uri), displayed);
  assert.equal(await id('node-avatar-photo').count(), 0);
  console.log('PASS same alias in another network, old object URL released');
  await browser.close();

  const viewer = await setup('viewer', true);
  await viewer.decoded();
  await viewer.id('avatar-no-node-note').waitFor();
  assert.equal(await viewer.camera.count(), 0);
  await viewer.shot('phone-read');
  await request({ cmd: 'revoke' });
  await viewer.page.waitForFunction(() => !document.querySelector('[data-testid="node-avatar-photo"]'), null, { timeout: 36000 });
  await viewer.shot('phone-revoked');
  console.log('PASS second account read and revocation');
  await browser.close();

  const phone = await setup('owner', true);
  await phone.camera.waitFor();
  await phone.shot('phone-entry');
  await phone.camera.tap();
  await phone.dialog.waitFor();
  await phone.shot('phone-dialog');
  await phone.page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'anet.language.v1', newValue: 'en' })));
  await phone.page.getByText('Change agent avatar', { exact: true }).waitFor();
  await phone.shot('phone-english');
  await phone.id('node-avatar-reset').tap();
  await phone.save.tap();
  await phone.dialog.waitFor({ state: 'detached' });
  await phone.id('node-avatar-photo').first().waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  console.log('PASS mobile reset');
} finally {
  finish();
  await browser?.close();
  web.close();
}
