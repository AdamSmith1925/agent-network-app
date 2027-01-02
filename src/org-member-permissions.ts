import { canManageUsers, memberActions, type AuthMe, type NetworkMember } from './user-admin';

// memberActions.editAccess describes the target. Check the operator separately.
export function canEditOrgPermissions(canManage: boolean | undefined, me: AuthMe | null | undefined, networkId: string, target: NetworkMember) {
  if (!canManage || !networkId || !me?.user?.user_id || !canManageUsers(me, networkId)) return false;
  if (!target.user_id || target.user_id === me.user.user_id || !['admin', 'member', 'viewer'].includes(target.role)) return false;
  const actions = memberActions(me, networkId, target);
  return actions.editRole || actions.editAccess;
}
