// RFC-044 Phase 2 PR3 (#88) — Cross-Hub remote open node directory grouped by peer in the Agents list.
// Renders both desktop sidebar (`compact`) and mobile card/narrow layouts, supports search filtering,
// per-peer collapse, lightweight unavailable hints with manual retry, and opens ChatScreen on press.
import './i18n-federation';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './ui-text';
import { Ionicons } from './icons';
import AliasAvatar from './AliasAvatar';
import { colors, mixHex, onThemeChange, radius, spacing, statusColor, type as typeScale, weight } from './theme';
import { useTranslation } from './i18n-react';
import { ds } from './ui-scale';
import {
  federatedNodeStatusTone,
  type FederatedNodeStatusTone,
  type FederationDirectoryNode,
  type FederationDirectoryPeer,
} from './hub-federation';

function dotColorForTone(tone: FederatedNodeStatusTone): string {
  if (tone === 'working') return statusColor('working', true);
  if (tone === 'online') return statusColor('idle', true);
  if (tone === 'error') return statusColor('error', true);
  return colors.rest;
}

export interface FederatedDirectorySectionProps {
  peers: readonly FederationDirectoryPeer[];
  query: string;
  selectedAlias?: string;
  compact?: boolean;
  isNarrow?: boolean;
  showStatusLabel?: boolean;
  cardMarginH?: number;
  listChromeBg?: string;
  collapsedGroups?: readonly string[];
  onToggleGroup?: (groupKey: string) => void;
  retrying?: boolean;
  onRetry?: () => void;
  onOpenNode: (node: FederationDirectoryNode, peer: FederationDirectoryPeer) => void;
}

export const FEDERATED_PEER_GROUP_PREFIX = '\u0000fed:';

export function federatedPeerGroupKey(peerName: string): string {
  return `${FEDERATED_PEER_GROUP_PREFIX}${peerName}`;
}

