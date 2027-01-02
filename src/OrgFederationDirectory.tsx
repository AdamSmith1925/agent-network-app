import './i18n-federation';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { fetchHubHealthCapabilities, type HubConfig } from './api';
import FederatedDirectorySection from './FederatedDirectorySection';
import { countFederationDirectoryNodes, federationDirectoryScopeKey, fetchFederationDirectory, supportsFederationDirectory } from './hub-federation';
import { useTranslation } from './i18n-react';
import { Ionicons } from './icons';
import { canReadOrgFederation, orgDirectory, type OrgDirectory } from './org-federation';
import { colors, spacing, type as typeScale, weight } from './theme';
import { Text } from './ui-text';
import type { AuthMe } from './user-admin';

// Keep the read at workspace level. Searching the tree and opening a department
// on a phone unmount the list, but must not trigger polling or reset disclosure.
export function useOrgFederationDirectory(cfg: HubConfig, me: AuthMe | null, networkId: string | undefined, phone: boolean, openChat?: (alias: string) => void) {
  const { t } = useTranslation();
  const allowed = !!openChat && canReadOrgFederation(me, networkId, cfg.token);
  const scope = allowed ? federationDirectoryScopeKey(cfg, networkId) : '';
  const [state, setState] = useState<(OrgDirectory & { scope: string }) | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [groups, setGroups] = useState<string[]>([]);
  const [retrying, setRetrying] = useState(false);
  const [retry, setRetry] = useState<{ scope: string } | null>(null);
  const activeRetry = retry?.scope === scope ? retry : null;

  useEffect(() => {
    setState(null);
    setRetry(null);
    setRetrying(false);
    setGroups([]);
    setCollapsed(false);
  }, [scope]);

  useEffect(() => {
    if (!scope || !networkId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const read = async () => {
      const caps = await fetchHubHealthCapabilities(cfg);
      if (signal.aborted) return;
      if (!supportsFederationDirectory(caps)) { setState(null); return; }
      const result = await fetchFederationDirectory(cfg, networkId, { signal, refresh: !!activeRetry });
      if (!signal.aborted) setState({ scope, ...orgDirectory(result) });
    };
    void read().catch(() => {
      if (!signal.aborted) setState({ scope, peers: [], unavailable: true });
    }).finally(() => { if (!signal.aborted) setRetrying(false); });
    return () => controller.abort();
  }, [scope, cfg, networkId, activeRetry]);

  if (!scope || state?.scope !== scope || !openChat) return null;
  const { peers, unavailable } = state;
  const count = countFederationDirectoryNodes(peers);
  if (!count && !unavailable) return null;

  const title = t('federation.orgDirectory');
  return (
    <View testID="org-federation" style={{ marginTop: phone ? 0 : spacing.md, marginHorizontal: phone ? spacing.md : 0, borderTopWidth: 1, borderTopColor: colors.border }}>
      {count > 0 ? (
        <Pressable testID="org-federation-toggle" accessibilityRole="button" accessibilityLabel={title}
          accessibilityState={{ expanded: !collapsed }} onPress={() => setCollapsed(v => !v)}
          style={({ pressed }) => [{ minHeight: phone ? 44 : 36, paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }, pressed && { backgroundColor: colors.rowHover }]}>
          <Ionicons name={collapsed ? 'chevron-forward' : 'chevron-down'} size={14} color={colors.textMuted} />
          <Text style={{ flex: 1, minWidth: 0, fontSize: typeScale.small, fontWeight: weight.medium, color: colors.textSecondary }}>{title}</Text>
          <Text testID="org-federation-count" style={{ color: colors.textMuted, fontSize: typeScale.small }}>{count}</Text>
        </Pressable>
      ) : null}
      {!collapsed && count > 0 ? (
        <FederatedDirectorySection peers={peers} query="" showStatusLabel compact={!phone} listChromeBg="transparent"
          collapsedGroups={groups} onToggleGroup={key => setGroups(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])}
          onOpenNode={node => openChat(node.qualified_alias)} />
      ) : null}
      {unavailable && (!count || !collapsed) ? (
        <Pressable testID="org-federation-retry" accessibilityRole="button" disabled={retrying}
          onPress={() => { setRetrying(true); setRetry({ scope }); }}
          style={{ paddingHorizontal: spacing.sm, minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: colors.textMuted, fontSize: typeScale.small }}>
            {t('federation.directoryUnavailable')} · {t(retrying ? 'federation.directoryRetrying' : 'federation.directoryRetry')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
