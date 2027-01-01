// #86 (parent #34) — Per-node Cross-Hub Federation whitelist configuration modal from Chat Info.
// Reuses DialogFrame, AppSwitch, and existing PUT /api/federation/peers/:peer_id/routes API (zero Hub changes).
// Anti-overwrite invariant: before every toggle write, re-fetches the latest peer routes from Hub and
// applies toggleAliasInPeerRoute() for only the current node `alias` on the toggled direction.
import './i18n-federation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import DialogFrame from './DialogFrame';
import { AppSwitch } from './AppSwitch';
import { Ionicons } from './icons';
import { Text } from './ui-text';
import type { HubConfig } from './api';
import { maskedHubHost } from './mask-hub-address';
import { useTranslation } from './i18n-react';
import { colors, mixHex, onThemeChange, radius, spacing, type as typeScale, weight } from './theme';
import {
  fetchFederationPeers,
  nodePeerRouteFlags,
  peerRouteSets,
  sortFederationPeersForNode,
  toggleAliasInPeerRoute,
  updateFederationPeerSingleRoute,
  type FederationErrorCode,
  type FederationPeer,
  type FederationPeerStatus,
} from './hub-federation';

function errorCopy(
  t: (k: string, params?: Record<string, string | number>) => string,
  code: FederationErrorCode,
  detail?: string,
): string {
  switch (code) {
    case 'disabled': return t('federation.disabledBody');
    case 'forbidden': return t('federation.err.forbidden');
    case 'peer_revoked': return t('federation.err.peerRevoked');
    case 'not_found': return t('federation.err.notFound');
    case 'invalid': return t('federation.err.invalid', { detail: detail || '' });
    case 'network': return t('federation.err.network');
    default: return detail || t('federation.err.generic');
  }
}

function statusColors(status: FederationPeerStatus): { fg: string; bg: string } {
  if (status === 'active') return { fg: colors.running, bg: mixHex(colors.card, colors.running, 0.14) };
  if (status === 'suspended') return { fg: colors.blocked, bg: mixHex(colors.card, colors.blocked, 0.15) };
  return { fg: colors.failed, bg: mixHex(colors.card, colors.failed, 0.14) };
}

