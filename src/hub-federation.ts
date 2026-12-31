// RFC-044 PR5 (#41) — Client API adapter, pure validation helpers, and federated origin parser
// for Cross-Hub Federation (aligned with sleep2agi/agent-network PR2 #4745 & PR3 #4748).
//
// Security invariants:
// - Always sends user Bearer token in Authorization header (never URL query param, never ntok_).
// - PUT /api/federation/peers/:peer_id/routes strictly sends ONE direction per call:
//   inbound -> exposed_aliases only (allowed_senders: []), outbound -> allowed_senders only (exposed_aliases: []).
// - Old Hubs or Hubs with federation disabled (404/405/501/503 / federation_disabled) degrade cleanly to `code: 'disabled'`.
import type { HubConfig, HubNode } from './api';
import { appFetch } from './app-fetch';
import { canManageUsers, pickDefaultNetworkId, type AuthMe } from './user-admin';

export const FEDERATION_TIMEOUT_MS = 12_000;
export const FEDERATION_FINGERPRINT_RE = /^[a-f0-9]{64}$/;
// Intersection of client spec and backend PEER_NAME_RE (/^[\p{L}\p{N}_-]{1,48}$/u):
// lowercase ASCII letters/digits, underscore, hyphen, 1..48 chars, starting with [a-z0-9].
export const FEDERATION_PEER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
export const FEDERATION_MAX_ALIASES = 256;

export type FederationPeerStatus = 'active' | 'suspended' | 'revoked';

export interface FederationSelfInfo {
  hub_id: string;
  public_key: string;
  key_id: string;
  fingerprint: string;
  federation_version: number;
}

export interface FederationRoute {
  direction: 'inbound' | 'outbound';
  exposed_aliases: string[];
  allowed_senders: string[];
}

export interface FederationPeer {
  peer_id: string;
  peer_hub_id: string;
  peer_name: string;
  management_network_id: string;
  base_url: string;
  public_key: string;
  key_id: string;
  fingerprint: string;
  status: FederationPeerStatus;
  requests_per_minute: number;
  routes: FederationRoute[];
}

export interface FederationInviteResult {
  code: string;
  fingerprint: string;
  expires_at: number;
}

export interface FederationAcceptResult {
  ok: true;
  peer_id: string;
  status: FederationPeerStatus;
}

export type FederationErrorCode =
  | 'disabled'
  | 'public_url_required'
  | 'forbidden'
  | 'peer_conflict'
  | 'invite_unavailable'
  | 'peer_revoked'
  | 'not_found'
  | 'invalid'
  | 'network'
  | 'error';

export type FederationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: FederationErrorCode; status?: number; message?: string };

