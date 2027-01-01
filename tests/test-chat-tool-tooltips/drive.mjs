// WEB_DIR=<Expo web export> [OUT=<screenshots directory>] node tests/test-chat-tool-tooltips/drive.mjs
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  page.setDefaultTimeout(6000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await page.waitForFunction(() => !!window.__anetLayoutSweep);
  const visit = alias => page.evaluate(alias => window.__anetLayoutSweep.setScreen({ name: 'chat', alias }), alias);
  const tool = key => page.getByTestId('chat-tool-' + key);
  const tip = tool('tooltip');
  const shot = async name => {
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + name + '.png' });
  };
  const hover = async (key, text) => {
    const button = tool(key);
    // Use coordinates so the disabled button can still be tested.
    const target = await button.boundingBox();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
    await tip.waitFor();
    assert.equal(await tip.count(), 1);
    assert.equal(await tip.innerText(), text);
    assert.equal(await button.getAttribute('aria-label'), text);
    const b = await button.boundingBox();
    const t = await tip.boundingBox();
    assert.ok(t.x > 0 && t.x + t.width < b.x && Math.abs(t.y + t.height / 2 - b.y - b.height / 2) < 2);
    assert.ok(await tip.evaluate(el => getComputedStyle(el).pointerEvents === 'none' &&
      el.firstElementChild.scrollWidth <= el.firstElementChild.clientWidth));
  };
  await visit('示例-A');
  await tool('rail').waitFor();
  assert.equal(await tip.count(), 0);
  for (const [key, label] of Object.entries({ tasks: '任务', schedules: '定时任务', rules: '规则', skills: '技能', files: '文件', logs: '日志' })) {
    await hover(key, label);
    if (key === 'schedules') await shot('schedules');
  }
  assert.equal(await tool('panel').count(), 0);
  await page.mouse.move(500, 400);
  await tip.waitFor({ state: 'detached' });
  await tool('tasks').click();
  await tool('title').waitFor();
  await hover('tasks', '任务');
  await hover('skills', '技能');
  assert.equal(await tool('title').innerText(), '任务');
  await shot('open');
  await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'anet.language.v1', newValue: 'en' })));
  await tool('title').filter({ hasText: 'Tasks' }).waitFor();
  await hover('schedules', 'Schedules');
  await shot('english');
  await tool('tasks').click();
  await tool('panel').waitFor({ state: 'detached' });
  await page.mouse.move(500, 400);
  await tip.waitFor({ state: 'detached' });
  await tool('tasks').dispatchEvent('pointerover', { pointerType: 'touch' });
  assert.equal(await tip.count(), 0, 'touch must not leave a tooltip');
  await visit('offline-example');
  await page.getByTestId('chat-header').getByText('offline-example', { exact: true }).first().waitFor();
  await tool('logs').and(page.locator('[aria-disabled="true"]')).waitFor();
  await hover('logs', 'Logs');
  assert.equal(await tool('panel').count(), 0);
  console.log('PASS all labels, alignment, hover out, active and open panel, language and toggle');
} finally {
  await browser.close();
  web.close();
}
