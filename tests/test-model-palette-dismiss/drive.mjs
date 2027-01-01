// WEB_DIR=<Expo web export> node tests/test-model-palette-dismiss/drive.mjs
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
  page.setDefaultTimeout(8000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    const node = (alias, runtime, model, extra = {}) => ({
      alias, runtime, node_id: 'n_' + alias, network_id: 'net-sweep', model, model_effective: model,
      config_revision: 1, config_update_capable: true, status: 'idle', version: '2.5.0-preview.321', ...extra,
    });
    const nodes = [
      node('Google', 'antigravity-acp', 'gemini-4-neon-high', {
        agy_hot_model_capable: true, agy_models: ['gemini-4-neon-high', 'gemini-4-neon-medium', 'gemini-4-carbon-high'],
      }),
      node('GrokList', 'grok-build-acp', 'grok-3-fast', { grok_hot_model_capable: true, grok_models: ['grok-3-fast'] }),
      node('Grok', 'grok-build-acp', 'grok-3-fast'),
      node('OpenCode', 'opencode-cli', 'example/model', { opencode_generation: 'v2', lifecycle_daemon_node_id: 'daemon' }),
      node('GPT', 'codex-app-server', 'gpt-5.4', { codex_models: ['gpt-5.4'], codex_hot_config_capable: true }),
      node('Source', 'codex-app-server', 'gpt-5.4', {
        codex_models: ['gpt-5.4'], codex_hot_config_capable: true, codex_provider_switch_capable: true,
      }),
    ];
    window.writes = 0;
    window.__routeOverride = (url, body) => {
      if (url.pathname === '/api/status') return { ok: true, sessions: nodes };
      if (url.pathname === '/api/nodes') return { ok: true, nodes };
      const match = /^\/api\/nodes\/([^/]+)\/config$/.exec(url.pathname);
      if (match) return nodes.find(n => n.node_id === match[1]);
      if (url.pathname === '/mcp') {
        const { name } = JSON.parse(body).params;
        if (name === 'update_node_config') window.writes++;
        const reply = data => ({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(data) }] } });
        if (name === 'read_opencode_catalog') return reply({ ok: true, request_id: 'fixture' });
        if (name === 'get_opencode_catalog') return reply({ ok: true, status: 'ready', snapshot: {
          providers: [{ id: 'example', activation: 'enabled' }], models: [{ providerId: 'example', id: 'model' }],
        } });
      }
    };
  });
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await page.waitForFunction(() => !!window.__anetLayoutSweep);
  const id = name => page.getByTestId(name);
  const entry = id('composer-model-entry');
  const panel = id('composer-model-sheet');
  const switchTo = async alias => {
    await page.evaluate(alias => window.__anetLayoutSweep.setScreen({ name: 'chat', alias }), alias);
    await id('chat-header').getByText(alias, { exact: true }).first().waitFor();
    await entry.click();
  };
  const closed = () => panel.waitFor({ state: 'detached', timeout: 2000 });
  for (const [alias, field] of [
    ['Google', 'model-palette-agy-search'], ['Grok', 'model-palette-acp-input'],
    ['GrokList', 'model-palette-grok-search'], ['OpenCode', 'model-palette-search'], ['GPT', 'model-palette-codex-search'],
  ]) {
    await switchTo(alias);
    await id(field).click();
    if (alias === 'Google') {
      await id(field).fill('Neon');
      await id('model-palette-acp-suggest-gemini-4-neon-high').waitFor();
      await id('model-palette-agy-custom-toggle').click();
      await id('model-palette-acp-input').click();
    }
    if (alias === 'OpenCode') {
      await id('model-palette-more-toggle').click();
      await id('model-palette-opencode-provider').click();
      await id('opencode-v2-provider-modal-close').click();
      await id('opencode-v2-provider-modal').waitFor({ state: 'detached' });
    }
    assert.ok(await panel.isVisible());
    const box = await panel.boundingBox();
    await page.mouse.click(box.x + box.width + 16, box.y + 30);
    await closed();
    await entry.click();
    await id('model-palette-close').click();
    await closed();
    await entry.click();
    await panel.waitFor();
    await entry.click();
    await closed();
    console.log(alias, 'outside, close and trigger passed');
  }
  await switchTo('Google');
  await id('model-palette-agy-search').waitFor();
  await id('composer-desktop-emoji').click();
  await closed();
  assert.equal(await id('composer-emoji-picker').count(), 0, 'dismissal must not activate the button behind it');
  await entry.click();
  await id('model-palette-agy-search').click();
  await page.keyboard.press('Escape');
  await closed();

  await switchTo('Source');
  await id('codex-source-picker').waitFor();
  await page.mouse.click(20, 20);
  await id('codex-source-picker').waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 844 });
  await id('desktop-rail').waitFor({ state: 'detached' });
  await switchTo('Google');
  await id('model-palette-agy-search').click();
  await id('model-palette-backdrop').click({ position: { x: 30, y: 30 } });
  await closed();
  assert.equal(await page.evaluate(() => window.writes), 0);
  console.log('No click-through, Escape, Codex source picker and mobile backdrop passed');
} finally {
  await browser.close();
  web.close();
}
