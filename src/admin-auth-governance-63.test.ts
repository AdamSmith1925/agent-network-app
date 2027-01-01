// #63 (Hub #4768) — Unit tests for admin auth settings, OAuth binding payload hygiene,
// global account governance filters, self-disable guard, 409/503/404 handling & i18n/wiring guards.
import { readFileSync } from 'node:fs';
import { setLanguagePreference, t } from './i18n';
import './i18n-users';
import {
  buildAdminAuthSettingsPatch,
  canDisableAdminUser,
  classifyAdminAuthError,
  fetchAdminAuthSettings,
  fetchAdminUsers,
  filterAdminUsers,
  HubRequestError,
  normalizeAdminUserStatus,
  resetAdminUserPassword,
  revokeAdminUserSessions,
  saveAdminAuthSettings,
  updateAdminUserStatus,
  type AdminAuthSettingsDraft,
  type AdminUserRecord,
} from './user-admin-api';
import type { HubConfig } from './api';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

const baseDraft = (over: Partial<AdminAuthSettingsDraft> = {}): AdminAuthSettingsDraft => ({
  registration_mode: 'approval',
  github: { enabled: true, client_id: ' gh_id ', client_secret: '', clear_secret: false, callback_url: ' https://hub.example.com/cb/gh ' },
  feishu: { enabled: true, app_id: ' fs_id ', app_secret: '', clear_secret: false, callback_url: ' https://hub.example.com/cb/fs ', domain: 'feishu' },
  ...over,
});

// 1. Payload builder: preserve ciphertext when blank, send secret when provided, mutual exclusion on clear_secret
{
  const keepPatch = buildAdminAuthSettingsPatch(baseDraft());
  ck('blank secrets omit both secret and clear_secret to preserve existing ciphertext',
    keepPatch.registration_mode === 'approval'
    && keepPatch.github.client_id === 'gh_id'
    && keepPatch.github.callback_url === 'https://hub.example.com/cb/gh'
    && !('client_secret' in keepPatch.github)
    && !('clear_secret' in keepPatch.github)
    && !('app_secret' in keepPatch.feishu)
    && !('clear_secret' in keepPatch.feishu));

  const setPatch = buildAdminAuthSettingsPatch(baseDraft({
    github: { enabled: true, client_id: 'gh_id', client_secret: 'new-secret-1', clear_secret: false, callback_url: '' },
    feishu: { enabled: true, app_id: 'fs_id', app_secret: 'new-secret-2', clear_secret: false, callback_url: '', domain: 'lark' },
  }));
  ck('non-empty secrets send secret field and omit clear_secret, preserving lark domain',
    setPatch.github.client_secret === 'new-secret-1'
    && !('clear_secret' in setPatch.github)
    && setPatch.feishu.app_secret === 'new-secret-2'
    && !('clear_secret' in setPatch.feishu)
    && setPatch.feishu.domain === 'lark');

  const clearPatch = buildAdminAuthSettingsPatch(baseDraft({
    github: { enabled: false, client_id: 'gh_id', client_secret: 'stale-typed', clear_secret: true, callback_url: '' },
    feishu: { enabled: false, app_id: 'fs_id', app_secret: 'stale-typed', clear_secret: true, callback_url: '', domain: 'feishu' },
  }));
  ck('clear_secret=true enforces mutual exclusion and never sends client_secret or app_secret',
    clearPatch.github.clear_secret === true
    && !('client_secret' in clearPatch.github)
    && clearPatch.feishu.clear_secret === true
    && !('app_secret' in clearPatch.feishu));
}

// 2. Status filter + legacy Hub missing status default + search
{
  const users: AdminUserRecord[] = [
    { user_id: 'u1', username: 'root', display_name: 'Hub Admin', role: 'admin', status: 'active', active_sessions: 2 },
    { user_id: 'u2', username: 'alice', display_name: 'Alice', role: 'user', status: 'pending', identities: [{ provider: 'github' }], active_sessions: 0 },
    { user_id: 'u3', username: 'bob', display_name: 'Bob', role: 'user', status: 'disabled', identities: [{ provider: 'feishu' }], active_sessions: 0 },
    { user_id: 'u4', username: 'legacy_u', role: 'user' }, // old Hub omits status
  ];
  ck('normalizeAdminUserStatus defaults omitted status to active', normalizeAdminUserStatus(undefined) === 'active');
  ck('filterAdminUsers filters by all / pending / active / disabled and search query',
    filterAdminUsers(users, 'all', '').length === 4
    && filterAdminUsers(users, 'pending', '').map(u => u.username).join(',') === 'alice'
    && filterAdminUsers(users, 'active', '').map(u => u.username).join(',') === 'root,legacy_u'
    && filterAdminUsers(users, 'disabled', '').map(u => u.username).join(',') === 'bob'
    && filterAdminUsers(users, 'all', 'hub admin').map(u => u.username).join(',') === 'root');
}

// 3. Self-disable protection
ck('canDisableAdminUser blocks disabling self and allows other users',
  canDisableAdminUser({ user_id: 'u1' }, 'u1') === false
  && canDisableAdminUser({ user_id: 'u2' }, 'u1') === true);

