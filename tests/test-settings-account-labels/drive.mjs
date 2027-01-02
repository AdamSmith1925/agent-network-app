// Two same-origin desktop windows and a touch layout. All profiles are stub metadata.
import assert from 'node:assert/strict';
import { ANDROID_UA, findChromium, initScript, openStubWindow, serveExport } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);

function profilesStub() {
  const bridge = window.__TAURI_INTERNALS__;
  const invoke = bridge.invoke;
  const profiles = ['office', 'lab', 'store'].map((profileId, i) => ({
    profileId, username: 'admin', displayName: 'Original', networkId: 'net-sweep',
    serverUrl: i < 2 ? 'https://hub-alpha.invalid:9300' : 'https://hub-beta.invalid:9300',
    createdAt: i, updatedAt: 4 - i,
  }));
  window.actions = [];
  bridge.invoke = async (cmd, args) => {
    if (cmd === 'list_desktop_profiles') return JSON.stringify({ active_profile_id: 'office', profiles });
    if (cmd === 'load_active_desktop_profile' || cmd === 'load_desktop_profile') {
      return JSON.stringify({ ...JSON.parse(await invoke('load_active_desktop_profile')), ...profiles[0] });
    }
    if (/^(update|switch|remove|save)_desktop_profile$/.test(cmd)) window.actions.push(cmd);
    return invoke(cmd, args);
  };
}

async function check(phone) {
  const browser = await chromium.launch({ executablePath: findChromium() });
  const viewport = { width: phone ? 360 : 1100, height: 800 };
  try {
    const context = await browser.newContext({ viewport, locale: phone ? 'en-US' : 'zh-CN',
      ...(phone ? { isMobile: true, hasTouch: true, userAgent: ANDROID_UA } : {}) });
    const main = await context.newPage();
    const scripts = [
      [initScript, { theme: 'light' }], [profilesStub],
    ];
    for (const [fn, arg] of scripts) await main.addInitScript(fn, arg);
    main.setDefaultTimeout(8000);
    await main.goto(web.url + '?safeAreaSim=0,0,0,0');
    let win = main;
    if (phone) {
      await main.getByTestId('mobile-tab-settings').click();
      await main.getByTestId('settings-row-account').click();
    } else {
      await main.getByRole('tab', { name: '设置', exact: true }).click();
      win = await openStubWindow(main, 'settings', scripts);
      assert.ok(win);
      win.setDefaultTimeout(8000);
      await main.getByTestId('desktop-rail-account').click();
      await main.getByTestId('account-switch-edit-nick-office').click();
      await main.getByTestId('account-switch-nick-input').fill('ANet');
      await main.getByTestId('account-switch-nick-save').click();
      await win.getByTestId('settings-profile-office-label').filter({ hasText: 'ANet' }).waitFor();
    }
    const id = key => win.getByTestId(key);
    const edit = async profile => {
      await id('settings-profile-' + profile + '-more').click();
      await id('settings-nickname-' + profile).or(id('account-sheet-nickname')).click();
    };
    const save = async () => {
      await id('settings-label-save').click();
      await id('settings-label-dialog').waitFor({ state: 'detached' });
    };
    await edit('office');
    await id('settings-label-account').fill('TM');
    await save();
    assert.equal(await id('settings-profile-office-label').innerText(), 'TM');
    if (!phone) await main.getByTestId('account-switch-label-office').filter({ hasText: 'TM' }).waitFor();
    await edit('lab');
    await id('settings-label-account').fill('Test lab');
    await save();
    assert.equal(await id('settings-profile-lab-label').innerText(), 'Test lab');
    await id('hub-label-edit-lab').click();
    assert.equal(await id('settings-label-account').count(), 0);
    await id('settings-label-hub').fill('ANet 研发军团');
    await save();
    assert.match(await id('settings-account-current').innerText(), /ANet 研发军团/);
    const group = key => win.locator('[data-testid^="settings-account-hub-"]').filter({ has: id('hub-label-edit-' + key) });
    assert.match(await group('lab').innerText(), /ANet 研发军团/);
    assert.match(await group('lab').innerText(), /\*+.*:9300/);
    assert.doesNotMatch(await group('store').innerText(), /ANet 研发军团/);
    assert.doesNotMatch(await group('lab').innerHTML(), /hub-alpha/);
    assert.ok(await id('settings-profile-lab').isVisible());
    if (!phone) {
      await win.reload();
      await group('lab').getByText('ANet 研发军团', { exact: true }).waitFor();
      assert.equal(await id('settings-profile-office-label').innerText(), 'TM');
    }
    await id('hub-label-edit-lab').click();
    await id('settings-label-hub').fill('');
    await save();
    assert.doesNotMatch(await group('lab').innerText(), /ANet 研发军团/);
    await edit('lab');
    await id('settings-label-account').fill('');
    await save();
    assert.equal(await id('settings-profile-lab-label').innerText(), 'Original');
    if (!phone) await main.getByTestId('account-switch-label-lab').filter({ hasText: 'admin' }).waitFor();
    assert.deepEqual(await win.evaluate(() => window.actions), []);
    console.log('PASS', phone ? 'phone' : 'desktop cross-window');
  } finally {
    await browser.close();
  }
}
try {
  await check(false);
  await check(true);
} finally { web.close?.(); }
