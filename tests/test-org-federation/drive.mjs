// RFC-044 directory in the organization navigation. No external Hub is used.
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });

function fixture(mode) {
  const net = 'net-sweep';
  const local = { node_id: 'local', alias: 'worker', department_id: null, lifecycle_state: 'active', updated_at: new Date().toISOString() };
  const admin = mode !== 'member';
  const nodes = [{ alias: 'worker', status: 'online' }, { alias: 'runner', status: 'working' }];
  const peers = [
    { peer_name: 'alpha', base_url: 'https://private.invalid', nodes },
    { peer_name: 'beta', nodes: [{ alias: 'worker', status: 'offline' }] },
    { peer_name: 'empty', nodes: [] },
    { peer_name: 'removed', status: 'revoked', nodes },
  ];
  window.check = { active: false, reads: 0, unexpected: false };
  if (mode === 'node') {
    const bridge = window.__TAURI_INTERNALS__;
    const invoke = bridge.invoke;
    bridge.invoke = async (cmd, args) => {
      const result = await invoke(cmd, args);
      if (cmd !== 'load_active_desktop_profile') return result;
      return JSON.stringify({ ...JSON.parse(result), token: 'ntok_test' });
    };
  }
  window.__routeOverride = (u, body, method) => {
    const p = u.pathname;
    if (p === '/api/auth/me') return { ok: true, user: { user_id: 'me', username: 'tester', role: 'user' },
      current_network: net, networks: [{ network_id: net, network_name: 'Local', member_role: admin ? 'owner' : 'member' }] };
    if (p === '/api/nodes') return { ok: true, nodes: [local] };
    if (p === '/api/requirements/people/directory') return { ok: true, people: [{ user_id: 'me', username: 'tester', agents: [local] }],
      agents_without_owner: [], has_more: false, agent_department_supported: true };
    if (p === '/api/networks/' + net + '/departments') return { ok: true, departments: [{ id: 'dev', name: 'Dev', parent_id: null }], members: [] };
    if (p === '/health') return { ok: true, capabilities: window.check.active && mode !== 'old' ? ['federation_directory', 'federation_human_chat'] : [] };
    if (!window.check.active || !p.startsWith('/api/federation/')) return;
    if (p !== '/api/federation/directory' || method !== 'GET' || body || u.searchParams.get('network_id') !== net ||
        [...u.searchParams.keys()].some(k => !['network_id', 'refresh'].includes(k))) window.check.unexpected = true;
    window.check.reads++;
    if (mode === 'disabled') return null;
    if (mode === 'empty') return { ok: true, enabled: true, peers: [peers[2]] };
    if (mode === 'retry' && window.check.reads === 1) return { __status: 500, error: 'private-error-detail' };
    return { ok: true, enabled: true, peers };
  };
}

async function check(width, mode) {
  const phone = width < 800;
  const page = await browser.newPage({ viewport: { width, height: 850 }, locale: 'zh-CN' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(initScript, { theme: phone ? 'dark' : 'light' });
  await page.addInitScript(fixture, mode);
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  const id = s => page.getByTestId(s);
  const tab = phone ? id('mobile-tab-org') : page.getByRole('tab', { name: '组织', exact: true });
  await tab.waitFor();
  await page.evaluate(() => { window.check.active = true; });
  await tab.click();
  await id('agent-org-dept-dev').waitFor();
  await id('agent-org-dept-unassigned').waitFor();
  await id(phone ? 'agent-org-chart-open' : 'agent-org-nav-chart').waitFor();
  if (mode !== 'member') await id(phone ? 'agent-org-members-open' : 'agent-org-nav-members').waitFor();
  if (!phone) await id('agent-org-info-toggle').waitFor();

  if (['member', 'node', 'old', 'disabled', 'empty'].includes(mode)) {
    if (mode === 'disabled' || mode === 'empty') await page.waitForFunction(() => window.check.reads > 0);
    await page.waitForTimeout(200);
    assert.equal(await id('org-federation').count(), 0);
    assert.equal(await page.evaluate(() => window.check.reads), ['member', 'node', 'old'].includes(mode) ? 0 : 1);
  } else {
    if (mode === 'retry') {
      await id('org-federation-retry').waitFor();
      assert.ok(!(await id('org-federation').innerText()).includes('private-error-detail'));
      await id('org-federation-retry').click();
    }
    const toggle = id('org-federation-toggle');
    const alpha = id('fed-dir-node-worker@alpha');
    const beta = id('fed-dir-node-worker@beta');
    await alpha.waitFor();
    const bounds = await toggle.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
    assert.equal(await id('org-federation-count').innerText(), '3');
    assert.match(await toggle.innerText(), /外部网络.*联邦节点/);
    assert.equal(await id('fed-dir-peer-empty').count(), 0);
    assert.equal(await id('fed-dir-peer-removed').count(), 0);
    assert.ok(!(await id('org-federation').innerText()).includes('private.invalid'));
    const color = name => id('fed-dir-status-' + name).evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(await color('worker@alpha'), await color('worker@beta'));
    assert.equal(await id('fed-dir-status-label-worker@alpha').innerText(), '在线');
    assert.equal(await id('fed-dir-status-label-runner@alpha').innerText(), '工作中');
    assert.equal(await id('fed-dir-status-label-worker@beta').innerText(), '离线');
    assert.match(await alpha.getAttribute('aria-label'), /在线/);
    assert.match(await beta.getAttribute('aria-label'), /离线/);
    assert.match(await id('fed-dir-node-runner@alpha').getAttribute('aria-label'), /工作中/);
    assert.equal(await id('fed-dir-peer-badge-worker@alpha').innerText(), '@alpha');
    await toggle.click();
    assert.equal(await alpha.count(), 0);
    await toggle.click();
    await id('fed-dir-header-alpha').click();
    assert.equal(await alpha.count(), 0);
    assert.ok(await beta.isVisible());
    await id('fed-dir-header-alpha').click();
    assert.equal(await page.evaluate(() => window.check.reads), mode === 'retry' ? 2 : 1);
    await beta.click();
    await id('chat-header-federation-badge').waitFor();
    assert.match(await id('chat-header-federation-badge').getAttribute('aria-label'), /beta/);
    assert.equal(await id('org-agent-detail').count(), 0);
  }
  assert.equal(await page.evaluate(() => window.check.unexpected), false);
  assert.deepEqual(errors, []);
  console.log('PASS', width, mode);
  await page.close();
}

try {
  await check(1280, 'normal');
  await check(390, 'normal');
  await check(860, 'retry');
  await check(320, 'member');
  await check(1280, 'node');
  await check(1280, 'old');
  await check(390, 'empty');
  await check(1280, 'disabled');
} finally {
  await browser.close();
  web.close?.();
}
