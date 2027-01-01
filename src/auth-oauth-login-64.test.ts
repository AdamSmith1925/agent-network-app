// #64 (Hub PR2 #4771) — Unit tests for LoginScreen OAuth discovery, registration_mode tri-state,
// pending_approval/account_disabled notices, auth_code exchange, immediate URL stripping & i18n.
import { readFileSync } from 'node:fs';
import { setLanguagePreference, t } from './i18n';
import './i18n-auth-oauth';
import {
  buildOAuthStartUrl,
  classifyAccountAuthError,
  consumeAuthCodeFromWindowLocation,
  exchangeAuthCode,
  fetchAuthProviders,
  isPendingApprovalResponse,
  parseAuthProvidersResponse,
  type WindowLike,
} from './auth-providers-api';

let pass = 0;
let total = 0;
const ck = (name: string, ok: boolean) => {
  total++;
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
};

// 1. Capability discovery: all-off / GitHub / Feishu / Lark / old Hub 404
{
  const allOff = parseAuthProvidersResponse(200, {
    ok: true, registration_mode: 'closed',
    github: { enabled: false, authorize_path: '/api/auth/github/start' },
    feishu: { enabled: false, authorize_path: '/api/auth/feishu/start', domain: 'feishu' },
  });
  ck('providers all-off + closed registration parsed accurately',
    allOff.registration_mode === 'closed' && !allOff.github.enabled && !allOff.feishu.enabled);

  const ghOnly = parseAuthProvidersResponse(200, {
    ok: true, registration_mode: 'open',
    github: { enabled: true, authorize_path: '/api/auth/github/start' },
    feishu: { enabled: false, authorize_path: '/api/auth/feishu/start', domain: 'feishu' },
  });
  ck('providers GitHub enabled + open registration parsed accurately',
    ghOnly.registration_mode === 'open' && ghOnly.github.enabled && !ghOnly.feishu.enabled);

  const feishuCn = parseAuthProvidersResponse(200, {
    ok: true, registration_mode: 'approval',
    github: { enabled: false },
    feishu: { enabled: true, authorize_path: '/api/auth/feishu/start', domain: 'feishu' },
  });
  const larkIntl = parseAuthProvidersResponse(200, {
    ok: true, registration_mode: 'approval',
    feishu: { enabled: true, authorize_path: '/api/auth/feishu/start', domain: 'lark' },
  });
  ck('providers distinguish Feishu (feishu) vs Lark (lark) and approval mode',
    feishuCn.registration_mode === 'approval' && feishuCn.feishu.enabled && feishuCn.feishu.domain === 'feishu'
    && larkIntl.feishu.enabled && larkIntl.feishu.domain === 'lark');

  const legacy404 = await fetchAuthProviders('https://old-hub.example.com', {
    fetchImpl: (async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch,
  });
  ck('old Hub 404 degrades silently to password-only defaults without blocking login',
    legacy404.registration_mode === null && !legacy404.github.enabled && !legacy404.feishu.enabled);
}

// 2. OAuth start URL construction
{
  const ghUrl = buildOAuthStartUrl('https://hub.example.com/', '/api/auth/github/start', 'https://app.example.com/login', '/');
  const fsUrl = buildOAuthStartUrl('https://hub.example.com', '/api/auth/feishu/start', 'https://app.example.com/', '/');
  ck('buildOAuthStartUrl builds exact encoded redirect_uri and next=/',
    ghUrl === 'https://hub.example.com/api/auth/github/start?redirect_uri=https%3A%2F%2Fapp.example.com%2Flogin&next=%2F'
    && fsUrl === 'https://hub.example.com/api/auth/feishu/start?redirect_uri=https%3A%2F%2Fapp.example.com%2F&next=%2F');
}

// 3. Pending approval & disabled account classification
ck('isPendingApprovalResponse and classifyAccountAuthError handle pending/disabled/policy errors',
  isPendingApprovalResponse({ ok: true, pending_approval: true }) === true
  && isPendingApprovalResponse({ ok: true, token: 'utok_x' }) === false
  && classifyAccountAuthError('account_pending_approval') === 'account_pending_approval'
  && classifyAccountAuthError('HTTP 403 account_disabled') === 'account_disabled'
  && classifyAccountAuthError('registration_policy_changed') === 'registration_policy_changed'
  && classifyAccountAuthError('invalid_or_expired_auth_code') === 'invalid_or_expired_auth_code'
  && classifyAccountAuthError('invalid_credentials') === null);

// 4. Security redline: immediate URL stripping of auth_code via window.history.replaceState
{
  const replaced: string[] = [];
  const fakeWin: WindowLike = {
    location: {
      href: 'https://app.example.com/login?foo=1&auth_code=SECRET_CODE_123&bar=2#sec',
      pathname: '/login',
      search: '?foo=1&auth_code=SECRET_CODE_123&bar=2',
      hash: '#sec',
    },
    history: {
      replaceState: (_d, _u, url) => { replaced.push(String(url ?? '')); },
    },
  };
  const consumed = consumeAuthCodeFromWindowLocation(fakeWin);
  ck('consumeAuthCodeFromWindowLocation extracts auth_code and immediately strips it via replaceState',
    consumed.authCode === 'SECRET_CODE_123'
    && consumed.oauthError === null
    && replaced.length === 1
    && replaced[0] === '/login?foo=1&bar=2#sec'
    && !replaced[0].includes('auth_code')
    && !replaced[0].includes('SECRET_CODE_123'));
}

// 5. POST /api/auth/exchange mocked HTTP tests (success, 403 policy changed, 401 expired)
{
  let capturedUrl = '';
  let capturedBody: unknown = null;
  const okRes = await exchangeAuthCode('https://hub.example.com/', 'CODE_OK', {
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(JSON.stringify({
        ok: true, token: 'utok_fresh', user: { username: 'gh_alice' }, network_id: 'net_1', provider: 'github',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch,
  });
  ck('exchangeAuthCode posts { auth_code } to /api/auth/exchange and returns token + user + networkId',
    okRes.ok
    && okRes.token === 'utok_fresh'
    && okRes.username === 'gh_alice'
    && okRes.networkId === 'net_1'
    && capturedUrl === 'https://hub.example.com/api/auth/exchange'
    && JSON.stringify(capturedBody) === JSON.stringify({ auth_code: 'CODE_OK' }));

  const policyRes = await exchangeAuthCode('https://hub.example.com', 'CODE_POL', {
    fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'registration_policy_changed' }), { status: 403 })) as unknown as typeof fetch,
  });
  const expiredRes = await exchangeAuthCode('https://hub.example.com', 'CODE_EXP', {
    fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'invalid_or_expired_auth_code' }), { status: 401 })) as unknown as typeof fetch,
  });
  ck('exchangeAuthCode maps 403 registration_policy_changed and 401 invalid_or_expired_auth_code',
    !policyRes.ok && policyRes.code === 'registration_policy_changed'
    && !expiredRes.ok && expiredRes.code === 'invalid_or_expired_auth_code');
}

