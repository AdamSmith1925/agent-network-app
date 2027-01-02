import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { initScript, serveExport, ANDROID_UA, findChromium } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const out = process.env.OUT;
if (out) mkdirSync(out, { recursive: true });

function fixture() {
  const date = new Date().toISOString();
  const names = ['登录页布局适配', '补充深色模式图标', '任务筛选回归测试', '整理客户端更新日志', '优化列表滚动', '搜索历史记录', '消息提醒设置', '优化文件预览'];
  const row = n => ({
    id: 'r' + n, seq: n, name: n === 24 ? '归档示例' : names[(n - 1) % names.length] + ' · ' + n,
    column: n % 3 === 0 ? 'doing' : n % 3 === 1 ? 'pool' : 'done', priority: 'normal', assignee: '',
    owner: { kind: 'user', id: 'u_tester' }, agent_owner: { kind: 'node', id: n % 2 ? 'design' : 'client' },
    description: '', checklist: [], project_id: n % 5 ? 'project' : null, participants: [], createdAt: date, updatedAt: date, archived: n === 24,
  });
  window.__routeOverride = u => {
    if (u.pathname.endsWith('/org-goals')) return { ok: true, network_id: 'net-sweep', departments: {} };
    if (u.pathname !== '/api/requirements' || u.searchParams.get('archived') !== 'true') return;
    if (window.archiveFault) return null;
    if (window.multiPage) {
      const rows = Array.from({ length: 52 }, (_, i) => ({ ...row(i + 100), archived: true, viewer_can: { edit: false } }));
      return u.searchParams.has('cursor') ? { requirements: rows.slice(49), has_more: false }
        : { requirements: rows.slice(0, 50), has_more: true, next_cursor: 'next page' };
    }
  };
  window.__tasksFixture = {
    requirements: Array.from({ length: 23 }, (_, i) => row(i + 1)), archived: [row(24)],
    capabilities: ['archived', 'agent_owner', 'projects', 'requirement_seq', 'description', 'search', 'paging'],
    projects: [{ id: 'project', name: '客户端优化', color: '#3478eb', sort: 1, archived: false }],
    people: [{ id: 'u_tester', kind: 'user', name: '测试成员', networkId: 'net-sweep' },
      ...['client', 'design', 'qa'].map((id, i) => ({ id, kind: 'node', networkId: 'net-sweep', name: ['客户端牛2号', '设计助手', '测试助手'][i] }))],
  };
}

