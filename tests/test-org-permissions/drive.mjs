// Organization → department → people. Exercise the real editor against a local Hub stub.
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });

function fixture(role) {
  const net = 'net-org', base = '/api/networks/' + net;
  const members = [
    { user_id: 'me', username: 'tester', role },
    { user_id: 'u1', username: 'alice', role: 'member', display_name: 'Alice' },
    { user_id: 'u2', username: 'ops', role: 'admin' },
    { user_id: 'u3', username: 'root', role: 'owner' },
  ];
  const node = { node_id: 'n', alias: 'helper', updated_at: new Date().toISOString(), lifecycle_state: 'active' };
  window.writes = [];
  window.reads = { members: 0, tree: 0 };
  window.__routeOverride = (u, body, method) => {
    const path = u.pathname;
    if (path === '/api/auth/me') return { ok: true, user: { user_id: 'me', username: 'tester', role: 'user' },
      current_network: net, networks: [{ network_id: net, network_name: 'Team', member_role: role }] };
    if (path === '/api/nodes') return { ok: true, nodes: [node] };
    if (path === '/api/requirements/people/directory') {
      window.reads.tree++;
      return { ok: true, people: [{ user_id: 'me', username: 'tester', agents: [node] }], agents_without_owner: [], has_more: false, agent_department_supported: true };
    }
    if (path === base + '/departments') return { ok: true, departments: [{ id: 'dev', name: 'Dev', parent_id: null, viewer_can: { manage: true } }],
      members: members.map(m => ({ user_id: m.user_id, department_id: role === 'admin' ? 'dev' : null })) };
    if (path === base + '/members') { window.reads.members++; return { ok: true, members }; }
    if (path === '/api/requirements/projects') return { ok: true, projects: [{ id: 'p', name: 'Test project' }] };
    if (path === base + '/agent-groups') return { ok: true, groups: [{ group_id: 'g', name: 'Engineering', node_ids: ['n'] }] };
    if (path.startsWith(base + '/members/') || path === '/api/users/u2/grants') {
      if (method === 'PUT') {
        const data = JSON.parse(body);
        window.writes.push([path, data]);
        if (path === base + '/members/u1') Object.assign(members[1], data);
        return { ok: true, user_id: path.endsWith('/u2/grants') ? 'u2' : 'u1', ...data };
      }
      if (path === '/api/users/u2/grants') return { ok: true, user_id: 'u2', grants: [] };
      if (window.old) return null;
      if (window.denied && path.endsWith('/agent-grants')) return { __status: 403, ok: false, error: 'permission_denied' };
      if (path.endsWith('/task-grants')) return { ok: true, task_access: 'all', project_grants: [] };
      if (path.endsWith('/agent-grants')) return { ok: true, agent_access: 'granted', grants: [],
        group_grants: [{ group_id: 'g', can_message: true }] };
    }
  };
}

async function check(width, role) {
  const phone = width < 800;
  const page = await browser.newPage({ viewport: { width, height: 850 }, locale: 'zh-CN' });
  page.setDefaultTimeout(8000);
  const byId = id => page.getByTestId(id);
  const open = byId('org-desk-permissions-alice');
  const close = byId(phone ? 'org-permissions-phone-close' : 'grants-cancel');
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(fixture, role);
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  if (phone) await byId('mobile-tab-org').click();
  else await page.getByRole('tab', { name: '组织', exact: true }).click();
  await byId(role === 'admin' ? 'agent-org-dept-dev' : 'agent-org-dept-all').click();
  await byId('agent-org-detail-card').waitFor();
  if (role === 'member') {
    assert.equal(await byId('agent-org-dept-tab-people').count(), 0);
    assert.equal(await open.count(), 0);
  } else {
    await byId('agent-org-dept-tab-people').click();
    await open.waitFor();
    for (const id of ['org-dept-people-open-accounts', 'org-desk-nickname-alice', 'org-desk-move-alice']) assert.ok(await byId(id).isVisible(), id);
    for (const name of ['tester', 'root']) assert.equal(await byId('org-desk-permissions-' + name).count(), 0);
    assert.equal(await byId('org-desk-permissions-ops').count(), role === 'owner' ? 1 : 0);
    if (role === 'admin') {
      for (const id of ['org-desk-lead-alice', 'org-desk-remove-alice']) {
        const box = await byId(id).boundingBox();
        assert.ok(box && box.x + box.width <= width, id);
      }
    }
    const before = await page.evaluate(() => window.reads);
    await open.click();
    await byId('task-access-mode-scoped').waitFor();
    if (phone) await byId('member-picked-agents').click();
    await byId('grants-group-by-groups').click();
    assert.equal(await byId('grant-agroup-Engineering').getAttribute('aria-checked'), 'true');
    if (phone) await byId('member-pick-done').click();
    assert.equal(await byId('member-display-name-input').inputValue(), 'Alice');
    if (role === 'owner') {
      await byId('member-display-name-input').fill('Updated');
      await byId('task-access-mode-scoped').click();
      await byId('member-role-viewer').click();
    } else {
      assert.equal(await byId('member-role-viewer').count(), 0);
      await byId('grants-mode-all').click();
    }
    await byId('grants-confirm').click();
    await close.waitFor({ state: 'detached' });
    await page.waitForFunction(b => window.reads.members > b.members && window.reads.tree > b.tree, before);
    const writes = await page.evaluate(() => window.writes);
    const path = '/api/networks/net-org/members/u1';
    if (role === 'owner') {
      assert.deepEqual(writes.map(w => w[0]), [path, path, path + '/task-grants', path + '/agent-grants']);
      assert.deepEqual(writes[0][1], { display_name: 'Updated' });
      assert.deepEqual(writes[1][1], { role: 'viewer' });
      assert.equal(writes[2][1].task_access, 'scoped');
      assert.deepEqual(writes[3][1].group_grants, [{ group_id: 'g', can_message: false }]);
      await byId('org-desk-member-alice').getByText('Updated', { exact: true }).waitFor();
      await byId('org-desk-permissions-ops').click();
      await byId('member-admin-scope-save').click();
      await byId('member-admin-scope-notice').waitFor();
      const scope = await page.evaluate(() => window.writes.at(-1));
      assert.equal(scope[0], '/api/users/u2/grants');
      writes.push(scope);
      await close.click();
    } else {
      assert.deepEqual(writes.map(w => w[0]), [path + '/agent-grants']);
    }
    if (role === 'admin') {
      await page.evaluate(() => { window.denied = true; });
      await open.click();
      await byId('member-permissions-warning').getByText(/没有权限/).first().waitFor();
      assert.equal(await byId('grants-mode-all').count(), 0);
      await close.click();
    }
    await page.evaluate(() => { window.old = true; });
    await open.click();
    await byId('member-permissions-warning').getByText(/升级 Hub/).first().waitFor();
    assert.equal(await byId('grants-mode-all').count(), 0);
    assert.equal(await byId('task-access-mode-all').count(), 0);
    await close.click();
    assert.deepEqual(await page.evaluate(() => window.writes), writes);
  }
  assert.deepEqual(errors, []);
  console.log('PASS', width, role);
  await page.close();
}

try {
  await check(1280, 'owner');
  await check(390, 'owner');
  await check(860, 'admin');
  await check(320, 'member');
} finally {
  await browser.close();
  web.close?.();
}