// 6. Bilingual i18n copy check + App.tsx wiring + no console log of auth_code
const keys = [
  'authOauth.orContinueWith', 'authOauth.githubLogin', 'authOauth.feishuLogin', 'authOauth.larkLogin',
  'authOauth.registrationClosed', 'authOauth.approvalHint', 'authOauth.registerPendingApproval',
  'authOauth.accountPendingApproval', 'authOauth.accountDisabled', 'authOauth.exchanging',
  'authOauth.errPolicyChanged', 'authOauth.errCodeExpired', 'authOauth.errOauthFailed',
];
let i18nOk = true;
for (const k of keys) {
  setLanguagePreference('zh');
  const zh = t(k);
  setLanguagePreference('en');
  const en = t(k);
  if (!zh || zh === k || !en || en === k || /\p{Script=Han}/u.test(en)) i18nOk = false;
}
setLanguagePreference('zh');
ck('all authOauth bilingual keys exist with clean zh/en copy and no Han chars in en', i18nOk);

const appSrc = readFileSync('App.tsx', 'utf8').replace(/\r\n?/g, '\n');
const apiSrc = readFileSync('src/auth-providers-api.ts', 'utf8').replace(/\r\n?/g, '\n');
ck('App.tsx wires providers discovery, OAuth buttons, approval notices, and immediate auth_code strip without logging secrets',
  appSrc.includes('fetchAuthProviders(')
  && appSrc.includes('consumeAuthCodeFromWindowLocation(')
  && appSrc.includes('exchangeAuthCode(')
  && appSrc.includes('login-oauth-github')
  && appSrc.includes('login-oauth-feishu')
  && appSrc.includes('login-registration-closed')
  && appSrc.includes('login-approval-notice')
  && !/console\.\w+\([^)]*(authCode|auth_code|token)/.test(apiSrc));

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exit(1);