export interface FederationRequestOptions {
  fetchImpl?: typeof appFetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface FederationOriginInfo {
  originType: 'federated';
  originPeerName: string;
  originAlias: string;
  originHubId: string;
  remoteTaskId: string;
  sourceLabel: string;
}

export interface WhitelistCandidateNode {
  alias: string;
  status?: string;
}

function normalizeBaseUrl(raw: string): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

/** Matches backend authorize(): Hub admin OR current network owner/admin. */
export function canManageFederation(me: AuthMe | null | undefined, networkId: string | undefined): boolean {
  const effectiveNet = networkId || pickDefaultNetworkId(me);
  return canManageUsers(me, effectiveNet);
}

/** Federation management endpoints require a user token (utok_*), never a node token (ntok_*). */
export function isAllowedFederationToken(token: string | null | undefined): boolean {
  const clean = (token || '').trim();
  if (!clean) return false;
  if (clean.startsWith('ntok_')) return false;
  return true;
}

export function normalizeFingerprint(raw: string | null | undefined): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidFingerprint(raw: string | null | undefined): boolean {
  return FEDERATION_FINGERPRINT_RE.test(normalizeFingerprint(raw));
}

export function shortFingerprint(fp: string | null | undefined): string {
  const clean = normalizeFingerprint(fp);
  if (!clean) return '';
  return clean.length > 20 ? `${clean.slice(0, 8)}…${clean.slice(-8)}` : clean;
}

export function normalizePeerName(raw: string | null | undefined): string {
  return String(raw ?? '').trim();
}

export function isValidPeerName(raw: string | null | undefined): boolean {
  return FEDERATION_PEER_NAME_RE.test(normalizePeerName(raw));
}

export type InviteDraftValidation =
  | { ok: true; peerFingerprint: string; peerName?: string }
  | { ok: false; field: 'fingerprint' | 'peerName'; reason: 'required' | 'invalid' };

export function validateInviteDraft(input: {
  peerFingerprint: string;
  peerName?: string;
}): InviteDraftValidation {
  const peerFingerprint = normalizeFingerprint(input.peerFingerprint);
  if (!peerFingerprint) return { ok: false, field: 'fingerprint', reason: 'required' };
  if (!FEDERATION_FINGERPRINT_RE.test(peerFingerprint)) {
    return { ok: false, field: 'fingerprint', reason: 'invalid' };
  }
  const peerName = normalizePeerName(input.peerName);
  if (peerName && !FEDERATION_PEER_NAME_RE.test(peerName)) {
    return { ok: false, field: 'peerName', reason: 'invalid' };
  }
  return peerName ? { ok: true, peerFingerprint, peerName } : { ok: true, peerFingerprint };
}

export type AcceptDraftValidation =
  | { ok: true; code: string; fingerprint: string; peerName: string }
  | { ok: false; field: 'code' | 'fingerprint' | 'peerName'; reason: 'required' | 'invalid' };

export function validateAcceptDraft(input: {
  code: string;
  fingerprint: string;
  peerName: string;
}): AcceptDraftValidation {
  const code = String(input.code ?? '').trim();
  if (!code) return { ok: false, field: 'code', reason: 'required' };
  const fingerprint = normalizeFingerprint(input.fingerprint);
  if (!fingerprint) return { ok: false, field: 'fingerprint', reason: 'required' };
  if (!FEDERATION_FINGERPRINT_RE.test(fingerprint)) {
    return { ok: false, field: 'fingerprint', reason: 'invalid' };
  }
  const peerName = normalizePeerName(input.peerName);
  if (!peerName) return { ok: false, field: 'peerName', reason: 'required' };
  if (!FEDERATION_PEER_NAME_RE.test(peerName)) {
    return { ok: false, field: 'peerName', reason: 'invalid' };
  }
  return { ok: true, code, fingerprint, peerName };
}

function dedupeAliases(list: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/** Extract inbound exposed_aliases and outbound allowed_senders from a peer's routes array. */
export function peerRouteSets(peer: Pick<FederationPeer, 'routes'> | null | undefined): {
  exposedAliases: string[];
  allowedSenders: string[];
} {
  const exposed: string[] = [];
  const allowed: string[] = [];
  for (const route of peer?.routes ?? []) {
    if (route.direction === 'inbound') exposed.push(...(route.exposed_aliases ?? []));
    if (route.direction === 'outbound') allowed.push(...(route.allowed_senders ?? []));
  }
  return {
    exposedAliases: dedupeAliases(exposed),
    allowedSenders: dedupeAliases(allowed),
  };
}

/** Filter Hub nodes to eligible local agent aliases (excludes host_supervisor & merges saved aliases). */
export function filterWhitelistCandidateNodes(
  nodes: readonly Partial<HubNode>[],
  savedAliases: readonly string[] = [],
): WhitelistCandidateNode[] {
  const byAlias = new Map<string, WhitelistCandidateNode>();
  for (const n of nodes) {
    const alias = typeof n.alias === 'string' ? n.alias.trim() : '';
    if (!alias) continue;
    if ((n as { node_type?: unknown }).node_type === 'host_supervisor') continue;
    if (alias.includes('@') || alias.includes('*')) continue;
    const rawStatus = (n as { status?: unknown }).status;
    byAlias.set(alias, { alias, status: typeof rawStatus === 'string' ? rawStatus : undefined });
  }
  for (const alias of savedAliases) {
    const clean = (alias || '').trim();
    if (!clean || byAlias.has(clean)) continue;
    byAlias.set(clean, { alias: clean });
  }
  return Array.from(byAlias.values()).sort((a, b) => a.alias.localeCompare(b.alias));
}

/**
 * Parse federated origin metadata from task/inbox `meta_json` (string or object).
 * Strictly checks `origin_type === 'federated'` so normal local messages never trigger false positives.
 */
export function federatedOriginFromMeta(
  metaOrJson: unknown,
  fallbackFrom?: string | null,
): FederationOriginInfo | null {
  let obj: Record<string, unknown> | null = null;
  if (typeof metaOrJson === 'string') {
    const trimmed = metaOrJson.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  } else if (metaOrJson && typeof metaOrJson === 'object' && !Array.isArray(metaOrJson)) {
    obj = metaOrJson as Record<string, unknown>;
  }
  if (!obj || obj.origin_type !== 'federated') return null;

  const originPeerName = typeof obj.origin_peer_name === 'string' ? obj.origin_peer_name.trim() : '';
  const originAlias = typeof obj.origin_alias === 'string' ? obj.origin_alias.trim() : '';
  const originHubId = typeof obj.origin_hub_id === 'string' ? obj.origin_hub_id.trim() : '';
  const remoteTaskId = typeof obj.remote_task_id === 'string' ? obj.remote_task_id.trim() : '';
  const fallback = typeof fallbackFrom === 'string' ? fallbackFrom.trim() : '';

  const sourceLabel = originAlias && originPeerName
    ? `${originAlias}@${originPeerName}`
    : (originPeerName || originAlias || fallback);

  return {
    originType: 'federated',
    originPeerName,
    originAlias,
    originHubId,
    remoteTaskId,
    sourceLabel,
  };
}

export function classifyFederationError(status: number, body: unknown): {
  code: FederationErrorCode;
  message?: string;
} {
  const obj = body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
  const errCode = typeof obj?.error === 'string' ? obj.error.trim() : '';
  const detail = typeof obj?.message === 'string' ? obj.message.trim() : errCode;

  if (errCode === 'federation_disabled') return { code: 'disabled', message: detail };
  if (errCode === 'federation_public_url_required') return { code: 'public_url_required', message: detail };
  if (errCode === 'peer_not_found') return { code: 'not_found', message: detail };
  if (errCode === 'peer_conflict') return { code: 'peer_conflict', message: detail };
  if (errCode === 'invite_unavailable') return { code: 'invite_unavailable', message: detail };
  if (errCode === 'peer_revoked') return { code: 'peer_revoked', message: detail };

  if (status === 404 || status === 405 || status === 501 || status === 503) {
    return { code: 'disabled', message: detail || `HTTP ${status}` };
  }
  if (status === 401 || status === 403) {
    return { code: 'forbidden', message: detail || `HTTP ${status}` };
  }
  if (status === 409) {
    return { code: 'peer_conflict', message: detail || `HTTP ${status}` };
  }
  if (status === 400 || status === 422) {
    return { code: 'invalid', message: detail || `HTTP ${status}` };
  }
  return { code: 'error', message: detail || (status ? `HTTP ${status}` : 'request_failed') };
}

async function readJsonSafe(res: Response): Promise<unknown> {
  try {
    const txt = await res.text();
    if (!txt.trim()) return null;
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

async function federationRequest<T>(
  cfg: HubConfig,
  path: string,
  init: { method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; auth: boolean; body?: Record<string, unknown> },
  parse: (body: Record<string, unknown>) => T | null,
  opts: FederationRequestOptions = {},
): Promise<FederationResult<T>> {
  const base = normalizeBaseUrl(cfg.serverUrl);
  if (!base) return { ok: false, code: 'network', message: 'missing_server_url' };
  if (init.auth && !isAllowedFederationToken(cfg.token)) {
    return { ok: false, code: 'forbidden', message: 'user_token_required' };
  }

  const doFetch = opts.fetchImpl ?? appFetch;
  const timeoutMs = opts.timeoutMs ?? FEDERATION_TIMEOUT_MS;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) return { ok: false, code: 'network', message: 'aborted' };
    opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const headers: Record<string, string> = {};
    if (init.auth) headers.Authorization = `Bearer ${cfg.token.trim()}`;
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await doFetch(`${base}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
    const body = await readJsonSafe(res);
    if (!res.ok) {
      const classified = classifyFederationError(res.status, body);
      return { ok: false, code: classified.code, status: res.status, message: classified.message };
    }
    const obj = body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
    if (!obj) {
      return { ok: false, code: 'disabled', status: res.status, message: 'invalid_json' };
    }
    const parsed = parse(obj);
    if (parsed === null) {
      return { ok: false, code: 'error', status: res.status, message: 'unexpected_response' };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    return {
      ok: false,
      code: 'network',
      message: err instanceof Error ? err.message : 'network_error',
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort);
  }
}

function parsePeer(raw: unknown): FederationPeer | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const peer_id = typeof r.peer_id === 'string' ? r.peer_id.trim() : '';
  const peer_name = typeof r.peer_name === 'string' ? r.peer_name.trim() : '';
  if (!peer_id || !peer_name) return null;
  const rawStatus = r.status;
  const status: FederationPeerStatus =
    rawStatus === 'active' || rawStatus === 'suspended' || rawStatus === 'revoked'
      ? rawStatus
      : 'suspended';
  const routes: FederationRoute[] = [];
  if (Array.isArray(r.routes)) {
    for (const rt of r.routes) {
      if (!rt || typeof rt !== 'object' || Array.isArray(rt)) continue;
      const item = rt as Record<string, unknown>;
      const direction = item.direction === 'inbound' || item.direction === 'outbound' ? item.direction : null;
      if (!direction) continue;
      routes.push({
        direction,
        exposed_aliases: Array.isArray(item.exposed_aliases) ? dedupeAliases(item.exposed_aliases) : [],
        allowed_senders: Array.isArray(item.allowed_senders) ? dedupeAliases(item.allowed_senders) : [],
      });
    }
  }
  return {
    peer_id,
    peer_hub_id: typeof r.peer_hub_id === 'string' ? r.peer_hub_id.trim() : '',
    peer_name,
    management_network_id: typeof r.management_network_id === 'string' ? r.management_network_id.trim() : '',
    base_url: typeof r.base_url === 'string' ? r.base_url.trim() : '',
    public_key: typeof r.public_key === 'string' ? r.public_key.trim() : '',
    key_id: typeof r.key_id === 'string' ? r.key_id.trim() : '',
    fingerprint: normalizeFingerprint(typeof r.fingerprint === 'string' ? r.fingerprint : ''),
    status,
    requests_per_minute: typeof r.requests_per_minute === 'number' && Number.isFinite(r.requests_per_minute)
      ? r.requests_per_minute
      : 60,
    routes,
  };
}

/** 1. GET /.well-known/anet-hub.json — This Hub's public federation identity (no Bearer needed). */
export function fetchFederationSelf(
  cfg: HubConfig,
  opts?: FederationRequestOptions,
): Promise<FederationResult<FederationSelfInfo>> {
  return federationRequest(
    cfg,
    '/.well-known/anet-hub.json',
    { method: 'GET', auth: false },
    obj => {
      const hub_id = typeof obj.hub_id === 'string' ? obj.hub_id.trim() : '';
      const fingerprint = normalizeFingerprint(typeof obj.fingerprint === 'string' ? obj.fingerprint : '');
      if (!hub_id || !fingerprint) return null;
      return {
        hub_id,
        public_key: typeof obj.public_key === 'string' ? obj.public_key.trim() : '',
        key_id: typeof obj.key_id === 'string' ? obj.key_id.trim() : '',
        fingerprint,
        federation_version: typeof obj.federation_version === 'number' ? obj.federation_version : 1,
      };
    },
    opts,
  );
}

/** 2. GET /api/federation/peers?network_id=... — List paired remote Hubs and their route whitelists. */
export function fetchFederationPeers(
  cfg: HubConfig,
  networkId: string,
  opts?: FederationRequestOptions,
): Promise<FederationResult<FederationPeer[]>> {
  const net = (networkId || '').trim();
  if (!net) return Promise.resolve({ ok: false, code: 'invalid', message: 'network_id_required' });
  const qs = new URLSearchParams({ network_id: net });
  return federationRequest(
    cfg,
    `/api/federation/peers?${qs.toString()}`,
    { method: 'GET', auth: true },
    obj => {
      if (!Array.isArray(obj.peers)) return null;
      const peers: FederationPeer[] = [];
      for (const row of obj.peers) {
        const parsed = parsePeer(row);
        if (parsed) peers.push(parsed);
      }
      return peers;
    },
    opts,
  );
}

/** 3. POST /api/federation/invites — Create a 15-minute one-time connection code bound to peer_fingerprint. */
export function createFederationInvite(
  cfg: HubConfig,
  networkId: string,
  input: { peerFingerprint: string; peerName?: string },
  opts?: FederationRequestOptions,
): Promise<FederationResult<FederationInviteResult>> {
  const net = (networkId || '').trim();
  if (!net) return Promise.resolve({ ok: false, code: 'invalid', message: 'network_id_required' });
  const checked = validateInviteDraft(input);
  if (!checked.ok) {
    return Promise.resolve({ ok: false, code: 'invalid', message: `${checked.field}_${checked.reason}` });
  }
  const body: Record<string, unknown> = {
    network_id: net,
    peer_fingerprint: checked.peerFingerprint,
  };
  if (checked.peerName) body.peer_name = checked.peerName;

  return federationRequest(
    cfg,
    '/api/federation/invites',
    { method: 'POST', auth: true, body },
    obj => {
      const code = typeof obj.code === 'string' ? obj.code.trim() : '';
      const fingerprint = normalizeFingerprint(typeof obj.fingerprint === 'string' ? obj.fingerprint : '');
      const expires_at = typeof obj.expires_at === 'number' && Number.isFinite(obj.expires_at)
        ? obj.expires_at
        : 0;
      if (!code) return null;
      return { code, fingerprint, expires_at };
    },
    opts,
  );
}

/** 4. POST /api/federation/peers/accept — Join a remote Hub using connection code + out-of-band fingerprint. */
export function acceptFederationInvite(
  cfg: HubConfig,
  networkId: string,
  input: { code: string; fingerprint: string; peerName: string },
  opts?: FederationRequestOptions,
): Promise<FederationResult<FederationAcceptResult>> {
  const net = (networkId || '').trim();
  if (!net) return Promise.resolve({ ok: false, code: 'invalid', message: 'network_id_required' });
  const checked = validateAcceptDraft(input);
  if (!checked.ok) {
    return Promise.resolve({ ok: false, code: 'invalid', message: `${checked.field}_${checked.reason}` });
  }
  return federationRequest(
    cfg,
    '/api/federation/peers/accept',
    {
      method: 'POST',
      auth: true,
      body: {
        network_id: net,
        code: checked.code,
        peer_name: checked.peerName,
        fingerprint: checked.fingerprint,
      },
    },
    obj => {
      const peer_id = typeof obj.peer_id === 'string' ? obj.peer_id.trim() : '';
      if (!peer_id) return null;
      const status: FederationPeerStatus =
        obj.status === 'active' || obj.status === 'suspended' || obj.status === 'revoked'
          ? obj.status
          : 'active';
      return { ok: true, peer_id, status };
    },
    opts,
  );
}

/** 5. PATCH /api/federation/peers/:peer_id — Transition peer status (active / suspended / revoked). */
export function updateFederationPeerStatus(
  cfg: HubConfig,
  networkId: string,
  peerId: string,
  status: FederationPeerStatus,
  opts?: FederationRequestOptions,
): Promise<FederationResult<{ ok: true }>> {
  const net = (networkId || '').trim();
  const id = (peerId || '').trim();
  if (!net || !id) return Promise.resolve({ ok: false, code: 'invalid', message: 'missing_peer_or_network' });
  return federationRequest(
    cfg,
    `/api/federation/peers/${encodeURIComponent(id)}`,
    { method: 'PATCH', auth: true, body: { network_id: net, status } },
    obj => (obj.ok === true ? { ok: true } : null),
    opts,
  );
}

/** 6. DELETE /api/federation/peers/:peer_id?network_id=... — Remove a peer record and its routes. */
export function deleteFederationPeer(
  cfg: HubConfig,
  networkId: string,
  peerId: string,
  opts?: FederationRequestOptions,
): Promise<FederationResult<{ ok: true }>> {
  const net = (networkId || '').trim();
  const id = (peerId || '').trim();
  if (!net || !id) return Promise.resolve({ ok: false, code: 'invalid', message: 'missing_peer_or_network' });
  const qs = new URLSearchParams({ network_id: net });
  return federationRequest(
    cfg,
    `/api/federation/peers/${encodeURIComponent(id)}?${qs.toString()}`,
    { method: 'DELETE', auth: true },
    obj => (obj.ok === true ? { ok: true } : null),
    opts,
  );
}

/**
 * 7. PUT /api/federation/peers/:peer_id/routes — Save inbound & outbound node whitelists.
 * Backend strictly forbids mixing inbound and outbound arrays in a single PUT, so we always send
 * two sequential single-direction requests: inbound (exposed_aliases) then outbound (allowed_senders).
 */
export async function saveFederationPeerRoutes(
  cfg: HubConfig,
  networkId: string,
  peerId: string,
  routes: { exposedAliases: readonly string[]; allowedSenders: readonly string[] },
  opts?: FederationRequestOptions,
): Promise<FederationResult<{ exposedAliases: string[]; allowedSenders: string[] }>> {
  const net = (networkId || '').trim();
  const id = (peerId || '').trim();
  if (!net || !id) return { ok: false, code: 'invalid', message: 'missing_peer_or_network' };

  const exposedAliases = dedupeAliases(routes.exposedAliases);
  const allowedSenders = dedupeAliases(routes.allowedSenders);
  if (exposedAliases.length > FEDERATION_MAX_ALIASES || allowedSenders.length > FEDERATION_MAX_ALIASES) {
    return { ok: false, code: 'invalid', message: 'too_many_aliases' };
  }

  const path = `/api/federation/peers/${encodeURIComponent(id)}/routes`;

  const inboundRes = await federationRequest(
    cfg,
    path,
    {
      method: 'PUT',
      auth: true,
      body: {
        network_id: net,
        local_network_id: net,
        direction: 'inbound',
        exposed_aliases: exposedAliases,
        allowed_senders: [],
      },
    },
    obj => (obj.ok === true ? { ok: true } : null),
    opts,
  );
  if (!inboundRes.ok) return inboundRes;

  const outboundRes = await federationRequest(
    cfg,
    path,
    {
      method: 'PUT',
      auth: true,
      body: {
        network_id: net,
        local_network_id: net,
        direction: 'outbound',
        exposed_aliases: [],
        allowed_senders: allowedSenders,
      },
    },
    obj => (obj.ok === true ? { ok: true } : null),
    opts,
  );
  if (!outboundRes.ok) return outboundRes;

  return { ok: true, data: { exposedAliases, allowedSenders } };
}
