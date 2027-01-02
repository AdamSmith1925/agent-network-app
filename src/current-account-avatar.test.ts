import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { humanAvatarPlan } from './human-avatar';
import { poolFileNameForAlias } from './lib/avatar-resolve';
import { putUserAvatar, subscribeUserAvatarChanges } from './user-admin-api';
import { postUserAvatarWith } from './user-avatar-upload';

const cfg = { serverUrl: 'https://first.invalid', token: 'fixture-first' };
const path = '/api/users/self/avatar/v2.png';
assert.deepEqual(humanAvatarPlan('self', path), { uri: path });
assert.deepEqual(humanAvatarPlan('self', null), { file: poolFileNameForAlias('self') });
assert.equal(humanAvatarPlan('', path), null);

const original = globalThis.fetch;
let current = 0, unrelated = 0;
const off = subscribeUserAvatarChanges(cfg, () => current++);
const other = subscribeUserAvatarChanges({ ...cfg, token: 'fixture-second' }, () => unrelated++);
const hub = subscribeUserAvatarChanges({ ...cfg, serverUrl: 'https://other.invalid' }, () => unrelated++);
try {
  globalThis.fetch = async () => Response.json({ ok: true, user_id: 'self', avatar_url: null });
  await putUserAvatar(cfg, 'self', null);
  assert.equal(current, 1);
  await assert.rejects(putUserAvatar(cfg, 'self', '/avatars/avatar-01.webp'));
  assert.equal(current, 1, 'unconfirmed changes cannot refresh the account');
  await postUserAvatarWith(cfg, 'self', { uri: 'file:///example.png', mimeType: 'image/png', fileSize: 42 },
    async () => ({ status: 200, body: JSON.stringify({ ok: true, user_id: 'self', avatar_url: path }) }));
  assert.equal(current, 2, 'uploaded avatar refreshes the account');
  off();
  await putUserAvatar(cfg, 'self', null);
  assert.equal(current, 2, 'unmounted avatars ignore changes');
  assert.equal(unrelated, 0, 'same-window updates stay within the Hub and account');
} finally {
  globalThis.fetch = original;
  off(); other(); hub();
}

for (const file of ['../App.tsx', './AgentsScreen.tsx']) {
  assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /<CurrentAccountAvatar cfg=\{cfg\}/);
}
const component = readFileSync(new URL('./CurrentAccountAvatar.tsx', import.meta.url), 'utf8');
assert.match(component, /loaded\?\.account !== account/);
assert.match(component, /<HumanAvatar .*hubUrl=\{serverUrl\} token=\{token\}/);
console.log('PASS current account identity, avatar defaults, save notifications and both switchers');
