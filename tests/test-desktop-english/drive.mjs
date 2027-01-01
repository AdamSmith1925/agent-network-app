// WEB_DIR=<Expo web export> [OUT=<screenshots directory>] node tests/test-desktop-english/drive.mjs
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({
    viewport: { width: 1540, height: 820 }, locale: 'en-US',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  });
  page.setDefaultTimeout(10000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('anet.language.v1', 'en');
    window.__routeOverride = ({ pathname }) => {
      const root = { scope_id: 'root', goal: '组织大目标', has_doc: false, updated_at: null };
      if (pathname.endsWith('/org-goals')) return { ok: true, network_id: 'net-sweep', root, departments: {} };
      if (pathname.endsWith('/org-goals/root')) return { ok: true, network_id: 'net-sweep', ...root, doc: null, ancestors: [] };
      if (pathname === '/api/scheduled-tasks') return { ok: true, schedules: [] };
      if (pathname.includes('external-schedules')) return { ok: true, nodes: [] };
    };
  });
  const id = name => page.getByTestId(name);
  const switchLanguage = value => page.evaluate(newValue => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'anet.language.v1', newValue }));
  }, value);
  const shot = async name => {
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/${name}.png` });
  };

  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await id('desktop-rail-scheduled').click();
  await page.mouse.move(800, 550);
  await id('schedule-empty').getByText('No schedules yet').waitFor();
  await switchLanguage('zh');
  await id('schedule-empty').getByText('还没有定时任务').waitFor();
  await switchLanguage('en');
  await id('schedule-empty').getByText('New schedule').waitFor();
  await id('schedule-detail-pane').getByText('Select a schedule to view details').waitFor();
  assert.equal(await id('schedule-search-input').getAttribute('placeholder'), 'Search schedule name or task');
  assert.equal(await id('schedule-search-node').getAttribute('aria-label'), 'Filter by node');
  assert.doesNotMatch(await page.locator('body').innerText(), /\p{Script=Han}/u);
  await shot('schedules');
  await page.getByRole('tab', { name: 'Host schedules' }).click();
  await id('external-schedule-empty').getByText('No host schedules yet').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /\p{Script=Han}/u);

  await page.evaluate(() => window.__anetLayoutSweep.setScreen({ name: 'nodeDetail', alias: '示例-A' }));
  await id('node-section-rail-schedules').click();
  await id('node-section-title').filter({ hasText: 'Schedules' }).waitFor();
  assert.equal(await id('node-schedules-create').getAttribute('aria-label'), 'New schedule');

  await id('desktop-rail-studio').click();
  await page.mouse.move(800, 550);
  const goals = id('studio-org-goals');
  await goals.waitFor();
  await goals.getByText('Organization goals', { exact: true }).waitFor();
  assert.equal(await goals.getAttribute('aria-label'), 'Organization goals');
  await shot('studio');
  await switchLanguage('zh');
  await goals.getByText('组织大目标').waitFor();
  await switchLanguage('en');
  await goals.getByText('Organization goals').waitFor();
  await goals.click();
  await id('studio-org-goals-dialog').getByText('组织大目标', { exact: true }).waitFor();
  console.log('Desktop schedules and Studio language checks passed');
} finally {
  await browser.close();
  web.close();
}
