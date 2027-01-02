import { avatarNetworkQuery, nodeAvatarPath } from './node-avatar';
import type { HubConfig } from './api';
import { MAX_USER_AVATAR_BYTES, USER_AVATAR_EDGE, userAvatarPath } from './user-avatar-upload';

export type AvatarResource = { uri: string; dispose: () => void };
type SharedResource = AvatarResource & { refs: number };
const inflight = new Map<string, Promise<SharedResource>>();

/** Only pending authorizations are shared. A later mount always goes back to the Hub. */
export async function acquireUserAvatarWith(cfg: Pick<HubConfig, 'serverUrl' | 'token'>, value: string,
  load: (url: string, token: string) => Promise<AvatarResource>,
  node?: { nodeId: string; networkId?: string }): Promise<{ uri: string; release: () => void }> {
  const path = node ? nodeAvatarPath(value, node.nodeId) : userAvatarPath(value)?.path;
  if (!path || !cfg.token) throw new Error('avatar_authorization_required');
  const base = cfg.serverUrl.replace(/\/+$/, '');
  const relative = path + avatarNetworkQuery(node?.networkId);
  const key = JSON.stringify([base, cfg.token, relative]);
  let pending = inflight.get(key);
  if (!pending) {
    pending = Promise.resolve().then(() => load(base + relative, cfg.token)).then(resource => ({ ...resource, refs: 0 }));
    inflight.set(key, pending);
    const remove = () => { if (inflight.get(key) === pending) inflight.delete(key); };
    void pending.then(remove, remove);
  }
  const resource = await pending;
  resource.refs++;
  let released = false;
  return { uri: resource.uri, release: () => {
    if (released) return;
    released = true;
    if (--resource.refs === 0) resource.dispose();
  } };
}

export async function fetchUserAvatarBytes(fetcher: typeof fetch, url: string, token: string): Promise<Uint8Array> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const response = await fetcher(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: ctrl.signal });
    if (response.status !== 200) throw new Error(`avatar_download_http_${response.status}`);
    const length = Number(response.headers.get('Content-Length'));
    if (length > MAX_USER_AVATAR_BYTES) throw new Error('avatar_download_too_large');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 24 || bytes.length > MAX_USER_AVATAR_BYTES
        || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)
        || String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') throw new Error('avatar_download_invalid_png');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16), height = view.getUint32(20);
    if (!width || !height || width > USER_AVATAR_EDGE || height > USER_AVATAR_EDGE) throw new Error('avatar_download_invalid_size');
    return bytes;
  } finally { clearTimeout(timer); }
}
