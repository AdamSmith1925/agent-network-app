// WEB_DIR=<Expo web export> [OUT=<screenshots directory>] node tests/test-node-info-back/drive.mjs
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  page.setDefaultTimeout(8000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await page.waitForFunction(() => !!window.__anetLayoutSweep);
  const id = name => page.getByTestId(name);
  const visit = (name, alias) => page.evaluate(screen => window.__anetLayoutSweep.setScreen(screen), { name, alias });
  const drawer = id('chat-info-drawer');
  const back = id('pane-back');
  const alias = id('node-header-alias');
  const profile = id('chat-info-row-node');
  const shot = async name => {
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + name + '.png' });
  };

  for (const [width, agent] of [[1440, '示例-A'], [960, '示例-B']]) {
    await page.setViewportSize({ width, height: 900 });
    await visit('chat', agent);
    await id('chat-header').getByText(agent, { exact: true }).first().waitFor();
    await id('chat-header-identity').click();
    await profile.click();
    await alias.waitFor();
    assert.equal(await alias.innerText(), agent);
    assert.equal(await drawer.count(), 0);
    assert.equal(await back.count(), 1, 'one Back button in node info');
    const button = await back.boundingBox();
    const label = await alias.boundingBox();
    assert.ok(button.x + button.width <= label.x);
    await shot('detail-' + width);
    await back.click();
    await drawer.waitFor();
    assert.ok((await profile.innerText()).includes(agent));
    await shot('drawer-' + width);
    if (width === 1440) {
      await id('chat-info-row-section-model').click();
      await alias.waitFor();
      await back.click();
      await drawer.waitFor();
    }
    await id('chat-info-backdrop').click({ position: { x: 15, y: 80 } });
    await drawer.waitFor({ state: 'detached' });
    await id('chat-header').getByText(agent, { exact: true }).first().waitFor();
    console.log('PASS one step back to chat info', width);
  }

  await visit('nodeInfo', '示例-A');
  await alias.waitFor();
  await back.click();
  await id('chat-header').getByText('示例-A', { exact: true }).first().waitFor();
  assert.equal(await drawer.count(), 0, 'direct entry returns to chat');
  await visit('nodeDetail', '示例-A');
  await alias.waitFor();
  assert.equal(await back.count(), 0, 'sidebar-selected desktop detail has no phone back button');

  await page.setViewportSize({ width: 390, height: 844 });
  await id('desktop-rail').waitFor({ state: 'detached' });
  await visit('nodeInfo', '示例-A');
  await alias.waitFor();
  assert.equal(await back.count(), 1);
  await back.click();
  await id('chat-header').waitFor();
  assert.equal(await id('chat-info-panel').count(), 0);
  console.log('PASS direct entry, desktop sidebar and phone');
} finally {
  await browser.close();
  web.close();
}