// 4. Error classification (409 / 503 / 404 / 400 / 403)
ck('classifyAdminAuthError classifies 409, 503 vault_unavailable, 404/405 legacy, 400, 403 accurately',
  classifyAdminAuthError(new HubRequestError('vault_unavailable', 503)) === 'vault_unavailable'
  && classifyAdminAuthError(new HubRequestError('HTTP 503', 503)) === 'vault_unavailable'
  && classifyAdminAuthError(new HubRequestError('last_active_admin', 409)) === 'last_active_admin'
  && classifyAdminAuthError(new HubRequestError('cannot_disable_self', 409)) === 'cannot_disable_self'
  && classifyAdminAuthError(new HubRequestError('invalid_password', 400)) === 'invalid_password'
  && classifyAdminAuthError(new HubRequestError('invalid_github', 400)) === 'invalid_github'
  && classifyAdminAuthError(new HubRequestError('invalid_feishu', 400)) === 'invalid_feishu'
  && classifyAdminAuthError(new HubRequestError('Not Found', 404)) === 'unsupported'
  && classifyAdminAuthError(new HubRequestError('Method Not Allowed', 405)) === 'unsupported'
  && classifyAdminAuthError(new HubRequestError('admin_required', 403)) === 'forbidden');

// 5. Mocked HTTP tests for all 6 endpoints + old Hub 404 degradation
const origFetch = globalThis.fetch;
const calls: Array<{ url: string; method: string; body: unknown }> = [];
const cfg: HubConfig = { serverUrl: 'https://hub.example.com', token: 'utok_admin' };
try {
  // 5a. Old Hub 404 -> returns null smoothly
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: (init?.method ?? 'GET').toUpperCase(), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    return new Response(JSON.stringify({ ok: false, error: 'Not Found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  const legacySettings = await fetchAdminAuthSettings(cfg);
  const legacyUsers = await fetchAdminUsers(cfg);
  ck('old Hub 404 degrades fetchAdminAuthSettings and fetchAdminUsers cleanly to null',
    legacySettings === null && legacyUsers === null);

  // 5b. Live endpoints contract check
  calls.length = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    if (url.endsWith('/api/admin/auth-settings')) {
      return new Response(JSON.stringify({
        ok: true, registration_mode: 'approval',
        github: { enabled: false, client_id: '', callback_url: '', has_client_secret: false },
        feishu: { enabled: false, app_id: '', callback_url: '', domain: 'feishu', has_app_secret: false },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ ok: true, status: 'active', revoked: 2 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  await saveAdminAuthSettings(cfg, buildAdminAuthSettingsPatch(baseDraft()));
  await updateAdminUserStatus(cfg, 'u_2', 'active');
  await resetAdminUserPassword(cfg, 'u_2', 'NewPass123!');
  await revokeAdminUserSessions(cfg, 'u_2');
  ck('all admin governance API calls hit exact Hub PR1 paths and payloads',
    calls.length === 4
    && calls[0].method === 'PUT' && calls[0].url === 'https://hub.example.com/api/admin/auth-settings'
    && calls[1].method === 'POST' && calls[1].url === 'https://hub.example.com/api/admin/users/u_2/status'
    && JSON.stringify(calls[1].body) === JSON.stringify({ status: 'active' })
    && calls[2].method === 'POST' && calls[2].url === 'https://hub.example.com/api/admin/users/u_2/reset-password'
    && JSON.stringify(calls[2].body) === JSON.stringify({ new_password: 'NewPass123!' })
    && calls[3].method === 'POST' && calls[3].url === 'https://hub.example.com/api/admin/users/u_2/revoke-sessions'
    && JSON.stringify(calls[3].body) === JSON.stringify({}));
} finally {
  globalThis.fetch = origFetch;
}

// 6. Bilingual copy + source wiring contracts
setLanguagePreference('zh');
const zhVault = t('users.auth.err.vault_unavailable');
setLanguagePreference('en');
const enVault = t('users.auth.err.vault_unavailable');
setLanguagePreference('zh');
ck('503 vault_unavailable copy names ANET_HUB_SECRET_VAULT_KEY in both zh and en',
  zhVault.includes('ANET_HUB_SECRET_VAULT_KEY')
  && enVault.includes('ANET_HUB_SECRET_VAULT_KEY')
  && !/\p{Script=Han}/u.test(enVault));

const panelSrc = readFileSync('src/UserManagementPanel.tsx', 'utf8').replace(/\r\n?/g, '\n');
const sectionSrc = readFileSync('src/AdminAuthSettingsSection.tsx', 'utf8').replace(/\r\n?/g, '\n');
ck('UserManagementPanel gates AdminAuthSettingsSection to Hub admin and AdminAuthSettingsSection uses DialogFrame + ui-text',
  panelSrc.includes("me?.user?.role === 'admin'")
  && panelSrc.includes('<AdminAuthSettingsSection')
  && sectionSrc.includes('<DialogFrame')
  && sectionSrc.includes("from './ui-text'")
  && !sectionSrc.includes('<Modal'));

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exit(1);
