// #22: Phone org human-members entry + desktop/phone human member display_name editing (Hub #4746).
import { readFileSync } from 'node:fs';
import { setLanguagePreference, t } from './i18n';
import './i18n-users';
import './i18n-agent-org';
import {
  canEditMemberDisplayName,
  classifyDisplayNameError,
  displayNameErrorKey,
  displayNameValidationKey,
  MAX_MEMBER_DISPLAY_NAME,
  memberDisplayNameChanged,
  subscribeMemberDisplayName,
  validateMemberDisplayName,
  type MemberDisplayNameEvent,
} from './member-display-name';
import { memberActions, type AuthMe } from './user-admin';
import { memberSaveRequests, type MemberDraft } from './member-editor';
import { fetchAuthMe, forgetAuthMe, HubRequestError, updateMemberDisplayName, updateMyDisplayName } from './user-admin-api';
import { peekOrg, rememberOrg, __resetSwrCaches } from './swr-cache';

let pass = 0;
const fails: string[] = [];
const ck = (name: string, ok: boolean, extra = '') => {
  if (ok) pass += 1;
  else fails.push(extra ? `${name} (${extra})` : name);
};
const readNorm = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');

// 1. Pure validation (trim, clear, max 120, control chars before trim)
{
  const trimmed = validateMemberDisplayName('  张小明  ');
  ck('trims leading/trailing whitespace', trimmed.ok && trimmed.value === '张小明');
  const cleared = validateMemberDisplayName('   ');
  ck('blank string normalizes to null (explicit clear)', cleared.ok && cleared.value === null);
  const maxOk = validateMemberDisplayName('a'.repeat(MAX_MEMBER_DISPLAY_NAME));
  ck('accepts exactly 120 characters', maxOk.ok && maxOk.value?.length === 120);
  const tooLong = validateMemberDisplayName('a'.repeat(MAX_MEMBER_DISPLAY_NAME + 1));
  ck('rejects > 120 characters', !tooLong.ok && tooLong.error === 'too_long' && displayNameValidationKey(tooLong.error) === 'users.displayName.errTooLong');
  const ctrlNewline = validateMemberDisplayName('Alice\n');
  ck('rejects trailing newline before trim', !ctrlNewline.ok && ctrlNewline.error === 'control_chars' && displayNameValidationKey(ctrlNewline.error) === 'users.displayName.errControl');
  const ctrlBidi = validateMemberDisplayName('Alice\u202eBob');
  ck('rejects bidi control characters', !ctrlBidi.ok && ctrlBidi.error === 'control_chars');
  ck('unchanged when only padding differs', !memberDisplayNameChanged('Alice', '  Alice  '));
  ck('unchanged when clearing already empty name', !memberDisplayNameChanged(null, '   '));
  ck('changed when clearing existing name', memberDisplayNameChanged('Alice', ''));
}

// 2. Permission checks aligned with Hub #4746
{
  const net = 'net_1';
  const mk = (memberRole: string | undefined, userRole = 'user'): AuthMe => ({
    user: { user_id: 'u_me', role: userRole },
    networks: memberRole ? [{ network_id: net, member_role: memberRole }] : [],
  });
  ck('network owner can edit self and others',
    canEditMemberDisplayName(mk('owner'), net, 'u_me')
    && canEditMemberDisplayName(mk('owner'), net, 'u_other')
    && memberActions(mk('owner'), net, { user_id: 'u_other', role: 'member' }).editDisplayName);
  ck('network admin can edit member, owner, and self',
    canEditMemberDisplayName(mk('admin'), net, 'u_other')
    && memberActions(mk('admin'), net, { user_id: 'u_owner', role: 'owner' }).editDisplayName
    && memberActions(mk('admin'), net, { user_id: 'u_me', role: 'admin' }).editDisplayName);
  ck('network member can edit self only (even if global Hub admin)',
    canEditMemberDisplayName(mk('member', 'admin'), net, 'u_me')
    && !canEditMemberDisplayName(mk('member', 'admin'), net, 'u_other')
    && !memberActions(mk('member', 'admin'), net, { user_id: 'u_other', role: 'member' }).editDisplayName);
  ck('missing networkId or userId is denied',
    !canEditMemberDisplayName(mk('owner'), undefined, 'u_other')
    && !canEditMemberDisplayName(null, net, 'u_other'));
}

