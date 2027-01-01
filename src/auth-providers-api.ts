// #64 (Hub PR2 #4771) — Client discovery, OAuth start/exchange, URL auth_code stripping,
// and approval/disabled error classification for LoginScreen (zero overlap with #2636 admin files).
import { appFetch } from './app-fetch';

export type AuthRegistrationMode = 'open' | 'approval' | 'closed';
export type AuthFeishuDomain = 'feishu' | 'lark';

export interface AuthProvidersInfo {
  registration_mode: AuthRegistrationMode | null;
  github: { enabled: boolean; authorize_path: string };
  feishu: { enabled: boolean; authorize_path: string; domain: AuthFeishuDomain };
}

export const DEFAULT_LEGACY_PROVIDERS: AuthProvidersInfo = {
  registration_mode: null,
  github: { enabled: false, authorize_path: '/api/auth/github/start' },
  feishu: { enabled: false, authorize_path: '/api/auth/feishu/start', domain: 'feishu' },
};

const PROVIDERS_TIMEOUT_MS = 8_000;
const EXCHANGE_TIMEOUT_MS = 12_000;
const PENDING_HUB_STORAGE_KEY = 'anet.oauth.pending_hub_v1';

function normalizeBase(raw: string): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

function safeAuthorizePath(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^\/api\/auth\/[a-z0-9_-]+\/start$/i.test(trimmed) ? trimmed : fallback;
}

/** Parse GET /api/auth/providers; 404/405/missing fields silently degrade to password-only defaults. */
export function parseAuthProvidersResponse(status: number, body: unknown): AuthProvidersInfo {
  if (status < 200 || status >= 300 || !body || typeof body !== 'object' || Array.isArray(body)) {
    return { ...DEFAULT_LEGACY_PROVIDERS, github: { ...DEFAULT_LEGACY_PROVIDERS.github }, feishu: { ...DEFAULT_LEGACY_PROVIDERS.feishu } };
  }
  const obj = body as Record<string, unknown>;
  const rawMode = obj.registration_mode;
  const registration_mode: AuthRegistrationMode | null =
    rawMode === 'open' || rawMode === 'approval' || rawMode === 'closed' ? rawMode : null;
  const gh = obj.github && typeof obj.github === 'object' && !Array.isArray(obj.github)
    ? (obj.github as Record<string, unknown>) : null;
  const fs = obj.feishu && typeof obj.feishu === 'object' && !Array.isArray(obj.feishu)
    ? (obj.feishu as Record<string, unknown>) : null;
  return {
    registration_mode,
    github: {
      enabled: gh?.enabled === true,
      authorize_path: safeAuthorizePath(gh?.authorize_path, '/api/auth/github/start'),
    },
    feishu: {
      enabled: fs?.enabled === true,
      authorize_path: safeAuthorizePath(fs?.authorize_path, '/api/auth/feishu/start'),
      domain: fs?.domain === 'lark' ? 'lark' : 'feishu',
    },
  };
}

export async function fetchAuthProviders(
  serverUrl: string,
  opts?: { fetchImpl?: typeof appFetch; signal?: AbortSignal },
): Promise<AuthProvidersInfo> {
  const base = normalizeBase(serverUrl);
  if (!base) return parseAuthProvidersResponse(0, null);
  const doFetch = opts?.fetchImpl ?? appFetch;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (opts?.signal) {
    if (opts.signal.aborted) return parseAuthProvidersResponse(0, null);
    opts.signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), PROVIDERS_TIMEOUT_MS);
  try {
    const res = await doFetch(`${base}/api/auth/providers`, { method: 'GET', signal: ctrl.signal });
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return parseAuthProvidersResponse(res.status, json);
  } catch {
    return parseAuthProvidersResponse(0, null);
  } finally {
    clearTimeout(timer);
    if (opts?.signal) opts.signal.removeEventListener('abort', onAbort);
  }
}

export function buildOAuthStartUrl(serverUrl: string, authorizePath: string, redirectUri: string, next = '/'): string {
  const base = normalizeBase(serverUrl);
  const path = safeAuthorizePath(authorizePath, '/api/auth/github/start');
  const qs = new URLSearchParams({ redirect_uri: redirectUri, next });
  return `${base}${path}?${qs.toString()}`;
}

export type WindowLike = {
  location: { href: string; pathname: string; search: string; hash: string };
  history?: { replaceState?: (data: unknown, unused: string, url?: string | URL | null) => void };
};

/**
 * Security redline (PR2 P2-3): extract `auth_code` (or OAuth error) from URL search params and
 * IMMEDIATELY strip sensitive query params via `history.replaceState` before any network call.
 * Never logs `auth_code` or tokens.
 */
