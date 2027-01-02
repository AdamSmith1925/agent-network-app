// 多用户账号与 Agent 权限 —— Hub REST 调用(agent-network#2084)。
// 只调这几条:auth/me、networks/:id/members(列表 / 改角色 / 移出)、admin/users、members/:uid/agent-grants、auth/register。
import { appFetch } from './app-fetch';
import type { HubConfig } from './api';
import type { AgentGrant, AuthMe, GroupGrant, HubAgentGroup, MemberRole, NetworkMember } from './user-admin';
import { notifyMemberDisplayNameChanged } from './member-display-name';
import { invalidateOrgMemory } from './swr-cache';

const TIMEOUT_MS = 12_000;

export class HubRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function call<T>(serverUrl: string, token: string | null, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await appFetch(`${serverUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* 下面按 HTTP 状态报 */ }
    if (!res.ok || data?.ok === false) throw new HubRequestError(String(data?.error ?? data?.message ?? `HTTP ${res.status}`), res.status);
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

const net = (id: string) => encodeURIComponent(id);

/**
 * GET /api/auth/me, shared. Chat list, every chat, the 任务 board, settings and the send / rules
 * paths each asked the hub "who am I" on their own — the same answer, one trans-Pacific round
 * trip each (0.22 s, 0.72 s on a fresh desktop connection). One in-flight request per hub +
 * token is shared, and a success is reused for AUTH_ME_TTL_MS. Failures are never cached: the
 * next caller asks again (ChatScreen retries with backoff on purpose).
 */
export const AUTH_ME_TTL_MS = 60_000;
const authMeCache = new Map<string, { at: number; pending: Promise<AuthMe> }>();
export const fetchAuthMe = (cfg: Pick<HubConfig, 'serverUrl' | 'token'>, networkId?: string): Promise<AuthMe> => {
  const scopedNet = networkId?.trim() || '';
  const key = `${cfg.serverUrl}\u0000${cfg.token}\u0000${scopedNet}`;
  const hit = authMeCache.get(key);
  if (hit && Date.now() - hit.at < AUTH_ME_TTL_MS) return hit.pending;
  const path = scopedNet ? `/api/auth/me?network_id=${net(scopedNet)}` : '/api/auth/me';
  const entry = { at: Date.now(), pending: call<AuthMe>(cfg.serverUrl, cfg.token, path) };
  authMeCache.set(key, entry);
  // A settled success keeps its slot for the TTL (counted from when it landed); a failure frees it.
  entry.pending.then(() => { entry.at = Date.now(); }, () => { if (authMeCache.get(key) === entry) authMeCache.delete(key); });
  return entry.pending;
};
/** Drop the shared /api/auth/me answers (test hook; also safe after a role change). */
export const forgetAuthMe = (): void => { authMeCache.clear(); };
/** #552 —— 只丢这一个 hub + 令牌的「我是谁」(发送回 404/400/403 网络类错误后要重新判网络,不能读 60 s 内的旧答案)。 */
export const forgetAuthMeFor = (cfg: Pick<HubConfig, 'serverUrl' | 'token'>): void => {
  const prefix = `${cfg.serverUrl}\u0000${cfg.token}\u0000`;
  for (const key of [...authMeCache.keys()]) {
    if (key.startsWith(prefix)) authMeCache.delete(key);
  }
};

export async function putModelDisplayPreference(cfg: HubConfig, showModelInfo: boolean): Promise<void> {
  await call(cfg.serverUrl, cfg.token, '/api/auth/preferences', { method: 'PUT', body: { show_model_info: showModelInfo } });
  forgetAuthMeFor(cfg);
}

// A settings window must never send its token, URL or image to another account's window.
// Publish only a change signal. Each window reloads its own authenticated /me.
const avatarChangeKey = 'anet.user-avatar.changed';
type AvatarAccount = Pick<HubConfig, 'serverUrl' | 'token'>;
const avatarListeners = new Set<(account: AvatarAccount) => void>();

export function subscribeUserAvatarChanges(cfg: AvatarAccount, refresh: () => void): () => void {
  const local = (account: AvatarAccount) => {
    if (account.serverUrl === cfg.serverUrl && account.token === cfg.token) refresh();
  };
  const remote = (event: StorageEvent) => {
    if (event.key !== avatarChangeKey) return;
    forgetAuthMeFor(cfg);
    refresh();
  };
  avatarListeners.add(local);
  if (typeof window !== 'undefined') window.addEventListener?.('storage', remote);
  return () => {
    avatarListeners.delete(local);
    if (typeof window !== 'undefined') window.removeEventListener?.('storage', remote);
  };
}

export function userAvatarSaved(cfg: AvatarAccount): void {
  forgetAuthMeFor(cfg);
  for (const notify of avatarListeners) notify(cfg);
  try { window.localStorage.setItem(avatarChangeKey, String(Date.now())); } catch { /* native or storage disabled */ }
}

/** Human profile only: never use the node/alias avatar store. Verify the receipt
 * before displaying success, including old Hubs that answer unrelated routes. */
export async function putUserAvatar(cfg: HubConfig, userId: string, avatarUrl: string | null): Promise<string | null> {
  if (!userId) throw new HubRequestError('avatar_identity_missing', 0);
  const value = avatarUrl?.trim() || null;
  const d = await call<{ ok?: boolean; user_id?: string; avatar_url?: string | null }>(
    cfg.serverUrl, cfg.token, '/api/auth/me/avatar', { method: 'PUT', body: { avatar_url: value } });
  if (d?.ok !== true || d.user_id !== userId || d.avatar_url !== value) {
    throw new HubRequestError('avatar_receipt_mismatch', 0);
  }
  userAvatarSaved(cfg);
  return d.avatar_url;
}

export const fetchNetworkMembers = (cfg: HubConfig, networkId: string) =>
  call<{ members: NetworkMember[] }>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members`).then(d => d.members ?? []);

export const createHubUser = (cfg: HubConfig, body: { username: string; password: string; display_name?: string; network_id: string; role: MemberRole }) =>
  call<{ user: { user_id: string; username: string }; membership: unknown }>(cfg.serverUrl, cfg.token, '/api/admin/users', { method: 'POST', body });

export const fetchAgentGrants = (cfg: HubConfig, networkId: string, userId: string) =>
  call<{ agent_access: 'all' | 'granted' | null; grants: AgentGrant[]; group_grants?: GroupGrant[] }>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members/${net(userId)}/agent-grants`);

export const saveAgentGrants = (cfg: HubConfig, networkId: string, userId: string, body: { agent_access: 'all' | 'granted'; grants: Array<{ node_id?: string; alias?: string; can_message: boolean }>; group_grants?: Array<{ group_id: string; can_message: boolean }> }) =>
  call<{ agent_access: 'all' | 'granted'; grants: AgentGrant[] }>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members/${net(userId)}/agent-grants`, { method: 'PUT', body });