// 3. memberSaveRequests keeps display_name separate from role
{
  const base: MemberDraft = {
    role: 'member',
    nextRole: 'admin',
    mode: 'all',
    nextMode: 'all',
    original: [],
    selection: new Map(),
    canEditAccess: true,
    displayName: { before: 'Old', after: '  New Name  ', canEdit: true },
  };
  const reqs = memberSaveRequests(base);
  ck('emits separate displayName and role requests (never mixed)',
    reqs.length === 2
    && reqs[0].kind === 'displayName'
    && JSON.stringify(reqs[0].body) === '{"display_name":"New Name"}'
    && reqs[1].kind === 'role'
    && JSON.stringify(reqs[1].body) === '{"role":"admin"}');

  const clearOnly = memberSaveRequests({ ...base, nextRole: 'member', displayName: { before: 'Old', after: '  ', canEdit: true } });
  ck('clearing display name emits { display_name: null }',
    clearOnly.length === 1 && clearOnly[0].kind === 'displayName' && clearOnly[0].body.display_name === null);

  const invalidOnly = memberSaveRequests({ ...base, nextRole: 'member', displayName: { before: 'Old', after: 'Bad\nName', canEdit: true } });
  ck('invalid display name does not emit a save request', invalidOnly.length === 0);

  const forbiddenOnly = memberSaveRequests({ ...base, nextRole: 'member', displayName: { before: 'Old', after: 'New', canEdit: false } });
  ck('disallowed display name does not emit a save request', forbiddenOnly.length === 0);
}

// 4. Old-Hub error classification
{
  ck('404 route missing → unsupported', classifyDisplayNameError(new HubRequestError('not found', 404)) === 'unsupported');
  ck('404 member_not_found → not_found', classifyDisplayNameError(new HubRequestError('member_not_found', 404)) === 'not_found');
  ck('405 / 501 → unsupported', classifyDisplayNameError(new HubRequestError('method not allowed', 405)) === 'unsupported' && classifyDisplayNameError(new HubRequestError('display_name_unsupported', 501)) === 'unsupported');
  ck('403 owner required (old Hub role-only route) → unsupported', classifyDisplayNameError(new HubRequestError('owner required', 403)) === 'unsupported');
  ck('400 invalid role (old Hub role-only route) → unsupported', classifyDisplayNameError(new HubRequestError('invalid role', 400)) === 'unsupported');
  ck('403 owner/admin required (new Hub) → forbidden', classifyDisplayNameError(new HubRequestError('owner/admin required', 403)) === 'forbidden');
  ck('400 invalid_display_name → invalid', classifyDisplayNameError(new HubRequestError('invalid_display_name', 400)) === 'invalid');
  ck('error keys map to i18n keys',
    displayNameErrorKey('unsupported') === 'users.displayName.unsupported'
    && displayNameErrorKey('forbidden') === 'users.displayName.forbidden'
    && displayNameErrorKey('invalid') === 'users.displayName.invalid'
    && displayNameErrorKey('not_found') === 'users.displayName.notFound'
    && displayNameErrorKey('failed') === 'users.displayName.failed');
}

// 5. HTTP contract + cache invalidation + live-refresh broadcast
{
  const sent: Array<{ url: string; method: string; body: unknown }> = [];
  let reply: { status: number; body: unknown } = { status: 200, body: {} };
  const realFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), method: String(init?.method ?? 'GET'), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
  };
  const cfg = { serverUrl: 'http://hub.invalid', token: 'utok_test', profileId: 'p1', networkId: 'net_1' } as any;
  const events: MemberDisplayNameEvent[] = [];
  const unsub = subscribeMemberDisplayName(ev => events.push(ev));
  try {
    forgetAuthMe();
    __resetSwrCaches();

    // Scoped GET /api/auth/me?network_id=net_1
    reply = { status: 200, body: { ok: true, user: { user_id: 'u1', username: 'alice', display_name: 'Alice Net' }, networks: [{ network_id: 'net_1', member_role: 'owner' }] } };
    const meScoped = await fetchAuthMe(cfg, 'net_1');
    ck('fetchAuthMe(cfg, networkId) calls /api/auth/me?network_id=...',
      sent[0].url === 'http://hub.invalid/api/auth/me?network_id=net_1' && meScoped.user?.display_name === 'Alice Net');

    // Cache org snapshot before edit
    rememberOrg('p1', 'net_1', { departments: [] }, 'scope_1');
    ck('org SWR cache populated before nickname edit', peekOrg('p1', 'net_1', 'scope_1') !== null);

    // PUT /api/networks/:id/members/:uid { display_name }
    reply = { status: 200, body: { ok: true, user_id: 'u2', display_name: '小李' } };
    const saved = await updateMemberDisplayName(cfg, 'net_1', 'u2', '小李', 'li');
    ck('updateMemberDisplayName sends PUT { display_name } only, invalidates org cache, and emits event',
      saved === '小李'
      && sent[1].method === 'PUT'
      && sent[1].url === 'http://hub.invalid/api/networks/net_1/members/u2'
      && JSON.stringify(sent[1].body) === '{"display_name":"小李"}'
      && peekOrg('p1', 'net_1', 'scope_1') === null
      && events.length === 1
      && events[0].userId === 'u2'
      && events[0].displayName === '小李');

    // Old Hub silent 200 without display_name receipt is rejected as unsupported
    reply = { status: 200, body: { ok: true } };
    let oldHubCaught: unknown = null;
    try { await updateMemberDisplayName(cfg, 'net_1', 'u2', '新名', 'li'); } catch (e) { oldHubCaught = e; }
    ck('old Hub 200 missing display_name receipt is classified as unsupported',
      classifyDisplayNameError(oldHubCaught) === 'unsupported');

    // PUT /api/auth/me { display_name }
    reply = { status: 200, body: { ok: true } };
    const mySaved = await updateMyDisplayName(cfg, 'Global Name', { networkId: 'net_1', userId: 'u1', username: 'alice' });
    ck('updateMyDisplayName sends PUT /api/auth/me { display_name } and emits event',
      mySaved === 'Global Name'
      && sent[3].method === 'PUT'
      && sent[3].url === 'http://hub.invalid/api/auth/me'
      && JSON.stringify(sent[3].body) === '{"display_name":"Global Name"}'
      && events.length === 2
      && events[1].userId === 'u1');
  } finally {
    unsub();
    (globalThis as any).fetch = realFetch;
    forgetAuthMe();
    __resetSwrCaches();
  }
}

