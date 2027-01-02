import { useEffect, useMemo, useState } from 'react';
import type { HubConfig } from './api';
import { grantsEditable, type AuthMe, type HubAgentGroup, type NetworkMember } from './user-admin';
import { fetchAgentGroups, HubRequestError } from './user-admin-api';
import { MemberDialog, MemberPage } from './MemberEditor';
import DialogFrame from './DialogFrame';
import { SettingsButton } from './settings-kit';
import type { SettingsHeaderOverride } from './settings-model';
import { Text } from './ui-text';
import { t } from './i18n';
import { useTranslation } from './i18n-react';

type Props = {
  cfg: HubConfig; me: AuthMe; networkId: string; member: NetworkMember; phone?: boolean;
  onClose: () => void; onDone: (message: string) => void; onScopeSaved: () => void;
};

export default function OrgMemberPermissions({ cfg, me, networkId, member, phone, onClose, onDone, onScopeSaved }: Props) {
  useTranslation();
  const scoped = useMemo(() => ({ ...cfg, networkId }), [cfg, networkId]);
  const [header, setHeader] = useState<SettingsHeaderOverride | null>(null);
  const [groups, setGroups] = useState<HubAgentGroup[] | null | 'failed'>();
  const needGroups = grantsEditable(member);
  useEffect(() => {
    if (!needGroups) return;
    let live = true;
    void fetchAgentGroups(scoped, networkId)
      .then(data => { if (live) setGroups(data); })
      .catch(e => { if (live) setGroups(e instanceof HubRequestError && e.status === 501 ? null : 'failed'); });
    return () => { live = false; };
  }, [scoped, networkId, needGroups]);

  const title = t('users.editMember', { name: member.display_name || member.username });
  if (needGroups && groups === undefined) {
    return <DialogFrame title={title} closeLabel={t('users.close')} onClose={onClose} testID="org-permissions-loading"><Text>{t('users.loading')}</Text></DialogFrame>;
  }
  const props = {
    cfg: scoped, me, networkId, member, onDone, agentGroups: Array.isArray(groups) ? groups : null,
    org: { onScopeSaved, groupReadFailed: groups === 'failed' },
  };
  if (!phone) return <MemberDialog {...props} onClose={onClose} />;
  return (
    <DialogFrame title={header?.title ?? title} closeLabel={t('users.close')} onClose={header?.onBack ?? onClose}
      footer={header?.action ? <SettingsButton {...header.action} /> : undefined} testID="org-permissions-phone">
      <MemberPage {...props} host={{ setHeader }} />
    </DialogFrame>
  );
}