export default function FederatedDirectorySection({
  peers,
  query,
  selectedAlias,
  compact = false,
  isNarrow = false,
  showStatusLabel = false,
  cardMarginH = 0,
  listChromeBg,
  collapsedGroups = [],
  onToggleGroup,
  retrying = false,
  onRetry,
  onOpenNode,
}: FederatedDirectorySectionProps) {
  const { t } = useTranslation();
  const [, setThemeTick] = useState(0);
  useEffect(() => onThemeChange(() => setThemeTick(v => v + 1)), []);

  if (!peers.length) return null;

  const searching = Boolean(query.trim());
  const headerBg = listChromeBg ?? (compact ? colors.listBg : colors.bg);
  const phoneCardMode = !compact && !isNarrow;

  return (
    <View testID="federated-directory-section">
      {peers.map(peer => {
        const groupKey = federatedPeerGroupKey(peer.peer_name);
        const collapsed = !searching && collapsedGroups.includes(groupKey);
        const title = t('federation.directoryGroupHeader', { peer: peer.peer_name });
        const hasError = Boolean(peer.error);
        const toggleDisabled = searching || !onToggleGroup;

        const header = (
          <Pressable
            testID={`fed-dir-header-${peer.peer_name}`}
            disabled={toggleDisabled}
            onPress={() => onToggleGroup?.(groupKey)}
            accessibilityRole={toggleDisabled ? 'header' : 'button'}
            accessibilityLabel={title}
            accessibilityState={toggleDisabled ? undefined : { expanded: !collapsed }}
            style={[
              styles.groupHeader,
              compact && styles.groupHeaderCompact,
              !phoneCardMode && { backgroundColor: headerBg },
            ]}
          >
            {!toggleDisabled ? (
              <Ionicons
                name={collapsed ? 'chevron-forward' : 'chevron-down'}
                size={12}
                color={colors.textMuted}
              />
            ) : null}
            <Ionicons name="globe-outline" size={13} color={colors.accent} />
            <Text selectable={false} numberOfLines={1} style={styles.groupTitle}>
              {title}
            </Text>
            {hasError && peer.nodes.length === 0 ? (
              <Ionicons name="alert-circle-outline" size={14} color={colors.textMuted} />
            ) : (
              <Text selectable={false} testID={`fed-dir-count-${peer.peer_name}`} style={styles.groupCount}>
                {peer.nodes.length}
              </Text>
            )}
          </Pressable>
        );

        const body = collapsed ? null : (
          <View>
            {hasError && peer.nodes.length === 0 ? (
              <View
                testID={`fed-dir-unavailable-${peer.peer_name}`}
                style={[styles.unavailableRow, compact && styles.unavailableRowCompact]}
              >
                <Text selectable={false} style={styles.unavailableText} numberOfLines={2}>
                  {t('federation.directoryUnavailable')}
                </Text>
                {onRetry ? (
                  <Pressable
                    testID={`fed-dir-retry-${peer.peer_name}`}
                    accessibilityRole="button"
                    accessibilityLabel={t('federation.directoryRetry')}
                    disabled={retrying}
                    onPress={onRetry}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.retryBtn,
                      retrying && { opacity: 0.6 },
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    {retrying ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : (
                      <Text selectable={false} style={styles.retryText}>
                        {t('federation.directoryRetry')}
                      </Text>
                    )}
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {peer.nodes.map((node, idx) => {
              const tone = federatedNodeStatusTone(node.status);
              const dotColor = dotColorForTone(tone);
              const active = selectedAlias === node.qualified_alias;
              const statusLabel = t(`federation.directoryStatus.${tone}`);
              const a11y = t('federation.directoryNodeA11y', {
                alias: node.alias,
                peer: peer.peer_name,
                status: statusLabel,
              });
              const avatarSize = isNarrow ? ds(30) : compact ? ds(30) : ds(36);

              return (
                <View key={node.qualified_alias}>
                  {idx > 0 && phoneCardMode ? <View style={styles.separator} /> : null}
                  <Pressable
                    testID={`fed-dir-node-${node.qualified_alias}`}
                    accessibilityRole="button"
                    accessibilityLabel={a11y}
                    accessibilityState={{ selected: active }}
                    onPress={() => onOpenNode(node, peer)}
                    style={({ pressed, hovered }: any) => [
                      styles.nodeRow,
                      compact && styles.nodeRowCompact,
                      isNarrow && styles.nodeRowNarrow,
                      active && styles.nodeRowActive,
                      !active && hovered && styles.nodeRowHover,
                      pressed && styles.nodeRowPressed,
                    ]}
                  >
                    <View style={styles.avatarWrap}>
                      <AliasAvatar alias={node.alias} size={avatarSize} fixedSize={compact} />
                      <View
                        testID={`fed-dir-status-${node.qualified_alias}`}
                        style={[styles.statusDot, { backgroundColor: dotColor }]}
                      />
                    </View>
                    <View style={styles.nodeMain}>
                      <View style={styles.nodeTopLine}>
                        <Text
                          selectable={false}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          style={[
                            styles.nodeAlias,
                            compact && styles.nodeAliasCompact,
                            active && { color: colors.accent },
                          ]}
                        >
                          {node.alias}
                        </Text>
                        {!isNarrow ? (
                          <View
                            testID={`fed-dir-peer-badge-${node.qualified_alias}`}
                            style={styles.peerPill}
                          >
                            <Text selectable={false} numberOfLines={1} style={styles.peerPillText}>
                              @{peer.peer_name}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {showStatusLabel ? (
                        <Text testID={`fed-dir-status-label-${node.qualified_alias}`} numberOfLines={1}
                          style={{ color: colors.textMuted, fontSize: typeScale.caption }}>{statusLabel}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </View>
        );

        if (phoneCardMode) {
          return (
            <View
              key={peer.peer_name}
              testID={`fed-dir-peer-${peer.peer_name}`}
              style={[styles.phoneCard, { marginHorizontal: cardMarginH }]}
            >
              {header}
              {body}
            </View>
          );
        }

        return (
          <View
            key={peer.peer_name}
            testID={`fed-dir-peer-${peer.peer_name}`}
            style={!isNarrow && cardMarginH ? { marginHorizontal: cardMarginH } : undefined}
          >
            {header}
            {body}
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  phoneCard: {
    marginTop: spacing.sm,
    borderRadius: radius.surface,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  groupHeaderCompact: {
    minHeight: 30,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  groupTitle: {
    flex: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: weight.medium,
  },
  groupCount: {
    color: colors.textMuted,
    fontSize: 11,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: spacing.md + ds(36) + spacing.sm,
  },
  nodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
  },
  nodeRowCompact: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.control,
    marginHorizontal: 4,
  },
  nodeRowNarrow: {
    paddingHorizontal: 8,
    minHeight: 44,
  },
  nodeRowActive: {
    backgroundColor: colors.railActiveBg,
  },
  nodeRowHover: {
    backgroundColor: colors.rowHover,
  },
  nodeRowPressed: {
    backgroundColor: colors.rowActive,
  },
  avatarWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  statusDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 9,
    height: 9,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.card,
  },
  nodeMain: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  nodeTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  nodeAlias: {
    flexShrink: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 14,
    fontWeight: weight.medium,
  },
  nodeAliasCompact: {
    fontSize: 13,
  },
  peerPill: {
    flexShrink: 0,
    maxWidth: 112,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: mixHex(colors.card, colors.accent, 0.12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: mixHex(colors.border, colors.accent, 0.35),
  },
  peerPillText: {
    color: colors.accent,
    fontSize: typeScale.caption > 11 ? 11 : typeScale.caption,
    fontWeight: weight.medium,
  },
  unavailableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  unavailableRowCompact: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  unavailableText: {
    flex: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: 12,
  },
  retryBtn: {
    flexShrink: 0,
    minHeight: 28,
    minWidth: 44,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.subtleFill,
  },
  retryText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: weight.medium,
  },
});

let styles = makeStyles();
onThemeChange(() => { styles = makeStyles(); });
