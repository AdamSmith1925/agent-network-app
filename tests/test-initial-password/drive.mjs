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
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(({ hub, password }) => {
    const bridge = window.__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    const session = { serverUrl: hub, profileId: 'local-workspace', username: 'local-admin',
      networkId: 'net-sweep', token: 'placeholder-token' };
    bridge.invoke = async (cmd, args) => {
      const created = sessionStorage.getItem('fixture-created') === 'yes';
      if (cmd === 'load_active_desktop_profile') return null;
      if (cmd === 'local_hub_status') return JSON.stringify({ state: created ? 'stopped' : 'not_provisioned' });
      if (cmd === 'start_local_hub') {
        sessionStorage.setItem('fixture-created', 'yes');
        return JSON.stringify({ state: 'running', endpoint: hub, session, ...(!created && { initialPassword: password }) });
      }
      if (cmd === 'local_daemon_scan') return JSON.stringify({ supported: false });
      return invoke(cmd, args);
    };
  }, { hub, password });

  await page.goto(web.url);
  const start = page.getByTestId('entry-local');
  const secret = page.getByTestId('initial-password-value');
  const shell = page.getByTestId('desktop-shell');
  await start.click();
  await secret.waitFor();
  assert.equal(await page.getByTestId('initial-password-hub').innerText(), hub);
  assert.equal(await secret.innerText(), password);
  await page.getByText('密码只显示一次，请妥善保存。', { exact: true }).waitFor();
  await page.getByRole('button', { name: '复制密码' }).click();
  await page.getByText('已复制', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), password);
  await page.getByRole('button', { name: '我已保存' }).click();
  await secret.waitFor({ state: 'detached' });
  await shell.waitFor();

  // Simulate a signed-out launch with the existing Hub database.
  await page.reload();
  await start.click();
  await shell.waitFor();
  assert.equal(await secret.count(), 0);
  assert.equal(await page.getByTestId('initial-password-title').count(), 0);
  console.log('PASS: local registration shows copyable credentials once, subsequent login opens the workspace');
} finally {
  await browser?.close();
  web.close();
}
