import assert from 'node:assert/strict';
import './i18n-federation';
import { t, setLanguagePreference } from './i18n';
import { canReadOrgFederation, orgDirectory } from './org-federation';
import { federationDirectoryScopeKey, fetchFederationDirectory, parseFederationDirectoryResponse } from './hub-federation';

const me = (member_role: string, role = 'user') => ({ user: { role }, networks: [{ network_id: 'local', member_role }] });
for (const role of ['owner', 'admin', 'viewer', 'member']) {
  assert.equal(canReadOrgFederation(me(role), 'local', 'test-user'), ['owner', 'admin'].includes(role));
  assert.equal(canReadOrgFederation(me(role), 'other', 'test-user'), false);
  assert.equal(canReadOrgFederation(me(role), 'local', ' ntok_test'), false);
}
assert.ok(canReadOrgFederation(me('member', 'admin'), 'local', 'test-user'));
assert.ok(!canReadOrgFederation(null, 'local', 'test-user'));
assert.ok(!canReadOrgFederation(me('owner'), '', 'test-user'));
assert.ok(!canReadOrgFederation(me('owner'), 'local', ' '));
const empty = { peers: [], unavailable: false };
for (const code of ['disabled', 'forbidden'] as const) assert.deepEqual(orgDirectory({ ok: false, code }), empty);
assert.deepEqual(orgDirectory({ ok: false, code: 'network' }), { peers: [], unavailable: true });
const project = (peers: unknown[], enabled = true) => orgDirectory({
  ok: true, data: parseFederationDirectoryResponse({ ok: true, enabled, peers })!,
});
const a = { peer_name: 'alpha', base_url: 'https://private.invalid', nodes: [{ alias: 'worker', status: 'online' }] };
assert.deepEqual(project([a], false), empty);
assert.deepEqual(project([{ ...a, nodes: [] }, { ...a, peer_name: 'revoked', status: 'revoked' }]), empty);
assert.deepEqual(project([{ ...a, status: 'suspended' }]), empty);
assert.deepEqual(project([{ ...a, error: 'sensitive-detail' }]), { peers: [], unavailable: true });
assert.deepEqual(project([{ ...a, nodes: [{ alias: 'x', qualified_alias: 'x@other' }, { alias: 'https://private.invalid' }] }]), empty);
const directory = project([a, { ...a, peer_name: 'beta' }, { ...a, peer_name: 'failed', error: 'sensitive-detail' }]);
assert.deepEqual(directory.peers.flatMap(p => p.nodes.map(n => n.qualified_alias)), ['worker@alpha', 'worker@beta']);
assert.ok(directory.unavailable);
assert.ok(!/private.invalid|sensitive-detail/.test(JSON.stringify(directory)));

let reads = 0;
const cfg = { serverUrl: 'https://local.invalid', token: 'test-user' };
const scope = federationDirectoryScopeKey(cfg, 'local');
assert.notEqual(scope, federationDirectoryScopeKey(cfg, 'another'));
assert.notEqual(scope, federationDirectoryScopeKey({ ...cfg, token: 'changed' }, 'local'));
assert.ok(!scope.includes(cfg.token));
setLanguagePreference('zh');
assert.equal(t('federation.orgDirectory'), '外部网络 / 联邦节点');
setLanguagePreference('en');
assert.equal(t('federation.orgDirectory'), 'External networks / Federated agents');

const fetchImpl: typeof fetch = async (url, init) => {
  reads++;
  assert.equal(String(url), 'https://local.invalid/api/federation/directory?network_id=local');
  assert.equal(init?.method, 'GET');
  assert.ok(new Headers(init?.headers).get('authorization') === 'Bearer ' + cfg.token);
  return Response.json({ ok: true, peers: [a] });
};
const result = await fetchFederationDirectory(cfg, 'local', { fetchImpl });
assert.ok(result.ok && orgDirectory(result).peers.length === 1);
const refused = await fetchFederationDirectory({ ...cfg, token: 'ntok_test' }, 'local', { fetchImpl });
assert.ok(!refused.ok && refused.code === 'forbidden');
assert.equal(reads, 1);
console.log('Organization federation gate, visibility, routing and GET contract passed');