export function consumeAuthCodeFromWindowLocation(win?: WindowLike | null): {
  authCode: string | null;
  oauthError: string | null;
  cleanedUrl: string | null;
} {
  const target = win ?? (typeof window !== 'undefined' ? (window as unknown as WindowLike) : null);
  if (!target?.location?.search) return { authCode: null, oauthError: null, cleanedUrl: null };
  const params = new URLSearchParams(target.location.search);
  const authCode = params.get('auth_code')?.trim() || null;
  const oauthError = (params.get('oauth_error') ?? params.get('error'))?.trim() || null;
  if (!authCode && !oauthError) return { authCode: null, oauthError: null, cleanedUrl: null };
  params.delete('auth_code');
  params.delete('oauth_error');
  params.delete('error');
  const nextSearch = params.toString();
  const cleanedUrl = `${target.location.pathname || '/'}${nextSearch ? `?${nextSearch}` : ''}${target.location.hash || ''}`;
  try { target.history?.replaceState?.(null, '', cleanedUrl); } catch { /* non-browser */ }
  return { authCode, oauthError, cleanedUrl };
}

export type AuthExchangeErrorCode =
  | 'registration_policy_changed'
  | 'invalid_or_expired_auth_code'
  | 'account_pending_approval'
  | 'account_disabled'
  | 'network'
  | 'error';

export type AuthExchangeResult =
  | { ok: true; token: string; username: string; networkId?: string; provider?: string; isNewUser?: boolean }
  | { ok: false; code: AuthExchangeErrorCode; status?: number; message?: string };

export async function exchangeAuthCode(
  serverUrl: string,
  authCode: string,
  opts?: { fetchImpl?: typeof appFetch },
): Promise<AuthExchangeResult> {
  const base = normalizeBase(serverUrl);
  const code = authCode.trim();
  if (!base || !code) return { ok: false, code: 'invalid_or_expired_auth_code' };
  const doFetch = opts?.fetchImpl ?? appFetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), EXCHANGE_TIMEOUT_MS);
  try {
    const res = await doFetch(`${base}/api/auth/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auth_code: code }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok || data?.ok === false) {
      const err = typeof data?.error === 'string' ? data.error.trim() : '';
      if (err === 'registration_policy_changed') return { ok: false, code: 'registration_policy_changed', status: res.status };
      if (err === 'account_pending_approval') return { ok: false, code: 'account_pending_approval', status: res.status };
      if (err === 'account_disabled') return { ok: false, code: 'account_disabled', status: res.status };
      if (res.status === 401 || err === 'invalid_or_expired_auth_code' || err === 'auth_code_expired' || err === 'invalid_auth_code') {
        return { ok: false, code: 'invalid_or_expired_auth_code', status: res.status };
      }
      return { ok: false, code: 'error', status: res.status, message: err || `HTTP ${res.status}` };
    }
    const token = typeof data?.token === 'string' ? data.token.trim() : '';
    const userObj = data?.user && typeof data.user === 'object' ? (data.user as Record<string, unknown>) : null;
    const username = typeof userObj?.username === 'string' ? userObj.username.trim() : '';
    const networkId = typeof data?.network_id === 'string' && data.network_id.trim() ? data.network_id.trim() : undefined;
    if (!token) return { ok: false, code: 'error', status: res.status, message: 'missing_token' };
    return {
      ok: true,
      token,
      username,
      networkId,
      provider: typeof data?.provider === 'string' ? data.provider : undefined,
      isNewUser: data?.is_new_user === true,
    };
  } catch {
    return { ok: false, code: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export function isPendingApprovalResponse(res: unknown): boolean {
  return !!res && typeof res === 'object' && (res as { pending_approval?: unknown }).pending_approval === true;
}

export type AccountAuthErrorKind =
  | 'account_pending_approval'
  | 'account_disabled'
  | 'registration_policy_changed'
  | 'invalid_or_expired_auth_code'
  | 'registration_closed';

export function classifyAccountAuthError(raw: unknown): AccountAuthErrorKind | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  if (s.includes('account_pending_approval')) return 'account_pending_approval';
  if (s.includes('account_disabled')) return 'account_disabled';
  if (s.includes('registration_policy_changed')) return 'registration_policy_changed';
  if (s.includes('invalid_or_expired_auth_code')) return 'invalid_or_expired_auth_code';
  if (s.includes('registration_closed')) return 'registration_closed';
  return null;
}

export function rememberOAuthPendingHub(serverUrl: string): void {
  try { globalThis.sessionStorage?.setItem(PENDING_HUB_STORAGE_KEY, normalizeBase(serverUrl)); } catch { /* ignore */ }
}

export function consumeOAuthPendingHub(): string | null {
  try {
    const v = globalThis.sessionStorage?.getItem(PENDING_HUB_STORAGE_KEY) ?? null;
    if (v) globalThis.sessionStorage?.removeItem(PENDING_HUB_STORAGE_KEY);
    return v && v.trim() ? v.trim() : null;
  } catch { return null; }
}