/** POST /api/auth/register(公开)。成功返回用户令牌,调用方按登录同一条路径继续。 */
export const registerHubAccount = (serverUrl: string, body: { username: string; password: string; display_name?: string; client_label?: string }) =>
  call<{ token?: string; user?: { username?: string } }>(serverUrl, null, '/api/auth/register', { method: 'POST', body });

/** GET /api/networks —— Hub 管理员拿到全部网络(新建用户时选网络用)。 */
export const fetchNetworks = (cfg: HubConfig) =>
  call<{ networks: Array<{ network_id: string; network_name?: string | null; name?: string | null }> }>(cfg.serverUrl, cfg.token, '/api/networks').then(d => d.networks ?? []);

/** PUT /api/networks/:id/members/:uid {role} —— hub 只认网络 owner。 */
export const updateMemberRole = (cfg: HubConfig, networkId: string, userId: string, role: MemberRole) =>
  call<{ ok: true }>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members/${net(userId)}`, { method: 'PUT', body: { role } });

/**
 * PUT /api/networks/:id/members/:uid { display_name } —— 本人及本网 owner / admin 可改(Hub #4746)。
 * 严禁与 role 混在同一个 body；校验回执防老 Hub 静默吞掉字段；成功后立即清缓存并广播刷新。
 */
export async function updateMemberDisplayName(
  cfg: HubConfig,
  networkId: string,
  userId: string,
  displayName: string | null,
  username?: string,
): Promise<string | null> {
  const d = await call<{ ok?: boolean; user_id?: string; display_name?: string | null }>(
    cfg.serverUrl,
    cfg.token,
    `/api/networks/${net(networkId)}/members/${net(userId)}`,
    { method: 'PUT', body: { display_name: displayName } },
  );
  if (d?.ok !== true || d.user_id !== userId || !('display_name' in d)) {
    throw new HubRequestError('display_name_unsupported', 501);
  }
  const saved = typeof d.display_name === 'string' && d.display_name.trim() ? d.display_name.trim() : null;
  forgetAuthMeFor(cfg);
  invalidateOrgMemory(cfg.profileId, networkId);
  notifyMemberDisplayNameChanged({ serverUrl: cfg.serverUrl, networkId, userId, username, displayName: saved });
  return saved;
}

/** PUT /api/auth/me { display_name } —— 编辑本人全局昵称(Hub #4746)。 */
export async function updateMyDisplayName(
  cfg: HubConfig,
  displayName: string | null,
  meta?: { networkId?: string; userId?: string; username?: string },
): Promise<string | null> {
  await call<{ ok?: boolean }>(cfg.serverUrl, cfg.token, '/api/auth/me', {
    method: 'PUT',
    body: { display_name: displayName },
  });
  const saved = displayName?.trim() || null;
  forgetAuthMeFor(cfg);
  invalidateOrgMemory(cfg.profileId, meta?.networkId);
  if (meta?.networkId && meta?.userId) {
    notifyMemberDisplayNameChanged({ serverUrl: cfg.serverUrl, networkId: meta.networkId, userId: meta.userId, username: meta.username, displayName: saved });
  }
  return saved;
}

/** DELETE /api/networks/:id/members/:uid —— 网络 owner / admin;hub 同时清掉授权、断开此人的实时流。 */
export const removeNetworkMember = (cfg: HubConfig, networkId: string, userId: string) =>
  call<{ ok: true }>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members/${net(userId)}`, { method: 'DELETE' });

