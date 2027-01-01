// WEB_DIR=<Expo web export> [OUT=<screenshots>] node tests/test-task-sidebar-resize/drive.mjs
import assert from 'node:assert/strict';
import { findChromium, initScript, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const browser = await chromium.launch({ executablePath: findChromium() });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, locale: 'en-US' });
  page.setDefaultTimeout(10000);
  await page.addInitScript(initScript, { theme: 'light' });
  await page.addInitScript(() => {
    localStorage.setItem('anet.language.v1', 'en');
    const agent = { kind: 'node', id: 'n_sweep_a', name: 'Design team', networkId: 'net-sweep' };
    window.__routeOverride = ({ pathname }) => {
      if (pathname.endsWith('/org-goals')) return {
        ok: true, network_id: 'net-sweep', departments: {},
        root: { scope_id: 'root', goal: '', has_doc: false, updated_at: null },
      };
    };
    window.__tasksFixture = {
      requirements: ['Review app layout', 'Update release notes', 'Test keyboard navigation'].map((name, i) => ({
        id: 'task-' + i, name, column: ['pool', 'doing', 'done'][i], priority: 'normal', assignee: '',
        project_id: 'project', agent_owner: agent, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      })),
      people: [agent], projects: [{ id: 'project', name: 'Desktop', color: '#2563eb', archived: false }],
      capabilities: ['projects', 'tags', 'agent_owner'],
    };
  });
  const id = name => page.getByTestId(name);
  const handle = id('task-sidebar-resize');
  const open = async () => {
    await page.waitForFunction(() => !!window.__anetLayoutSweep);
    await page.evaluate(() => window.__anetLayoutSweep.setScreen({ name: 'tasks' }));
    await id('task-side-project-project').waitFor();
    await id('requirement-board').waitFor();
  };
  const size = async name => (await id(name).boundingBox()).width;
  const sidebar = () => size('desktop-workspace-sidebar');
  const drag = async dx => {
    const { x, y, width, height } = await handle.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + height / 2, { steps: 6 });
  };
  const shot = async name => {
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/${name}.png` });
  };
  await page.goto(web.url + '?safeAreaSim=0,0,0,0');
  await open();
  const rail = await size('desktop-rail');
  const main = await size('requirement-board');
  assert.equal(await sidebar(), 220);
  await shot('default');
  await drag(-60);
  assert.equal(await sidebar(), 160);
  assert.equal(await size('requirement-board'), main + 60);
  assert.equal(await size('desktop-rail'), rail);
  await page.mouse.up();
  await shot('narrow');
  await page.reload();
  await open();
  assert.equal(await sidebar(), 160);
  await drag(-120);
  await page.mouse.up();
  assert.equal(await sidebar(), 144);
  await id('task-side-project-project').click();
  assert.equal(await id('task-side-project-project').getAttribute('aria-selected'), 'true');
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await sidebar(), 152);
  await drag(200);
  await page.mouse.up();
  assert.equal(await sidebar(), 352);
  await page.setViewportSize({ width: 860, height: 840 });
  await page.waitForFunction(() => document.querySelector('[data-testid="task-sidebar-resize"]')?.getAttribute('aria-valuenow') === '236');
  assert.ok(await size('requirement-board') >= 560);
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.waitForFunction(() => document.querySelector('[data-testid="task-sidebar-resize"]')?.getAttribute('aria-valuenow') === '352');
  await drag(160);
  assert.equal(await sidebar(), 420);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await sidebar(), 352);
  await handle.dblclick();
  assert.equal(await id('task-side-project-project').getAttribute('aria-selected'), 'true');
  assert.equal(await sidebar(), 220);
  await page.setViewportSize({ width: 390, height: 840 });
  await handle.waitFor({ state: 'detached' });
  console.log('Task sidebar drag, bounds, keyboard, storage, reset and phone layout passed');
} finally {
  await browser.close();
  web.close();
}
