import type { HubConfig } from './api';
import { canManageUsers, currentNetworkRow, isRestrictedIn, type AuthMe } from './user-admin';
import type { PickedImage } from './attach';
import { HubRequestError } from './user-admin-api';
import { UserAvatarFileError, USER_AVATAR_EDGE, validateUserAvatarFile } from './user-avatar-upload';

export type AvatarTarget = { node_id: string; alias: string; avatar_url?: string | null };
// Same human write boundary as Hub canRestWriteNetwork. The Hub rechecks every mutation.
export function canWriteNodeAvatar(me: AuthMe & { credential?: { kind?: string } }, networkId?: string): boolean {
  if (me.credential?.kind === 'node') return false;
  const current = me.current_network;
  const network = networkId || (typeof current === 'string' ? current : current?.network_id);
  return canManageUsers(me, network) || (currentNetworkRow(me, network)?.member_role === 'member' && !isRestrictedIn(me, network));
}

export function nodeAvatarPath(value: unknown, nodeId: string): string | null {
  if (typeof value !== 'string') return null;
  const match = /^\/api\/nodes\/([A-Za-z0-9_-]{1,128})\/avatar\/[a-f0-9]{32}\.png$/.exec(value);
  return match && match[0] === value && match[1] === nodeId ? value : null;
}

export function avatarNetworkQuery(network?: string): string {
  return network ? '?network_id=' + encodeURIComponent(network) : '';
}

export async function postNodeAvatarWith(cfg: HubConfig, node: AvatarTarget, image: PickedImage,
  send: (url: string, image: PickedImage, token: string) => Promise<{ status: number; body: string }>): Promise<string> {
  if (!cfg.token || !/^[a-zA-Z0-9_-]{1,128}$/.test(node.node_id) || !node.alias) {
    throw new HubRequestError('avatar_identity_missing', 0);
  }
  validateUserAvatarFile(image);
  if (image.mimeType !== 'image/png') throw new UserAvatarFileError('type');
  if (![image.width, image.height].every(n => n && Number.isInteger(n) && n > 0 && n <= USER_AVATAR_EDGE)) {
    throw new UserAvatarFileError('decode');
  }
  const path = '/api/nodes/' + encodeURIComponent(node.node_id) + '/avatar/upload' + avatarNetworkQuery(cfg.networkId);
  const response = await send(cfg.serverUrl.replace(/\/+$/, '') + path, image, cfg.token);
  if (response.status !== 200) throw new HubRequestError('avatar_upload_failed', response.status);
  const receipt = JSON.parse(response.body);
  const url = nodeAvatarPath(receipt?.avatar_url, node.node_id);
  if (!url || receipt?.ok !== true || receipt.node_id !== node.node_id || receipt.alias !== node.alias) {
    throw new HubRequestError('avatar_receipt_mismatch', 0);
  }
  return url;
}