// —— Agent 分组(RFC-038 §8)。旧 Hub 没有这些路由:列表返回 404 ⇒ null,调用方整块隐藏。 ——
const groups = (networkId: string) => `/api/networks/${net(networkId)}/agent-groups`;

export const fetchAgentGroups = (cfg: HubConfig, networkId: string): Promise<HubAgentGroup[] | null> =>
  call<{ groups: HubAgentGroup[] }>(cfg.serverUrl, cfg.token, groups(networkId))
    .then(d => d.groups ?? [])
    .catch(e => { if (e instanceof HubRequestError && (e.status === 404 || e.status === 405)) return null; throw e; });

export const createAgentGroup = (cfg: HubConfig, networkId: string, body: { name: string; node_ids: string[] }) =>
  call<{ group: HubAgentGroup }>(cfg.serverUrl, cfg.token, groups(networkId), { method: 'POST', body });

export const renameAgentGroup = (cfg: HubConfig, networkId: string, groupId: string, name: string) =>
  call<{ group: HubAgentGroup }>(cfg.serverUrl, cfg.token, `${groups(networkId)}/${net(groupId)}`, { method: 'PATCH', body: { name } });

export const saveAgentGroupMembers = (cfg: HubConfig, networkId: string, groupId: string, nodeIds: string[]) =>
  call<{ group: HubAgentGroup; added: string[]; removed: string[] }>(cfg.serverUrl, cfg.token, `${groups(networkId)}/${net(groupId)}/members`, { method: 'PUT', body: { node_ids: nodeIds } });