export default function NodeFederationModal({
  cfg,
  networkId,
  alias,
  initialPeers,
  onClose,
  onPeersUpdated,
}: {
  cfg: HubConfig;
  networkId: string;
  alias: string;
  initialPeers?: readonly FederationPeer[] | null;
  onClose: () => void;
  onPeersUpdated?: (peers: FederationPeer[], saved?: boolean) => void;
}) {
  const { t } = useTranslation();
  const [, setThemeTick] = useState(0);
  useEffect(() => onThemeChange(() => setThemeTick(v => v + 1)), []);

  const [peers, setPeers] = useState<FederationPeer[]>(() => (initialPeers ? [...initialPeers] : []));
  const [loading, setLoading] = useState(() => !initialPeers);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const loadPeers = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setLoading(true);
    setLoadErr(null);
    const res = await fetchFederationPeers(cfg, networkId);
    setLoading(false);
    if (!res.ok) {
      if (res.code === 'disabled') {
        setDisabled(true);
        setPeers([]);
        return;
      }
      setLoadErr(errorCopy(t, res.code, res.message));
      return;
    }
    setDisabled(false);
    setPeers(res.data);
    onPeersUpdated?.(res.data, false);
  }, [cfg, networkId, onPeersUpdated, t]);

  useEffect(() => {
    void loadPeers(!initialPeers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, networkId]);

  useEffect(() => {
    if (!savedNotice) return;
    const timer = setTimeout(() => setSavedNotice(null), 2200);
    return () => clearTimeout(timer);
  }, [savedNotice]);

  const sortedPeers = useMemo(() => sortFederationPeersForNode(peers), [peers]);

  const handleToggle = async (
    peer: FederationPeer,
    direction: 'inbound' | 'outbound',
    nextEnabled: boolean,
  ) => {
    const key = `${peer.peer_id}:${direction}`;
    if (busyKey || peer.status !== 'active') return;
    setBusyKey(key);
    setActionErr(null);
    setSavedNotice(null);

    try {
      // Anti-overwrite: re-fetch the freshest peer routes from Hub before mutating this alias only.
      const freshListRes = await fetchFederationPeers(cfg, networkId);
      if (!freshListRes.ok) {
        if (freshListRes.code === 'disabled') setDisabled(true);
        setActionErr(errorCopy(t, freshListRes.code, freshListRes.message));
        return;
      }
      const freshPeer = freshListRes.data.find(p => p.peer_id === peer.peer_id);
      if (!freshPeer) {
        setPeers(freshListRes.data);
        onPeersUpdated?.(freshListRes.data);
        setActionErr(t('federation.err.notFound'));
        return;
      }
      if (freshPeer.status !== 'active') {
        setPeers(freshListRes.data);
        onPeersUpdated?.(freshListRes.data);
        setActionErr(t('federation.nodePeerReadonly', { status: t(`federation.status.${freshPeer.status}`) }));
        return;
      }

      const freshSets = peerRouteSets(freshPeer);
      const baseList = direction === 'inbound' ? freshSets.exposedAliases : freshSets.allowedSenders;
      const nextList = toggleAliasInPeerRoute(baseList, alias, nextEnabled);

      const writeRes = await updateFederationPeerSingleRoute(
        cfg,
        networkId,
        freshPeer.peer_id,
        direction,
        nextList,
      );
      if (!writeRes.ok) {
        setActionErr(errorCopy(t, writeRes.code, writeRes.message));
        return;
      }

      const updatedPeers = freshListRes.data.map(p => {
        if (p.peer_id !== freshPeer.peer_id) return p;
        const otherRoutes = (p.routes ?? []).filter(r => r.direction !== direction);
        return {
          ...p,
          routes: [
            ...otherRoutes,
            {
              direction,
              exposed_aliases: direction === 'inbound' ? writeRes.data : [],
              allowed_senders: direction === 'outbound' ? writeRes.data : [],
            },
          ],
        };
      });
      setPeers(updatedPeers);
      onPeersUpdated?.(updatedPeers, true);
      setSavedNotice(t('federation.nodeRouteSaved'));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <DialogFrame
      title={t('federation.nodeModalTitle', { alias })}
      subtitle={t('federation.nodeModalSubtitle')}
      closeLabel={t('federation.close')}
      onClose={onClose}
      maxWidth={520}
      testID="node-federation-modal"
    >
      <View style={styles.body}>
        {actionErr ? (
          <View style={styles.errBox} testID="node-federation-error">
            <Ionicons name="alert-circle-outline" size={16} color={colors.failed} />
            <Text style={styles.errText}>{actionErr}</Text>
          </View>
        ) : null}

        {savedNotice ? (
          <View style={styles.okBox} testID="node-federation-saved">
            <Ionicons name="checkmark-circle-outline" size={16} color={colors.running} />
            <Text style={styles.okText}>{savedNotice}</Text>
          </View>
        ) : null}

        {loading && sortedPeers.length === 0 ? (
          <View style={styles.center} testID="node-federation-loading">
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.muted}>{t('federation.loading')}</Text>
          </View>
        ) : disabled ? (
          <View style={styles.emptyCard} testID="node-federation-disabled">
            <Ionicons name="globe-outline" size={24} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>{t('federation.disabledTitle')}</Text>
            <Text style={styles.emptyBody}>{t('federation.disabledBody')}</Text>
          </View>
        ) : loadErr && sortedPeers.length === 0 ? (
          <View style={styles.emptyCard} testID="node-federation-load-error">
            <Ionicons name="cloud-offline-outline" size={24} color={colors.failed} />
            <Text style={styles.errText}>{loadErr || t('federation.nodeLoadFailed')}</Text>
            <Pressable
              testID="node-federation-retry"
              accessibilityRole="button"
              onPress={() => void loadPeers(true)}
              style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.retryText}>{t('federation.retry')}</Text>
            </Pressable>
          </View>
        ) : sortedPeers.length === 0 ? (
          <View style={styles.emptyCard} testID="node-federation-empty">
            <Ionicons name="globe-outline" size={24} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>{t('federation.nodeNoPeersTitle')}</Text>
            <Text style={styles.emptyBody}>{t('federation.nodeNoPeersHint')}</Text>
          </View>
        ) : (
          <View style={styles.list}>
            {sortedPeers.map(peer => {
              const active = peer.status === 'active';
              const flags = nodePeerRouteFlags(peer, alias);
              const pill = statusColors(peer.status);
              const host = peer.base_url ? maskedHubHost(peer.base_url) : '';
              const statusText = t(`federation.status.${peer.status}`);
              const inboundKey = `${peer.peer_id}:inbound`;
              const outboundKey = `${peer.peer_id}:outbound`;
              return (
                <View
                  key={peer.peer_id}
                  testID={`node-fed-peer-${peer.peer_id}`}
                  style={[styles.peerCard, !active && styles.peerCardMuted]}
                >
                  <View style={styles.peerHead}>
                    <View style={styles.peerTitleCol}>
                      <Text style={styles.peerName} numberOfLines={1}>{peer.peer_name}</Text>
                      {host ? <Text style={styles.peerHost} numberOfLines={1}>{host}</Text> : null}
                    </View>
                    <View style={[styles.statusPill, { backgroundColor: pill.bg }]}>
                      <Text style={[styles.statusText, { color: pill.fg }]}>{statusText}</Text>
                    </View>
                  </View>

                  {active ? (
                    <View style={styles.switchList}>
                      <View style={styles.switchRow}>
                        <View style={styles.switchTextCol}>
                          <Text style={styles.switchLabel}>{t('federation.nodeInboundLabel')}</Text>
                          <Text style={styles.switchHint}>{t('federation.nodeInboundHint')}</Text>
                        </View>
                        <View style={styles.switchControl}>
                          {busyKey === inboundKey ? <ActivityIndicator size="small" color={colors.accent} /> : null}
                          <AppSwitch
                            testID={`node-fed-inbound-${peer.peer_id}`}
                            accessibilityLabel={`${peer.peer_name} ${t('federation.nodeInboundLabel')}`}
                            value={flags.inbound}
                            disabled={!!busyKey}
                            onValueChange={next => void handleToggle(peer, 'inbound', next)}
                          />
                        </View>
                      </View>
                      <View style={styles.rowDivider} />
                      <View style={styles.switchRow}>
                        <View style={styles.switchTextCol}>
                          <Text style={styles.switchLabel}>{t('federation.nodeOutboundLabel')}</Text>
                          <Text style={styles.switchHint}>{t('federation.nodeOutboundHint')}</Text>
                        </View>
                        <View style={styles.switchControl}>
                          {busyKey === outboundKey ? <ActivityIndicator size="small" color={colors.accent} /> : null}
                          <AppSwitch
                            testID={`node-fed-outbound-${peer.peer_id}`}
                            accessibilityLabel={`${peer.peer_name} ${t('federation.nodeOutboundLabel')}`}
                            value={flags.outbound}
                            disabled={!!busyKey}
                            onValueChange={next => void handleToggle(peer, 'outbound', next)}
                          />
                        </View>
                      </View>
                    </View>
                  ) : (
                    <Text style={styles.readonlyNote} testID={`node-fed-readonly-${peer.peer_id}`}>
                      {t('federation.nodePeerReadonly', { status: statusText })}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>
    </DialogFrame>
  );
}

const makeStyles = () => StyleSheet.create({
  body: { gap: spacing.md },
  center: { paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm },
  muted: { color: colors.textMuted, fontSize: typeScale.small },
  errBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.control,
    backgroundColor: mixHex(colors.card, colors.failed, 0.1),
  },
  errText: { flex: 1, color: colors.failed, fontSize: typeScale.small, lineHeight: 18 },
  okBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.control,
    backgroundColor: mixHex(colors.card, colors.running, 0.1),
  },
  okText: { flex: 1, color: colors.running, fontSize: typeScale.small, fontWeight: weight.medium },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.subtleFill,
  },
  emptyTitle: { color: colors.text, fontSize: typeScale.body, fontWeight: weight.strong, textAlign: 'center' },
  emptyBody: { color: colors.textSecondary, fontSize: typeScale.small, lineHeight: 19, textAlign: 'center' },
  retryBtn: {
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.control,
    backgroundColor: colors.tonalBg,
  },
  retryText: { color: colors.accent, fontSize: typeScale.small, fontWeight: weight.strong },
  pressed: { opacity: 0.72 },
  list: { gap: spacing.sm },
  peerCard: {
    padding: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    gap: spacing.sm,
  },
  peerCardMuted: { opacity: 0.65, backgroundColor: colors.subtleFill },
  peerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  peerTitleCol: { flex: 1, minWidth: 0, gap: 2 },
  peerName: { color: colors.text, fontSize: typeScale.body, fontWeight: weight.strong },
  peerHost: { color: colors.textMuted, fontSize: 12 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  statusText: { fontSize: 11, fontWeight: weight.strong },
  switchList: { gap: spacing.xs },
  rowDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 2 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44 },
  switchTextCol: { flex: 1, minWidth: 0, gap: 2 },
  switchLabel: { color: colors.text, fontSize: typeScale.body, fontWeight: weight.medium },
  switchHint: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
  switchControl: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
  readonlyNote: { color: colors.textMuted, fontSize: typeScale.small, lineHeight: 18 },
});

let styles = makeStyles();
onThemeChange(() => { styles = makeStyles(); });
