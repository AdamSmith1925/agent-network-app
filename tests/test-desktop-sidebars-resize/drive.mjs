// WEB_DIR=<Expo web export> [OUT=<screenshots>] node tests/test-desktop-sidebars-resize/drive.mjs
// Verifies desktop resizable sidebars on Agent, Activity (messages), Server, Scheduled, and Org pages,
// confirms Studio has no second sidebar resize handle, and checks persistence, bounds, Esc, keyboard, reset, and phone layout.
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ headless: true, executablePath: findChromium(), args: ['--no-sandbox'] });

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, locale: 'zh-CN' });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    const NET = 'net-sweep';
    const departments = [
      { id: 'd_a', name: '研发', parent_id: null, leader_user_id: null, sort: 0 },
      { id: 'd_b', name: '前端', parent_id: 'd_a', leader_user_id: null, sort: 0 },
    ];
    window.__routeOverride = (u) => {
      const p = u.pathname;
      if (p === '/api/auth/me') {
        return {
          ok: true,
          user: { user_id: 'u_me', username: 'tester', role: 'admin' },
          current_network: NET,
          networks: [{ network_id: NET, network_name: '测试网络', member_role: 'owner' }],
        };
      }
      if (p === '/api/dm/threads') return { ok: true, threads: [] };
      if (p === `/api/networks/${NET}/departments`) {
        return {
          ok: true,
          departments: departments.map(d => ({ ...d, viewer_can: { manage: true, create_child: true }, member_count: 1 })),
          members: [],
        };
      }
      if (p === `/api/networks/${NET}/humans`) return { ok: true, humans: [{ user_id: 'u_me', username: 'tester' }] };
      if (p === '/api/requirements/people/directory') {
        return {
          ok: true,
          people: [],
          agents_without_owner: [{ node_id: 'n_sweep_a', alias: '示例-A' }],
          has_more: false,
          next_offset: null,
          agent_department_supported: true,
        };
      }
      if (p === '/api/requirements/people') return { ok: true, people: [] };
      if (p.endsWith('/org-goals')) {
        return {
          ok: true,
          network_id: NET,
          departments: {},
          root: { scope_id: 'root', goal: '', has_doc: false, updated_at: null },
        };
      }
      return undefined;
    };
  });

  const byId = name => page.getByTestId(name);
  const widthOf = async name => {
    const box = await byId(name).boundingBox();
    assert.ok(box, `expected boundingBox for ${name}`);
    return Math.round(box.width);
  };
  const near = (actual, expected, label) => {
    assert.ok(Math.abs(actual - expected) <= 2, `${label}: expected ~${expected}, got ${actual}`);
  };
  const go = async screen => {
    await page.waitForFunction(() => !!window.__anetLayoutSweep);
    await page.evaluate(s => window.__anetLayoutSweep.setScreen(s), screen);
  };
  const dragHandle = async (testId, dx, release = true) => {
    const h = byId(testId);
    await h.waitFor({ state: 'visible' });
    const box = await h.boundingBox();
    assert.ok(box, `expected handle boundingBox for ${testId}`);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dx, cy, { steps: 6 });
    if (release) await page.mouse.up();
  };

  await page.goto(`${web.url}?safeAreaSim=0,0,0,0`);
  await byId('desktop-rail').waitFor();

  // 1. Agent tab
  await go({ name: 'agents' });
  await byId('agents-sidebar-resize').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 310, 'agents default width');
  await dragHandle('agents-sidebar-resize', -60);
  near(await widthOf('desktop-workspace-sidebar'), 250, 'agents resized width');

  // 2. Activity (messages) tab — independent width + Esc cancel
  await go({ name: 'messages' });
  await byId('messages-sidebar-resize').waitFor();
  await byId('messages-screen').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 310, 'messages default width');
  await dragHandle('messages-sidebar-resize', -80);
  near(await widthOf('desktop-workspace-sidebar'), 230, 'messages resized width');
  await dragHandle('messages-sidebar-resize', 100, false);
  near(await widthOf('desktop-workspace-sidebar'), 330, 'messages preview width');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  near(await widthOf('desktop-workspace-sidebar'), 230, 'messages restored after Escape');

  // Switching back to agents keeps agents width isolated
  await go({ name: 'agents' });
  await byId('agents-sidebar-resize').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 250, 'agents width isolated from messages');

  // 3. Server tab — drag, keyboard ArrowRight, double-click reset, then save custom width
  await go({ name: 'server' });
  await byId('server-sidebar-resize').waitFor();
  await byId('server-sidebar').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 310, 'server default width');
  await dragHandle('server-sidebar-resize', -90);
  near(await widthOf('desktop-workspace-sidebar'), 220, 'server resized width');
  await byId('server-sidebar-resize').focus();
  await page.keyboard.press('ArrowRight');
  near(await widthOf('desktop-workspace-sidebar'), 228, 'server ArrowRight +8');
  await byId('server-sidebar-resize').dblclick();
  near(await widthOf('desktop-workspace-sidebar'), 310, 'server reset on double-click');
  await dragHandle('server-sidebar-resize', -70);
  near(await widthOf('desktop-workspace-sidebar'), 240, 'server saved width');

  // 4. Scheduled tab — wide master-detail left list grows/shrinks and frees detail pane space
  await go({ name: 'scheduled' });
  await byId('scheduled-sidebar-resize').waitFor();
  await byId('schedule-master-list').waitFor();
  await byId('schedule-detail-pane').waitFor();
  const schedDefault = await widthOf('schedule-master-list');
  const detailDefault = await widthOf('schedule-detail-pane');
  await dragHandle('scheduled-sidebar-resize', -100);
  const schedResized = await widthOf('schedule-master-list');
  near(schedResized, schedDefault - 100, 'scheduled resized list width');
  near(await widthOf('schedule-detail-pane'), detailDefault + 100, 'scheduled detail pane expanded');

  // 5. Org tab — resizable navigation column
  await go({ name: 'org' });
  await byId('org-sidebar-resize').waitFor();
  await byId('agent-org-navigation').waitFor();
  near(await widthOf('agent-org-navigation'), 272, 'org default width');
  await dragHandle('org-sidebar-resize', 48);
  near(await widthOf('agent-org-navigation'), 320, 'org resized width');

  // 6. Reload persistence across all 5 tabs
  await page.reload();
  await byId('desktop-rail').waitFor();

  await go({ name: 'agents' });
  await byId('agents-sidebar-resize').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 250, 'agents persisted after reload');

  await go({ name: 'messages' });
  await byId('messages-sidebar-resize').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 230, 'messages persisted after reload');

  await go({ name: 'server' });
  await byId('server-sidebar-resize').waitFor();
  near(await widthOf('desktop-workspace-sidebar'), 240, 'server persisted after reload');

  await go({ name: 'scheduled' });
  await byId('scheduled-sidebar-resize').waitFor();
  near(await widthOf('schedule-master-list'), schedResized, 'scheduled persisted after reload');

  await go({ name: 'org' });
  await byId('org-sidebar-resize').waitFor();
  near(await widthOf('agent-org-navigation'), 320, 'org persisted after reload');
  await byId('org-sidebar-resize').dblclick();
  near(await widthOf('agent-org-navigation'), 272, 'org reset on double-click');

  // 7. Studio has no second sidebar resize handle
  await go({ name: 'studio' });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-testid$="-sidebar-resize"]').count(), 0, 'studio should have no sidebar resize handle');

  // 8. Phone viewport hides resize handles
  await go({ name: 'agents' });
  await page.setViewportSize({ width: 390, height: 840 });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-testid$="-sidebar-resize"]').count(), 0, 'phone viewport should have no sidebar resize handles');

  assert.equal(errors.length, 0, `unexpected page errors: ${errors.join('; ')}`);
  console.log('Desktop sidebars (agents, messages, server, scheduled, org) drag, isolation, reload persistence, Studio/phone guard passed');
} finally {
  await browser.close();
  web.close();
}
