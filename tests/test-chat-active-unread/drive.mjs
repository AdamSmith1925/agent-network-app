// WEB_DIR=<Expo web export> node tests/test-chat-active-unread/drive.mjs
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 1320, height: 800 } });
  page.setDefaultTimeout(15000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    window.acks = [];
    window.mail = [];
    window.__routeOverride = (url, body) => {
      if (url.pathname === '/api/messages' && url.searchParams.get('scope') === 'user') {
        const count = window.mail.filter(m => !m.acked).length;
        return { ok: true, messages: window.mail, unread_by_agent: { '示例-A': count, '示例-B': 1 }, unread_total: count + 1 };
      }
      if (url.pathname === '/api/messages/ack') {
        const { agent } = JSON.parse(body);
        window.acks.push(agent);
        for (const m of window.mail) if (m.from_session === agent) m.acked = 1;
        return { ok: true, scope: 'agent', acked: 1 };
      }
    };
  });
  const badge = page.getByTestId('unread-badge-示例-A').first();
  const other = page.getByTestId('unread-badge-示例-B').first();
  const input = page.getByTestId('chat-pane').locator('textarea:visible').first();
  const deliver = async content => {
    await page.evaluate(content => {
      window.mail.unshift({ from_session: '示例-A', message_id: content, content, created_at: new Date().toISOString(), acked: 0 });
      // Refresh the sidebar independently of the open chat's next polling round.
      document.dispatchEvent(new Event('visibilitychange'));
    }, content);
    await badge.waitFor();
    const message = page.getByTestId('chat-pane').getByText(content, { exact: true }).first();
    await message.waitFor();
    return message;
  };
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await other.waitFor();
  await page.evaluate(() => window.__anetLayoutSweep.setScreen({ name: 'chat', alias: '示例-A' }));
  await page.waitForFunction(() => window.acks.length > 0);
  await page.evaluate(() => { window.acks = []; });
  await deliver('First arrival');
  await input.click();
  await badge.waitFor({ state: 'hidden', timeout: 3000 });
  await input.click();
  await other.waitFor();
  assert.deepEqual(await page.evaluate(() => window.acks), ['示例-A']);
  const message = await deliver('Second arrival');
  await message.click();
  await badge.waitFor({ state: 'hidden', timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => window.acks), ['示例-A', '示例-A']);
  await other.waitFor();
  console.log('Active chat input and message clicks clear only the visible agent');
} finally {
  await browser.close();
  web.close();
}