async function check(mobile) {
  const browser = await chromium.launch({ executablePath: findChromium() });
  try {
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: mobile ? 390 : 1340, height: 860 },
      ...(mobile ? { userAgent: ANDROID_UA, hasTouch: true, isMobile: true } : {}) });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(initScript, { theme: 'light' });
    await page.addInitScript(fixture);
    const id = name => page.getByTestId(name).first();
    const choose = view => id('task-archive-' + view).click();
    const shot = async name => {
      if (out) await page.screenshot({ path: out + '/' + (mobile ? 'phone' : 'desktop') + '-' + name + '.png' });
    };
    const counts = async (all, active, archived, shown) => {
      await page.waitForFunction(([a, b, c, n]) => {
        const get = k => document.querySelector('[data-testid="task-archive-' + k + '"]')?.textContent?.trim();
        return ['all', 'active', 'archived'].every((v, i) => Number(get(v)?.match(/\d+$/)?.[0]) === [a, b, c][i])
          && document.querySelectorAll('[data-testid^="req-row-r"]').length === n;
      }, [all, active, archived, shown]);
      assert.equal(active + archived, all);
    };
    const start = async () => {
      await page.goto(web.url + '?safeAreaSim=0,0,0,0');
      await page.waitForFunction(() => !!window.__anetLayoutSweep);
      await page.evaluate(() => window.__anetLayoutSweep.setScreen({ name: 'tasks' }));
      await id('tasks-view-list').click();
    };
    await start();
    await counts(24, 23, 1, 23);
    assert.equal(await id('task-list-include').getAttribute('aria-checked'), 'false');
    await shot('default');
    await id('task-list-include').click();
    await counts(24, 23, 1, 24);
    assert.match(await id('task-list-distribution').innerText(), /进行中 7/);
    await id('task-archived-tag').waitFor();
    if (!mobile) {
      await id('task-side-node:client').click();
      await counts(12, 11, 1, 12);
      assert.match(await id('task-side-node:client').innerText(), /3 \/ 12/);
      await id('task-side-project-project').click();
      await counts(10, 9, 1, 10);
      await shot('filtered');
      await id('task-side-project-all').click();
      await id('task-side-node:design').click();
      await counts(12, 12, 0, 12);
      await id('task-summary-filter-0').click();
    }
    await choose('archived');
    await counts(24, 23, 1, 1);
    if (mobile) {
      await id('req-group-archived').waitFor();
      assert.equal(await id('req-group-doing').count(), 0);
    } else assert.match(await id('task-status-r24').innerText(), /已归档/);
    assert.match(await id('task-list-include').innerText(), /仅显示已归档/);
    await shot('archive');
    await id('task-list-include').click();
    await counts(24, 23, 1, 23);
    const open = async key => {
      if (mobile) await id('req-row-' + key).click();
      else {
        await id('req-row-' + key).hover();
        await id('req-row-open-' + key).click();
      }
    };
    await open('r1');
    await id('req-edit-name').waitFor();
    if (!await id('req-more').count()) await id('req-more-toggle').click();
    await id('req-archive').click();
    await counts(24, 22, 2, 22);
    await choose('archived');
    await counts(24, 22, 2, 2);
    await open('r1');
    await id('req-restore').click();
    await counts(24, 23, 1, 1);
    await choose('all');
    if (mobile) await id('task-search-open').click();
    await id('task-search-input').fill('归档示例');
    await counts(1, 0, 1, 1);
    await choose('active');
    await counts(1, 0, 1, 0);
    await id('task-search-input').fill('');
    await counts(24, 23, 1, 23);
    if (!mobile) {
      await id('tasks-view-board').click();
      const shortcut = id('task-side-archived');
      await shortcut.waitFor();
      assert.match(await shortcut.innerText(), /已归档/);
      if (out) await id('archive-undo').waitFor({ state: 'hidden', timeout: 15000 });
      await shot('shortcut');
      await id('task-side-project-project').click();
      await id('task-side-unassigned').click();
      assert.equal(await id('task-side-unassigned').getAttribute('aria-selected'), 'true');
      await shot('unassigned');
      await shortcut.click();
      await counts(20, 19, 1, 1);
      assert.equal(await id('task-archive-archived').getAttribute('aria-selected'), 'true');
      assert.equal(await id('task-side-project-project').getAttribute('aria-selected'), 'true');
      assert.equal(await id('task-side-all').getAttribute('aria-selected'), 'true');
      assert.equal(await shortcut.count(), 0);
      await id('req-row-r24').waitFor();
      await shot('shortcut-result');
      await choose('active');
      await id('task-side-project-all').click();
      await id('tasks-view-board').click();
      await page.evaluate(() => { window.archiveFault = true; });
      await id('tasks-view-list').click();
      await id('task-list-retry').waitFor();
      assert.match(await id('task-archive-archived').innerText(), /—/);
      // Keep polling from recovering the fixture before the user clicks Retry.
      await id('task-list-retry').evaluate(button => {
        button.addEventListener('click', () => {
          window.archiveFault = false;
          window.multiPage = true;
        }, { once: true, capture: true });
      });
      await id('task-list-retry').click();
      await counts(75, 23, 52, 23);
      await choose('archived');
      await id('task-page-next').click();
      await counts(75, 23, 52, 2);
      const key = (await page.locator('[data-testid^="req-row-r"]').first().getAttribute('data-testid')).slice(8);
      await open(key);
      await id('req-archived-banner').waitFor();
      assert.equal(await id('req-restore').count(), 0);
      assert.equal(await page.evaluate(() => window.__tasksPatches.length), 2);
    }
    assert.deepEqual(errors, []);
    console.log('PASS', mobile ? 'phone' : 'desktop');
  } finally { await browser.close(); }
}

try { await check(false); await check(true); } finally { web.close(); }