// 6. Bilingual i18n keys exist and differ between zh and en
{
  const keys = [
    'users.displayName.edit',
    'users.displayName.dialogTitle',
    'users.displayName.placeholder',
    'users.displayName.hint',
    'users.displayName.saved',
    'users.displayName.errTooLong',
    'users.displayName.errControl',
    'users.displayName.unsupported',
    'users.displayName.forbidden',
    'users.displayName.invalid',
    'users.displayName.notFound',
    'users.displayName.failed',
    'agentOrg.phone.membersSub',
  ];
  for (const key of keys) {
    setLanguagePreference('zh');
    const zh = t(key);
    setLanguagePreference('en');
    const en = t(key);
    ck(`i18n ${key} has distinct zh/en copy without Han in en`,
      zh !== key && en !== key && zh !== en && !/\p{Script=Han}/u.test(en),
      `zh=${zh} en=${en}`);
  }
  setLanguagePreference('system');
}

// 7. Wiring guards: phone OrgWorkspace + AgentOrgScreen + MemberEditor + OrgChart + live refresh consumers
{
  const orgWs = readNorm('./OrgWorkspace.tsx');
  const agentOrg = readNorm('./AgentOrgScreen.tsx');
  const orgDeptPeople = readNorm('./OrgDeptPeople.tsx');
  const memberEd = readNorm('./MemberEditor.tsx');
  const orgChart = readNorm('./OrgChart.tsx');
  const userPanel = readNorm('./UserManagementPanel.tsx');
  const agents = readNorm('./AgentsScreen.tsx');
  const dm = readNorm('./DmChatScreen.tsx');
  const board = readNorm('./RequirementBoard.tsx');

  ck('OrgWorkspace phone passes canManage-gated renderMembers (PhoneOrgMembersView) and renderPeople (phone)',
    orgWs.includes('renderMembers={canManage ? onBack => <PhoneOrgMembersView')
    && orgWs.includes('renderPeople={canManage && networkId ? (deptId, onSelect, onOpenAccounts) => <OrgDeptPeople key={scope} cfg={cfg} me={authMe} networkId={networkId} networkName={networkName} deptId={deptId} onSelect={onSelect} canManage={canManage} phone onOpenAccounts={canManage ? onOpenAccounts : undefined} /> : undefined}'));
  ck('AgentOrgScreen phone renders PhoneMembersCard and department Agents/People tabs',
    agentOrg.includes('testID="agent-org-members-open"')
    && agentOrg.includes('{data && p.renderMembers ? <PhoneMembersCard onPress={() => setView(\'members\')} /> : null}')
    && agentOrg.includes('{p.phone && p.onTab ? (')
    && agentOrg.includes("{p.phone && p.tab === 'people' ? ("));
  ck('OrgDeptPeople avoids nested flex/ScrollView on phone and subscribes to display name updates',
    orgDeptPeople.includes('embed={{ selected: resolvedDeptId, onSelect: p.onSelect, phone: p.phone }}')
    && orgDeptPeople.includes('subscribeMemberDisplayName('));
  ck('MemberEditor wires display name input on both desktop dialog and phone page with old-Hub fallback',
    (memberEd.match(/testID="member-display-name-input"/g) ?? []).length === 2
    && memberEd.includes('updateMemberDisplayName(')
    && memberEd.includes('classifyDisplayNameError('));
  ck('OrgChart wires nickname edit action in both desktop panel and phone sheet',
    orgChart.includes('testID="org-nickname-dialog"')
    && orgChart.includes("testID: 'org-member-nickname'")
    && orgChart.includes('`org-desk-nickname-${p.username}`')
    && orgChart.includes('embed?.phone'));
  ck('UserManagementPanel makes rows editable when editDisplayName is true and subscribes to updates',
    userPanel.includes('acts.editDisplayName')
    && userPanel.includes('subscribeMemberDisplayName('));
  ck('Org tree, people list, DM/group chat, and task board all subscribe to live display name refresh',
    agentOrg.includes('subscribeMemberDisplayName(')
    && agents.includes('subscribeMemberDisplayName(')
    && dm.includes('subscribeMemberDisplayName(')
    && board.includes('subscribeMemberDisplayName('));
}

console.log(`member-display-name: ${pass}/${pass + fails.length} passed`);
if (fails.length) {
  console.error('FAILED:', fails.join(' | '));
  process.exit(1);
}
