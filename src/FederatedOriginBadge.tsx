// RFC-044 PR5 (#41) — Restrained cross-Hub origin badge for Chat & Node Inbox headers.
// Only renders when message metadata explicitly carries `origin_type === 'federated'`.
import './i18n-federation';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './ui-text';
import { Ionicons } from './icons';
import { colors, mixHex, onThemeChange, radius, spacing, type as typeScale, weight } from './theme';
import { useTranslation } from './i18n-react';
import type { FederationOriginInfo } from './hub-federation';

export function FederatedOriginBadge({
  origin,
  compact = false,
  style,
  testID = 'federated-origin-badge',
}: {
  origin: FederationOriginInfo;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { t } = useTranslation();
  const [, setThemeTick] = useState(0);
  useEffect(() => onThemeChange(() => setThemeTick(v => v + 1)), []);

  const label = origin.sourceLabel
    ? t('federation.originBadge', { source: origin.sourceLabel })
    : t('federation.originBadgeShort');

  return (
    <View
      testID={testID}
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[styles.pill, compact && styles.pillCompact, style]}
    >
      <Ionicons
        name="globe-outline"
        size={compact ? 11 : 12}
        color={colors.accent}
      />
      <Text
        style={[styles.text, compact && styles.textCompact]}
        numberOfLines={1}
        ellipsizeMode="middle"
      >
        {label}
      </Text>
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    maxWidth: '100%',
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    marginBottom: 4,
    borderRadius: radius.pill,
    backgroundColor: mixHex(colors.card, colors.accent, 0.12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: mixHex(colors.border, colors.accent, 0.35),
  },
  pillCompact: {
    marginBottom: 0,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  text: {
    color: colors.accent,
    fontSize: typeScale.caption,
    fontWeight: weight.medium,
    flexShrink: 1,
  },
  textCompact: {
    fontSize: 11,
  },
});

let styles = makeStyles();
onThemeChange(() => { styles = makeStyles(); });
