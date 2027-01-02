import assert from 'node:assert/strict';
import { canWriteNodeAvatar, nodeAvatarPath, postNodeAvatarWith } from './node-avatar';
import { acquireUserAvatarWith } from './user-avatar-download';
import { nodeDirectoryDenied } from './api';

const cfg = { serverUrl: 'https://hub.example.test/', networkId: 'one/x', token: 'fixture-owner' };
const node = { node_id: 'n_121', alias: 'demo' };
const path = '/api/nodes/n_121/avatar/' + 'a'.repeat(32) + '.png';
const image = { fileSize: 400, mimeType: 'image/png', uri: 'local:test', fileName: 'test.png', width: 512, height: 128 };
const receipt = { ...node, ok: true, avatar_url: path };
const valid = { status: 200, body: JSON.stringify(receipt) };
assert.equal(nodeAvatarPath(path, node.node_id), path);
for (const unsafe of [path + '?v=1', path + '#', path + '\n', path.replace('n_121', 'other'),
  path.replace('n_121', '..'), path.replace('a'.repeat(32), 'short'), cfg.serverUrl + path, path.replace('nodes', 'users')]) {
  assert.equal(nodeAvatarPath(unsafe, node.node_id), null);
  await assert.rejects(acquireUserAvatarWith(cfg, unsafe, async () => { throw new Error('transport called'); },
    { nodeId: node.node_id }), /authorization_required/);
}
await assert.rejects(acquireUserAvatarWith(cfg, path, async () => { throw new Error('transport called'); }), /authorization_required/);
for (const [role, expected] of [['owner', true], ['admin', true], ['member', true], ['viewer', false]] as const) {
  const me = { networks: [{ member_role: role, network_id: cfg.networkId }] };
  assert.equal(canWriteNodeAvatar(me, cfg.networkId), expected);
  assert.equal(canWriteNodeAvatar(me, 'other'), false);
  assert.equal(canWriteNodeAvatar({ ...me, credential: { kind: 'node' } }, cfg.networkId), false);
}
assert.equal(canWriteNodeAvatar({ networks: [{ member_role: 'member', network_id: 'n', agent_access: 'granted' }] }, 'n'), false);
assert.ok(nodeDirectoryDenied(new Error('HTTP 403')));
assert.ok(!nodeDirectoryDenied(new Error('HTTP 500')));
let uploads = 0;
const send = async (url: string, file: import('./attach').PickedImage, token: string) => {
  uploads++;
  assert.ok(token === cfg.token);
  assert.equal(url, 'https://hub.example.test/api/nodes/n_121/avatar/upload?network_id=one%2Fx');
  assert.equal(file, image);
  return valid;
};
assert.equal(await postNodeAvatarWith(cfg, node, image, send), path);
for (const patch of [{ width: 513 }, { height: 0 }, { fileSize: 8 * 1024 * 1024 + 1 }, { mimeType: 'image/jpeg' }]) {
  await assert.rejects(postNodeAvatarWith(cfg, node, { ...image, ...patch }, send));
}
await assert.rejects(postNodeAvatarWith(cfg, { ...node, node_id: '../other' }, image, send));
assert.equal(uploads, 1);
for (const patch of [{ ok: false }, { node_id: 'other' }, { alias: 'other' }, { avatar_url: '/avatars/avatar-02.webp' }]) {
  await assert.rejects(postNodeAvatarWith(cfg, node, image, async () => ({ status: 200, body: JSON.stringify({ ...receipt, ...patch }) })));
}
for (const status of [400, 401, 403, 404, 413, 429, 500]) {
  await assert.rejects(postNodeAvatarWith(cfg, node, image, async () => ({ status, body: '' })), (e: any) => e.status === status);
}
let reads = 0, releases = 0;
const read = (networkId: string) => acquireUserAvatarWith(cfg, path, async (url, token) => {
  assert.ok(token === cfg.token);
  assert.equal(url, 'https://hub.example.test' + path + '?network_id=' + encodeURIComponent(networkId));
  return { uri: 'blob:fixture' + ++reads, dispose: () => { releases++; } };
}, { nodeId: node.node_id, networkId });
const [first, same, other] = await Promise.all([read('one/x'), read('one/x'), read('two')]);
assert.equal(first.uri, same.uri);
assert.notEqual(first.uri, other.uri);
first.release();
assert.equal(releases, 0);
same.release(); other.release();
assert.equal(releases, 2);
console.log('PASS scoped upload, receipt checks, access, URL validation, network isolation and disposal');
