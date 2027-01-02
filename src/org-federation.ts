import {
  canManageFederation, isAllowedFederationToken, parseFederatedAlias,
  type FederationDirectoryPeer, type FederationDirectoryResponse, type FederationResult,
} from './hub-federation';
import type { AuthMe } from './user-admin';

export function canReadOrgFederation(me: AuthMe | null, networkId: string | undefined, token: string) {
  return !!networkId?.trim() && canManageFederation(me, networkId) && isAllowedFederationToken(token);
}

export type OrgDirectory = { peers: FederationDirectoryPeer[]; unavailable: boolean };

// Never use directory data to populate the local department tree. Only route a
// click when the validated chat address matches both the displayed alias and peer.
export function orgDirectory(result: FederationResult<FederationDirectoryResponse>): OrgDirectory {
  const peers: FederationDirectoryPeer[] = [];
  if (!result.ok) return { peers, unavailable: result.code !== 'disabled' && result.code !== 'forbidden' };
  if (!result.data.enabled) return { peers, unavailable: false };
  let unavailable = false;
  for (const peer of result.data.peers) {
    if (peer.status !== 'active') continue;
    if (peer.error) { unavailable = true; continue; }
    const nodes = peer.nodes.filter(node => {
      const address = parseFederatedAlias(node.qualified_alias);
      return address && address.alias === node.alias && address.peerName === peer.peer_name
        && !node.alias.includes('://') && !/^[un]tok_/i.test(node.alias) && !/^[un]tok_/i.test(peer.peer_name);
    });
    if (nodes.length) peers.push({ ...peer, nodes });
  }
  return { peers, unavailable };
}
