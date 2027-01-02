// Desktop and touch layouts. Only the Tauri bridge and Hub responses are simulated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANDROID_UA, findChromium, initScript, openStubWindow, serveExport, TEST_LOCALE } from '../test-layout-sweep/harness.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const web = await serveExport(process.env.WEB_DIR);
const png = readFileSync(new URL('../../assets/favicon.png', import.meta.url));

function accounts(bytes) {
  const bridge = window.__TAURI_INTERNALS__;
  const invoke = bridge.invoke;
  const profiles = ['first', 'second', 'other'].map((profileId, i) => ({
    profileId, username: i === 1 ? 'bob' : 'admin', networkId: 'net-sweep',
    serverUrl: i === 2 ? 'https://other.invalid' : 'https://first.invalid',
    createdAt: i, updatedAt: 10 - i,
  }));
  let active = profiles[0];
  let delivered = false;
  window.__routeOverride = (u, body, method) => {
    const id = active.username;
    if (u.pathname === '/api/auth/me/avatar' && method === 'PUT') {
      const { avatar_url } = JSON.parse(body);
      localStorage.setItem('fixture.avatar', avatar_url);
      return { ok: true, user_id: id, avatar_url };
    }
    if (u.pathname === '/api/auth/me') {
      const avatar_url = active.profileId === 'first'
        ? localStorage.getItem('fixture.avatar') || '/api/users/admin/avatar/v1.png'
        : active.profileId === 'other' ? 'https://image.invalid/missing.png' : null;
      return { ok: true, user: { user_id: id, username: id, avatar_url }, current_network: 'net-sweep',
        networks: [{ network_id: 'net-sweep', name: 'sweep' }] };
    }
  };
  bridge.invoke = async (cmd, args) => {
    if (cmd === 'list_desktop_profiles') return JSON.stringify({ active_profile_id: active.profileId, profiles });
    if (cmd === 'switch_desktop_profile') active = profiles.find(p => p.profileId === args.profileId);
    if (['load_active_desktop_profile', 'load_desktop_profile', 'switch_desktop_profile'].includes(cmd)) {
      return JSON.stringify({ ...active, token: 'fixture-' + active.profileId });
    }
    if (cmd === 'plugin:http|fetch' && args.clientConfig.url.endsWith('/api/users/admin/avatar/v1.png')) {
      const request = args.clientConfig;
      window.authorizedAvatar = request.url.startsWith(profiles[0].serverUrl + '/')
        && new Headers(request.headers).get('authorization') === 'Bearer fixture-first';
      delivered = false;
      return -11;
    }
    if (cmd === 'plugin:http|fetch_send' && args.rid === -11) return {
      rid: -12, url: profiles[0].serverUrl + '/api/users/admin/avatar/v1.png',
      status: 200, statusText: 'OK', headers: [['content-type', 'image/png']],
    };
    if (cmd === 'plugin:http|fetch_read_body' && args.rid === -12) {
      if (delivered) return [1];
      delivered = true;
      return [...bytes, 0];
    }
    return invoke(cmd, args);
  };
}

async function check(phone) {
  const browser = await chromium.launch({ executablePath: findChromium() });
  try {
    const context = await browser.newContext({ viewport: { width: phone ? 360 : 1200, height: 820 }, locale: TEST_LOCALE,
      ...(phone ? { isMobile: true, hasTouch: true, userAgent: ANDROID_UA } : {}) });
    await context.route('https://image.invalid/**', route => route.abort());
    const main = await context.newPage();
    const scripts = [[initScript, { theme: 'light' }], [accounts, [...png]]];
    for (const [fn, arg] of scripts) await main.addInitScript(fn, arg);
    main.setDefaultTimeout(8000);
    await main.goto(web.url + '?safeAreaSim=24,0,0,0');
    const button = main.getByTestId(phone ? 'mobile-account-switcher-btn' : 'desktop-rail-account');
    const avatar = button.getByTestId('current-account-avatar');
    const img = avatar.locator('img');
    const loaded = async () => {
      await img.waitFor({ state: 'attached' });
      await img.evaluate(el => el.decode());
      return img.getAttribute('src');
    };
    const change = async profile => {
      await button.click();
      await main.getByTestId('account-switch-row-' + profile).click();
      await main.getByTestId('account-switch-list').waitFor({ state: 'hidden' });
    };
    assert.match(await loaded(), /^blob:/);
    assert.equal(await main.evaluate(() => window.authorizedAvatar), true);
    const rect = await avatar.boundingBox();
    assert.ok(rect.width === rect.height && rect.width >= 24 && rect.y >= (phone ? 24 : 0));
    assert.ok(await avatar.evaluate(el => {
      const box = el.getBoundingClientRect(), style = getComputedStyle(el);
      return style.overflow === 'hidden' && parseFloat(style.borderRadius) >= box.width / 2
        && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }));
    await button.click({ trial: true });
    if (!phone) {
      await main.getByRole('tab', { name: '设置', exact: true }).click();
      const settings = await openStubWindow(main, 'settings', scripts);
      settings.setDefaultTimeout(8000);
      await settings.getByTestId('user-avatar-row').click();
      await settings.getByTestId('user-avatar-pick-3').click();
      await settings.getByTestId('user-avatar-message').waitFor();
      await main.waitForFunction(() => document.querySelector('[data-testid="current-account-avatar"] img')?.src.includes('/assets/'));
      await settings.close();
    }
    await change('second');
    await avatar.getByText('B', { exact: true }).waitFor();
    assert.match(await loaded(), /\/assets\//);
    const broken = main.waitForRequest('https://image.invalid/**');
    await change('other');
    await avatar.getByText('A', { exact: true }).waitFor();
    await broken;
    await img.waitFor({ state: 'detached' });
    await change('first');
    assert.match(await loaded(), phone ? /^blob:/ : /\/assets\//);
    console.log('PASS', phone ? 'phone' : 'desktop + standalone settings', rect);
  } finally { await browser.close(); }
}

try { await check(false); await check(true); } finally { web.close(); }
