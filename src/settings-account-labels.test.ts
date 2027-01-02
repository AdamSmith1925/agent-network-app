import assert from 'node:assert/strict';
import { groupProfilesByHub, accountLabelForSettings, settingsHubCaption } from './account-groups';
import { hubNicknameKey } from './account-mru';
import { ACCOUNT_NICKNAMES_KEY, accountNicknameFor, hubNicknameFor, saveAccountLabels, setAccountNickname,
  subscribeAccountNicknames, onAccountNicknamesStorageChange } from './account-nicknames';
import { accountMenuItems, accountRowActions } from './account-row-actions';

let stored = '';
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: () => stored, setItem: (_key: string, text: string) => { stored = text; },
} });
const one = { profileId: 'a', serverUrl: 'https://hub-alpha.invalid:9300', username: 'admin', createdAt: 1, updatedAt: 1 };
const two = { ...one, profileId: 'b', serverUrl: 'https://hub-beta.invalid:9300' };
const same = { ...one, profileId: 'c', serverUrl: 'https://HUB-ALPHA.invalid:9300///' };
assert.equal(hubNicknameKey(one.serverUrl), hubNicknameKey(same.serverUrl));
assert.equal(hubNicknameKey(' example.org:443/ '), hubNicknameKey('https://EXAMPLE.ORG'));
assert.equal(hubNicknameKey('https://example.org/demo/?q=1#x'), hubNicknameKey('https://example.org/demo'));
for (const url of ['https://hub-alpha.invalid', two.serverUrl, one.serverUrl + '/path']) {
  assert.notEqual(hubNicknameKey(one.serverUrl), hubNicknameKey(url));
}
const groups = groupProfilesByHub([one, two, same]);
assert.equal(groups[0].host, groups[1].host);
assert.deepEqual(groups.map(g => g.profiles.length), [2, 1]);
const original = settingsHubCaption(one);
let changes = 0;
const off = subscribeAccountNicknames(() => { changes++; });
setAccountNickname('a', 'ANet');
assert.equal(accountLabelForSettings(one), 'ANet');
saveAccountLabels(one, { account: 'TM', hub: ' ANet  研发军团 ' });
assert.equal(changes, 2);
assert.equal(accountNicknameFor('a'), 'TM');
assert.equal(hubNicknameFor(same.serverUrl), 'ANet 研发军团');
assert.equal(settingsHubCaption(one), 'ANet 研发军团 · ' + original);
assert.ok(!/hub-alpha/.test(settingsHubCaption(one) + stored));
assert.equal(hubNicknameFor(two.serverUrl), '');
stored = JSON.stringify({ ...JSON.parse(stored), a: 'External' });
onAccountNicknamesStorageChange(ACCOUNT_NICKNAMES_KEY);
saveAccountLabels(same, { hub: ' ' });
assert.equal(settingsHubCaption(one), original);
assert.equal(accountLabelForSettings(one), 'External');
saveAccountLabels(one, { account: '' });
assert.equal(accountNicknameFor('a'), '');
assert.ok(accountMenuItems(accountRowActions(one, { canOpenWindow: false }), { current: true }).includes('nickname'));
off();
console.log('Settings account labels, storage sync, hub identity and masking passed');
