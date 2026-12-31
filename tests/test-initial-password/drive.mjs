// WEB_DIR=<expo web export> [PLAYWRIGHT_MODULE=...] node tests/test-initial-password/drive.mjs
// Only the desktop bridge is simulated. Registration, confirmation and re-login use the app UI.
import assert from 'node:assert/strict';
import { serveExport, initScript, findChromium, TEST_LOCALE } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.env.WEB_DIR) throw new Error('need WEB_DIR (expo web export)');
const web = await serveExport(process.env.WEB_DIR);
const hub = 'http://127.0.0.1:19201';
const password = '11111111-2222-4333-8444-555555555555-66666666-7777-4888-9999-000000000000-A9!';
let browser;
try {
  browser = await chromium.launch({ executablePath: findChromium() });
  const page = await browser.newPage({
    locale: TEST_LOCALE, viewport: { width: 1200, height: 850 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  page.on('console', msg => {
    if (msg.text().includes(password)) errors.push('password logged');
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(web.url).origin
    ? route.continue() : route.abort());
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(({ hub, password }) => {
    const bridge = window.__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    const session = { serverUrl: hub, profileId: 'local-workspace', username: 'local-admin',
      networkId: 'net-sweep', token: 'placeholder-token' };
    bridge.invoke = async (cmd, args) => {
      const created = sessionStorage.getItem('fixture-created') === 'yes';
      if (cmd === 'load_active_desktop_profile') {
        return created && !sessionStorage.getItem('fixture-signed-out') ? JSON.stringify(session) : null;
      }
      if (cmd === 'local_hub_status') return JSON.stringify({ state: created ? 'stopped' : 'not_provisioned' });
      if (cmd === 'start_local_hub') {
        sessionStorage.setItem('fixture-created', 'yes');
        window.__testHubStarted = true;
        return JSON.stringify({ state: 'running', endpoint: hub, session, ...(!created && { initialPassword: password }) });
      }
      if (cmd === 'local_daemon_scan') return JSON.stringify({ supported: false });
      return invoke(cmd, args);
    };
  }, { hub, password });

  await page.goto(web.url);
  const start = page.getByTestId('entry-local');
  const dialog = page.getByTestId('initial-password');
  const secret = page.getByTestId('initial-password-value');
  const shell = page.getByTestId('desktop-shell');
  await start.click();
  await secret.waitFor();
  assert.equal(await page.getByTestId('initial-password-hub').innerText(), hub);
  await dialog.getByText('local-admin', { exact: true }).waitFor();
  assert.equal(await secret.innerText(), password);
  await dialog.getByText(/密码只显示一次，请妥善保存。|This password is shown only once/).waitFor();
  await dialog.getByText(/设置 → 本地 Hub|Settings → Local Hub/).waitFor();
  await dialog.getByRole('button', { name: /复制密码|Copy password/ }).click();
  const copied = dialog.getByRole('button', { name: /已复制|Copied/ });
  await copied.waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), password);

  await page.setViewportSize({ width: 340, height: 370 });
  assert.ok(await secret.evaluate(el => {
    const box = el.getBoundingClientRect();
    const body = document.querySelector('[data-testid="initial-password-body"]').getBoundingClientRect();
    return el.scrollWidth <= el.clientWidth + 1 && box.top >= body.top && box.bottom <= body.bottom + 1;
  }), 'full password is readable without scrolling a short window');
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
  await copied.click();
  await dialog.getByText(/复制失败，请手动选择并复制密码。|Copy failed/).waitFor();
  assert.equal(await copied.count(), 0);
  const done = dialog.getByRole('button', { name: /我已保存|I’ve saved it/ });
  assert.ok(await done.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await page.setViewportSize({ width: 1200, height: 850 });
  await done.click();
  await secret.waitFor({ state: 'detached' });
  await shell.waitFor();
  assert.ok(await page.evaluate(value => ![document.body.textContent, JSON.stringify(localStorage), JSON.stringify(sessionStorage)]
    .some(text => text.includes(value)), password), 'dismissal removes the password from the page and browser storage');

  await page.reload();
  await shell.waitFor();
  assert.ok(await page.evaluate(() => window.__testHubStarted), 'restored the local session');
  assert.equal(await dialog.count(), 0);

  // Simulate a signed-out launch with the existing Hub database.
  await page.evaluate(() => sessionStorage.setItem('fixture-signed-out', 'yes'));
  await page.reload();
  await start.click();
  await shell.waitFor();
  assert.equal(await secret.count(), 0);
  assert.equal(await page.getByTestId('initial-password-title').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: local registration, clipboard success/failure, narrow window, session restore and re-login');
} finally {
  await browser?.close();
  web.close();
}
