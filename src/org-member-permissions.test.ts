import assert from 'node:assert/strict';
import { canEditOrgPermissions } from './org-member-permissions';
import { memberActions, type AuthMe, type NetworkMember } from './user-admin';
import { memberSaveRequests } from './member-editor';

const actor = (role: string, hub = 'user'): AuthMe => ({
  user: { user_id: 'me', role: hub }, networks: [{ network_id: 'net', member_role: role }],
});
const target = (role: string, user_id = 'other'): NetworkMember => ({ user_id, username: 'name', role });
const owner = actor('owner');
const member = target('member');
for (const me of [owner, actor('admin'), actor('member', 'admin')]) {
  for (const role of ['member', 'viewer']) {
    assert.ok(canEditOrgPermissions(true, me, 'net', target(role)));
    assert.equal(memberActions(me, 'net', target(role)).editRole, me === owner);
    assert.ok(!canEditOrgPermissions(false, me, 'net', target(role)));
    assert.ok(!canEditOrgPermissions(true, me, 'net', target(role, 'me')));
  }
  assert.equal(canEditOrgPermissions(true, me, 'net', target('admin')), me === owner);
  for (const role of ['owner', 'unknown', '']) assert.ok(!canEditOrgPermissions(true, me, 'net', target(role)));
}
for (const me of [null, undefined, actor('viewer'), actor('member'), { user: { role: 'admin' } }]) {
  assert.ok(!canEditOrgPermissions(true, me, 'net', member));
}
assert.ok(!canEditOrgPermissions(true, owner, 'elsewhere', member));
assert.ok(!canEditOrgPermissions(true, owner, 'net', target('member', '')));
const requests = memberSaveRequests({
  displayName: { canEdit: true, before: 'Before', after: 'After' },
  role: 'member', nextRole: 'viewer', mode: 'all', nextMode: 'granted', canEditAccess: true,
  original: [], selection: new Map([['n', true]]), groups: { before: new Map(), after: new Map([['g', true]]) },
  tasks: { before: { mode: 'all', selection: new Map() }, mode: 'scoped', selection: new Map([['p', true]]) },
});
assert.deepEqual(requests.map(r => r.kind), ['displayName', 'role', 'tasks', 'grants']);
assert.deepEqual(requests[0].body, { display_name: 'After' });
assert.deepEqual(requests[1].body, { role: 'viewer' });
assert.deepEqual(requests[2].body, { task_access: 'scoped', project_grants: [{ project_id: 'p', can_edit: false }] });
assert.deepEqual(requests[3].body, { agent_access: 'granted', grants: [{ node_id: 'n', can_message: false }], group_grants: [{ group_id: 'g', can_message: false }] });
console.log('Org member permissions and save ordering passed');