export const deleteAgentGroup = (cfg: HubConfig, networkId: string, groupId: string) =>
  call<{ affected_user_ids: string[] }>(cfg.serverUrl, cfg.token, `${groups(networkId)}/${net(groupId)}`, { method: 'DELETE' });

// —— 任务(需求卡)的人员权限(hub RFC-038 §9,agent-network#2163)。旧 Hub 没有这条路由:404 ⇒ null,调用方整块隐藏。 ——
export type TaskGrantsResponse = { task_access: 'all' | 'scoped'; restricted?: boolean; project_grants: Array<{ project_id: string; can_edit: boolean }> };
export const fetchTaskGrants = (cfg: HubConfig, networkId: string, userId: string): Promise<TaskGrantsResponse | null> =>
  call<TaskGrantsResponse>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members/${net(userId)}/task-grants`)
    .catch(e => { if (e instanceof HubRequestError && (e.status === 404 || e.status === 405) && e.message !== 'member_not_found') return null; throw e; });

export const saveTaskGrants = (cfg: HubConfig, networkId: string, userId: string, body: { task_access: 'all' | 'scoped'; project_grants: Array<{ project_id: string; can_edit: boolean }> }) =>
  call<TaskGrantsResponse>(cfg.serverUrl, cfg.token, `/api/networks/${net(networkId)}/members/${net(userId)}/task-grants`, { method: 'PUT', body });

// —— #63 (Hub #4768) 管理员认证配置（注册策略 + GitHub/飞书 OAuth）与全站账号治理 ——
export type RegistrationMode = 'open' | 'approval' | 'closed';
export type AdminUserStatus = 'active' | 'pending' | 'disabled';
export type FeishuDomain = 'feishu' | 'lark';

export type AdminAuthSettings = {
  ok?: true;
  registration_mode: RegistrationMode;
  github: { enabled: boolean; client_id: string; callback_url: string; has_client_secret: boolean };
  feishu: { enabled: boolean; app_id: string; callback_url: string; domain: FeishuDomain; has_app_secret: boolean };
};

export type AdminAuthSettingsDraft = {
  registration_mode: RegistrationMode;
  github: { enabled: boolean; client_id: string; client_secret: string; clear_secret: boolean; callback_url: string };
  feishu: { enabled: boolean; app_id: string; app_secret: string; clear_secret: boolean; callback_url: string; domain: FeishuDomain };
};

export type AdminAuthSettingsPatch = {
  registration_mode: RegistrationMode;
  github: { enabled: boolean; client_id: string; callback_url: string; client_secret?: string; clear_secret?: true };
  feishu: { enabled: boolean; app_id: string; callback_url: string; domain: FeishuDomain; app_secret?: string; clear_secret?: true };
};

export type AdminUserRecord = {
  user_id: string;
  username: string;
  display_name?: string | null;
  role: string;
  status?: AdminUserStatus;
  identities?: Array<{ provider: string }>;
  active_sessions?: number;
};

/** 构造 PUT /api/admin/auth-settings 载荷：留空不传 secret 保留原密文；clear_secret 与 secret 严格互斥。 */
export function buildAdminAuthSettingsPatch(d: AdminAuthSettingsDraft): AdminAuthSettingsPatch {
  const ghSecret = d.github.clear_secret ? '' : d.github.client_secret.trim();
  const fsSecret = d.feishu.clear_secret ? '' : d.feishu.app_secret.trim();
  return {
    registration_mode: d.registration_mode,
    github: {
      enabled: d.github.enabled,
      client_id: d.github.client_id.trim(),
      callback_url: d.github.callback_url.trim(),
      ...(d.github.clear_secret ? { clear_secret: true as const } : ghSecret ? { client_secret: d.github.client_secret } : {}),
    },
    feishu: {
      enabled: d.feishu.enabled,
      app_id: d.feishu.app_id.trim(),
      callback_url: d.feishu.callback_url.trim(),
      domain: d.feishu.domain === 'lark' ? 'lark' : 'feishu',
      ...(d.feishu.clear_secret ? { clear_secret: true as const } : fsSecret ? { app_secret: d.feishu.app_secret } : {}),
    },
  };
}

export function normalizeAdminUserStatus(status?: string | null): AdminUserStatus {
  return status === 'pending' || status === 'disabled' ? status : 'active';
}

export function filterAdminUsers(users: readonly AdminUserRecord[], status: 'all' | AdminUserStatus, query: string): AdminUserRecord[] {
  const q = query.trim().toLowerCase();
  return users.filter(u => {
    if (status !== 'all' && normalizeAdminUserStatus(u.status) !== status) return false;
    if (!q) return true;
    return u.username.toLowerCase().includes(q) || (u.display_name ?? '').toLowerCase().includes(q);
  });
}

export function canDisableAdminUser(user: Pick<AdminUserRecord, 'user_id'>, myUserId?: string | null): boolean {
  return !myUserId || user.user_id !== myUserId;
}

export type AdminAuthErrorCode =
  | 'unsupported' | 'vault_unavailable' | 'last_active_admin' | 'cannot_disable_self'
  | 'invalid_password' | 'invalid_github' | 'invalid_feishu' | 'forbidden' | 'error';

export function classifyAdminAuthError(err: unknown): AdminAuthErrorCode {
  if (err instanceof HubRequestError) {
    const code = err.message.trim();
    if (code === 'vault_unavailable' || err.status === 503) return 'vault_unavailable';
    if (code === 'last_active_admin') return 'last_active_admin';
    if (code === 'cannot_disable_self') return 'cannot_disable_self';
    if (code === 'invalid_password') return 'invalid_password';
    if (code === 'invalid_github') return 'invalid_github';
    if (code === 'invalid_feishu') return 'invalid_feishu';
    if ((err.status === 404 || err.status === 405) && code !== 'user_not_found') return 'unsupported';
    if (err.status === 403 || code === 'admin_required') return 'forbidden';
  }
  return 'error';
}

export const fetchAdminAuthSettings = (cfg: HubConfig): Promise<AdminAuthSettings | null> =>
  call<AdminAuthSettings>(cfg.serverUrl, cfg.token, '/api/admin/auth-settings')
    .catch(e => { if (e instanceof HubRequestError && (e.status === 404 || e.status === 405)) return null; throw e; });

export const saveAdminAuthSettings = (cfg: HubConfig, patch: AdminAuthSettingsPatch) =>
  call<AdminAuthSettings>(cfg.serverUrl, cfg.token, '/api/admin/auth-settings', { method: 'PUT', body: patch });

export const fetchAdminUsers = (cfg: HubConfig): Promise<AdminUserRecord[] | null> =>
  call<{ users?: AdminUserRecord[] }>(cfg.serverUrl, cfg.token, '/api/admin/users')
    .then(d => d.users ?? [])
    .catch(e => { if (e instanceof HubRequestError && (e.status === 404 || e.status === 405)) return null; throw e; });

export const updateAdminUserStatus = (cfg: HubConfig, userId: string, status: 'active' | 'disabled') =>
  call<{ ok: true; status: 'active' | 'disabled'; revoked?: number }>(
    cfg.serverUrl, cfg.token, `/api/admin/users/${net(userId)}/status`, { method: 'POST', body: { status } });

export const resetAdminUserPassword = (cfg: HubConfig, userId: string, newPassword: string) =>
  call<{ ok: true; revoked: number }>(
    cfg.serverUrl, cfg.token, `/api/admin/users/${net(userId)}/reset-password`, { method: 'POST', body: { new_password: newPassword } });

export const revokeAdminUserSessions = (cfg: HubConfig, userId: string) =>
  call<{ ok: true; revoked: number }>(
    cfg.serverUrl, cfg.token, `/api/admin/users/${net(userId)}/revoke-sessions`, { method: 'POST', body: {} });
